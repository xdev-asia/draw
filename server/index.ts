import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAi } from './ai.ts';
import { providerInfo } from './cli-info.ts';
import { HttpError, finishIconJob, finishJob, finishTranslateJob, prepareIconJob, prepareJob, prepareTranslateJob, translate, type Job } from './generate.ts';
import { langOf, msg, type Lang } from './i18n.ts';
import { batchLogs } from './logbatch.ts';
import { handleCloud } from './cloud.ts';
import { OFFLINE, agentProviders, agentRun, agentStatus, agentTts, attachHub } from './hub.ts';
import { loadSkills } from './skills.ts';
import { TtsError, ensureEngine, ensureVoice, findVoice, installedVoiceCount, synthesize, ttsInfo } from './tts.ts';
import { Updater } from './update.ts';
import { WsError, browse, closeWorkspace, findDiagrams, list, makeFolder, openWorkspace, readFileIn, workspaceRoot, writeFileIn } from './workspace.ts';

/**
 * Two modes:
 * - local (default): listens on 127.0.0.1 and runs the signed-in CLIs on this machine.
 * - hub (XDRAW_MODE=hub, the deployed copy): listens on all interfaces, serves the built UI and
 *   forwards AI jobs to an agent that dials in (server/agent.ts).
 */
const HUB = process.env.XDRAW_MODE === 'hub';
const AGENT_TOKEN = process.env.XDRAW_AGENT_TOKEN ?? '';
const PORT = Number(process.env.XDRAW_PORT ?? (HUB ? 8080 : 4317));
const HOST = HUB ? '0.0.0.0' : '127.0.0.1';
/** Where the built UI lives; XDRAW_ROOT points elsewhere when the server is bundled (the VS Code extension). */
const APP_ROOT = process.env.XDRAW_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(APP_ROOT, 'dist');
/** The local edition and its installers, put next to the server by the Dockerfile. */
const INSTALL = join(APP_ROOT, 'install-files');
const updater = new Updater(APP_ROOT, PORT);
const INSTALL_FILES: Record<string, [string, string]> = {
  '/install.ps1': ['install.ps1', 'text/plain; charset=utf-8'],
  '/install.sh': ['install.sh', 'text/x-shellscript; charset=utf-8'],
  '/download/xdev-draw-local.tar.gz': ['download/xdev-draw-local.tar.gz', 'application/gzip'],
};
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/**
 * Pages allowed to call the local server: the ones it serves itself, and the Vite dev server. Not any port on
 * localhost: another local web app (or something it embeds) must not open folders or start AI runs here.
 */
const OWN_ORIGINS = new Set(
  [PORT, Number(process.env.XDRAW_DEV_PORT ?? 5317)].flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`, `http://[::1]:${p}`]),
);
const JSON_TYPE = /^application\/json\s*(;|$)/i;
/**
 * The built app needs nothing from elsewhere but the UI library's Google Fonts. If a diagram ever smuggled
 * markup past the cleaning, the browser still refuses to run script that the server did not send.
 */
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'";

if (HUB && AGENT_TOKEN.length < 24) {
  console.error('XDRAW_MODE=hub cần XDRAW_AGENT_TOKEN dài ít nhất 24 ký tự.');
  process.exit(1);
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/**
 * Local mode starts the user's AI CLIs, so only pages served from this machine may call it.
 * The Host check blocks DNS rebinding; the Origin check blocks other sites open in the browser.
 */
function allowed(req: IncomingMessage): boolean {
  if (HUB) {
    // A hub has no sign-in, but still refuses calls made by other sites' pages.
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false;
    }
  }
  if (!LOCAL.test(req.headers.host ?? '')) return false;
  const origin = req.headers.origin;
  // No Origin: a program on this machine (curl, the agent), not a web page.
  if (!origin) return true;
  return OWN_ORIGINS.has(origin);
}

/**
 * Two windows can share one local server. Each says which folder it thinks is open, so a save from a window
 * that is behind never lands in the folder another window switched to.
 */
function sameFolder(req: IncomingMessage): boolean {
  const said = req.headers['x-xdraw-root'];
  if (typeof said !== 'string' || !said) return true;
  try {
    return decodeURIComponent(said) === workspaceRoot();
  } catch {
    return false;
  }
}

async function readBody(req: IncomingMessage, lang: Lang): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    // Room for a review image (a PNG around 2000 px, base64).
    if (size > 24_000_000) throw new HttpError(413, msg(lang, 'tooLarge'));
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, msg(lang, 'notJson'));
  }
}

/**
 * Run one job here (local) or on the agent (hub), and stop it when the browser goes away.
 * The answer is a stream of JSON lines: `log` events while the CLI works (for the terminal panel),
 * then one `result` or `error` line.
 */
/** AI runs going on now: an automatic update waits for none. */
let activeJobs = 0;

async function runJob(req: IncomingMessage, res: ServerResponse, lang: Lang, job: Job, finish: (raw: string, ms: number) => unknown) {
  activeJobs++;
  res.on('close', () => {
    activeJobs = Math.max(0, activeJobs - 1);
  });
  const abort = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abort.abort();
  });
  res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  const line = (v: unknown) => {
    if (!res.writableEnded) res.write(JSON.stringify(v) + '\n');
  };
  const { log, flush } = batchLogs((events) => line({ type: 'log', events }));
  // Keep proxies from closing a quiet connection while the model thinks.
  const ping = setInterval(() => line({ type: 'ping' }), 15_000);
  const started = Date.now();
  let raw = '';
  try {
    raw = HUB
      ? await agentRun(job, abort.signal, log)
      : await runAi({ ...job, images: job.images?.map((b) => Buffer.from(b, 'base64')), signal: abort.signal, onLog: log, explore: job.explore });
    flush();
    line({ type: 'result', data: finish(raw, Date.now() - started) });
  } catch (err) {
    flush();
    if (!abort.signal.aborted) line({ type: 'error', error: translate(lang, err instanceof Error ? err.message : String(err)), raw: raw.slice(0, 2000) });
  } finally {
    clearInterval(ping);
    res.end();
  }
}
async function handleGenerate(req: IncomingMessage, res: ServerResponse, lang: Lang) {
  if (!JSON_TYPE.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: msg(lang, 'needJson') });
  const body = await readBody(req, lang);
  if (!HUB && body?.workspace && !sameFolder(req)) return json(res, 409, { error: msg(lang, 'folderChanged') });
  const { job, mode } = await prepareJob(body, lang, HUB ? null : workspaceRoot());
  return runJob(req, res, lang, job, (raw, ms) => finishJob(raw, mode, job.provider, ms));
}

async function handleTranslate(req: IncomingMessage, res: ServerResponse, lang: Lang) {
  if (!JSON_TYPE.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: msg(lang, 'needJson') });
  const { job, count } = prepareTranslateJob(await readBody(req, lang), lang);
  return runJob(req, res, lang, job, (raw) => finishTranslateJob(raw, count));
}

async function handleIcon(req: IncomingMessage, res: ServerResponse, lang: Lang) {
  if (!JSON_TYPE.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: msg(lang, 'needJson') });
  const job = prepareIconJob(await readBody(req, lang), lang);
  return runJob(req, res, lang, job, (raw) => finishIconJob(raw));
}
/**
 * The drawing folder: open one, list it, read diagrams, write diagrams and exports. Local mode only;
 * the hub answers 404 so a deployed copy can never reach a disk.
 */
async function handleWorkspace(req: IncomingMessage, res: ServerResponse, url: string, query: string, lang: Lang) {
  if (HUB) return json(res, 404, { error: 'not available on the shared server' });
  const q = new URLSearchParams(query);
  const locked = !!process.env.XDRAW_WORKSPACE;
  if (req.method !== 'GET' && !JSON_TYPE.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: msg(lang, 'needJson') });
  try {
    if (url === '/api/ws' && req.method === 'GET') {
      const r = workspaceRoot();
      return json(res, 200, { available: true, root: r, name: r ? r.split(/[\\/]/).filter(Boolean).pop() : null, locked });
    }
    // VS Code (or XDRAW_WORKSPACE) chose the folder: nothing may switch it.
    if ((url === '/api/ws/open' || url === '/api/ws/close') && locked) return json(res, 403, { error: 'the folder is set by VS Code' });
    if (url === '/api/ws/open' && req.method === 'POST') return json(res, 200, await openWorkspace(String((await readBody(req, lang)).path ?? '')));
    if (url === '/api/ws/close' && req.method === 'POST') {
      closeWorkspace();
      return json(res, 200, { ok: true });
    }
    // Browsing the machine and making a folder take absolute paths, not workspace ones.
    if (url === '/api/ws/browse' && req.method === 'GET') return json(res, 200, await browse(q.get('path') ?? undefined, locked));
    if (url === '/api/ws/mkdir' && req.method === 'POST') {
      const body = await readBody(req, lang);
      return json(res, 200, await makeFolder(String(body.parent ?? ''), String(body.name ?? ''), locked));
    }
    if (!sameFolder(req)) return json(res, 409, { error: msg(lang, 'folderChanged'), code: 'folderChanged' });
    if (url === '/api/ws/list' && req.method === 'GET') return json(res, 200, { entries: await list(q.get('dir') ?? '') });
    if (url === '/api/ws/diagrams' && req.method === 'GET') return json(res, 200, { files: await findDiagrams() });
    if (url === '/api/ws/file' && req.method === 'GET') return json(res, 200, await readFileIn(q.get('path') ?? ''));
    if (url === '/api/ws/file' && req.method === 'PUT') {
      const body = await readBody(req, lang);
      return json(res, 200, await writeFileIn(String(body.path ?? ''), body, { mode: body.mode === 'new' || body.mode === 'unique' ? body.mode : 'replace' }));
    }
    return json(res, 404, { error: 'not found' });
  } catch (err) {
    if (err instanceof WsError) return json(res, err.status, { error: err.message });
    throw err;
  }
}

/** The hub keeps a bounded set of downloaded voices: anyone on the network can ask for one. */
const HUB_MAX_VOICES = 12;

/**
 * Run flow's voices (server/tts.ts): which exist, download one, say a line. Served by the hub itself too,
 * so the deployed copy reads Vietnamese without any voice installed on the viewer's machine.
 */
async function handleTts(req: IncomingMessage, res: ServerResponse, url: string, lang: Lang) {
  try {
    if (url === '/api/tts' && req.method === 'GET') {
      return json(res, 200, { ...ttsInfo(), canInstall: !HUB || installedVoiceCount() < HUB_MAX_VOICES });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
    if (!JSON_TYPE.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: msg(lang, 'needJson') });
    const body = await readBody(req, lang);
    const voice = String(body?.voice ?? '');
    if (url === '/api/tts/install') {
      if (!findVoice(voice)) return json(res, 404, { error: 'unknown voice' });
      if (HUB && installedVoiceCount() >= HUB_MAX_VOICES && !ttsInfo().voices.find((v) => v.id === voice)?.installed) {
        return json(res, 429, { error: 'the shared server keeps a limited number of voices' });
      }
      await ensureEngine();
      await ensureVoice(voice);
      return json(res, 200, { ok: true });
    }
    if (url === '/api/tts/say') {
      const text = String(body?.text ?? '').slice(0, 800);
      const rate = Number(body?.rate) || 1;
      let audio: Buffer | null = null;
      // On the hub the agent's machine says it (fast); the hub's own Piper is the fallback (slow on its old CPUs).
      if (HUB && agentStatus().online && findVoice(voice)) {
        audio = await agentTts(voice, text, rate, AbortSignal.timeout(60_000)).catch(() => null);
      }
      audio ??= await synthesize(voice, text, rate);
      res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': audio.length, 'cache-control': 'no-store' });
      return res.end(audio);
    }
    return json(res, 404, { error: 'not found' });
  } catch (err) {
    if (err instanceof TtsError) return json(res, err.status, { error: err.message });
    throw err;
  }
}

async function handleProviders(res: ServerResponse, refresh: boolean) {
  if (!HUB) return json(res, 200, { ...(await providerInfo(refresh)), ai: { mode: 'local', online: true } });
  const status = agentStatus();
  if (!status.online) return json(res, 200, { claude: OFFLINE, codex: OFFLINE, ai: status });
  try {
    return json(res, 200, { ...(await agentProviders(refresh)), ai: status });
  } catch {
    return json(res, 200, { claude: OFFLINE, codex: OFFLINE, ai: { ...status, online: false } });
  }
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, lang: Lang) {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = normalize(join(DIST, path));
  if (file !== DIST && !file.startsWith(DIST + sep)) return json(res, 403, { error: 'forbidden' });
  const info = await stat(file).catch(() => null);
  if (!info || info.isDirectory()) file = join(DIST, 'index.html');
  const data = await readFile(file).catch(() => null);
  if (!data) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end(msg(lang, 'noBuild'));
  }
  // Hashed assets never change; index.html must always be fresh so a deploy shows up at once.
  const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  const html = extname(file) === '.html';
  res.writeHead(200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': cache, 'x-content-type-options': 'nosniff',
    ...(html ? { 'content-security-policy': CSP, 'referrer-policy': 'no-referrer' } : {}),
  });
  res.end(data);
}

/**
 * This server's own address as the browser reached it (behind a TLS proxy: X-Forwarded-*), for the installers it
 * serves. Only a plain host[:port] is accepted, since it goes into a shell script.
 */
function selfOrigin(req: IncomingMessage): string | null {
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim();
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return null;
  const fwd = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  const proto = fwd === 'https' || fwd === 'http' ? fwd : (req.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http';
  return `${proto}://${host}`;
}

const server = createServer(async (req, res) => {
  try {
    const [url, query = ''] = (req.url ?? '/').split('?');
    const lang = langOf(req.headers['x-xdraw-lang'] ?? req.headers['accept-language']);
    if (url === '/healthz') return json(res, 200, { ok: true });
    if (req.method === 'GET' && INSTALL_FILES[url]) {
      const [file, type] = INSTALL_FILES[url];
      let data = await readFile(join(INSTALL, file)).catch(() => null);
      if (!data) return json(res, 404, { error: 'not found' });
      // The scripts default to the public site; served by a hub, they download from that hub instead.
      const self = selfOrigin(req);
      if (self && !url.endsWith('.tar.gz')) data = Buffer.from(data.toString('utf8').replaceAll('https://draw.xdev.asia', self));
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', 'content-disposition': url.endsWith('.tar.gz') ? 'attachment; filename=xdev-draw-local.tar.gz' : 'inline' });
      return res.end(data);
    }
    if (!allowed(req)) return json(res, 403, { error: msg(lang, 'refused') });
    if (url === '/api/providers' && req.method === 'GET') return await handleProviders(res, /(^|&)refresh=1(&|$)/.test(query));
    if (url === '/api/skills' && req.method === 'GET') {
      const skills = await loadSkills();
      return json(res, 200, { skills: skills.map(({ body, ...s }) => s) });
    }
    if (url.startsWith('/api/ws')) return await handleWorkspace(req, res, url, query, lang);
    if (url === '/api/tts' || url.startsWith('/api/tts/')) return await handleTts(req, res, url, lang);
    if (url === '/api/generate' && req.method === 'POST') return await handleGenerate(req, res, lang);
    if (url === '/api/icon' && req.method === 'POST') return await handleIcon(req, res, lang);
    if (url === '/api/translate' && req.method === 'POST') return await handleTranslate(req, res, lang);
    if (url === '/api/version' && req.method === 'GET') return json(res, 200, updater.current);
    // Updates are for a copy installed on this machine; a hub is updated by redeploying it.
    if (url === '/api/update' || url.startsWith('/api/update/')) {
      if (HUB) return json(res, 404, { error: 'not found' });
      if (url === '/api/update' && req.method === 'GET') return json(res, 200, await updater.check(/(^|&)force=1(&|$)/.test(query)));
      if (req.method !== 'POST' || !JSON_TYPE.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: msg(lang, 'needJson') });
      if (!updater.installed) return json(res, 409, { error: 'not an installed copy' });
      if (url === '/api/update/apply') return json(res, 200, updater.apply());
      if (url === '/api/update/settings') {
        const body = await readBody(req, lang);
        if (typeof body?.auto === 'boolean') updater.setAuto(body.auto);
        return json(res, 200, updater.status());
      }
    }
    // Sign-in and cloud sync, through the site (server/cloud.ts). One person's token never sits on a shared hub.
    if (HUB && url === '/api/me') return json(res, 200, { user: null, cloud: false });
    if (!HUB && (url === '/api/me' || url.startsWith('/api/auth/') || url.startsWith('/api/cloud/'))) {
      if (await handleCloud(req, res, url, query, { host: req.headers.host ?? `127.0.0.1:${PORT}`, json: JSON_TYPE })) return;
    }
    if (url.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    if (req.method === 'GET') return await serveStatic(req, res, lang);
    json(res, 405, { error: 'method not allowed' });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (!res.headersSent) json(res, status, { error: err instanceof Error ? err.message : String(err) });
    else res.end();
  }
});

if (HUB) attachHub(server, AGENT_TOKEN);

server.listen(PORT, HOST, () => {
  const v = updater.current;
  console.log(`xdev-draw ${v.version}${v.build === null ? ' (dev)' : ` (build ${v.build})`} ${HUB ? 'hub' : 'local'}: http://${HOST}:${PORT}`);
  // A copy installed by install.ps1 / install.sh looks for updates where it came from.
  if (!HUB) updater.start(() => activeJobs > 0);
});
