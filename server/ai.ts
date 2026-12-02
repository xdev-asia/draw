import { spawn, execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export type Provider = 'claude' | 'codex';

export interface RunOptions {
  provider: Provider;
  model?: string;
  effort?: string;
  system: string;
  prompt: string;
  /** PNGs the model should look at: the rendered diagram for a review, or pictures of a diagram to import. */
  images?: Buffer[];
  signal: AbortSignal;
  /** Live progress for the terminal panel. */
  onLog?: OnLog;
  /** Run inside this folder with read-only tools, so the model can read the code and documents there. */
  explore?: string;
}

const TIMEOUT_MS = 6 * 60 * 1000;
const isWin = process.platform === 'win32';
const binCache = new Map<string, string | null>();

/** Find the CLI on PATH. Prefers a real executable over a .cmd shim on Windows. */
export function resolveBin(name: string): Promise<string | null> {
  if (binCache.has(name)) return Promise.resolve(binCache.get(name) ?? null);
  return new Promise((resolve) => {
    execFile(isWin ? 'where.exe' : 'which', [name], (err, stdout) => {
      let found: string | null = null;
      if (!err) {
        const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        found = lines.find((l) => /\.exe$/i.test(l)) ?? lines.find((l) => /\.(cmd|bat)$/i.test(l)) ?? lines[0] ?? null;
      }
      binCache.set(name, found);
      resolve(found);
    });
  });
}

export interface ProcResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** One line or fragment of what a CLI is doing, for the live terminal in the UI. */
export interface LogEvent {
  /** cmd: the command run. think / out: streamed reasoning and answer (fragments, appended). info, err: whole lines. */
  k: 'cmd' | 'think' | 'out' | 'info' | 'err';
  t: string;
}
export type OnLog = (e: LogEvent) => void;

export function run(
  bin: string,
  args: string[],
  opts: { cwd?: string; input?: string; signal?: AbortSignal; timeoutMs?: number; onLine?: (line: string) => void; onErrLine?: (line: string) => void } = {},
): Promise<ProcResult> {
  return new Promise((resolve, reject) => {
    const shim = isWin && /\.(cmd|bat)$/i.test(bin);
    // A .cmd shim needs a shell, so quote every argument ourselves.
    const quoted = shim ? args.map((a) => `"${a.replace(/"/g, '\\"')}"`) : args;
    const env = { ...process.env };
    // Don't let a parent Claude Code session leak its session markers into the child.
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_ENTRYPOINT;
    delete env.CLAUDE_CODE_SSE_PORT;
    // cmd.exe looks for programs in the current folder first: a `node.bat` planted in the user's repository
    // would run in place of the shim's node. This turns that lookup off.
    if (shim) env.NoDefaultCurrentDirectoryInExePath = '1';

    const child = spawn(shim ? `"${bin}"` : bin, quoted, {
      cwd: opts.cwd,
      env,
      shell: shim,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let outBuf = '';
    let errBuf = '';
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const kill = () => {
      if (isWin && child.pid) {
        // Kill the whole tree: the CLIs spawn helpers that outlive a plain kill().
        execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {});
      } else {
        child.kill('SIGTERM');
      }
    };
    const onAbort = () => {
      kill();
      finish(() => reject(new Error('cancelled')));
    };
    const timer = setTimeout(() => {
      kill();
      finish(() => reject(new Error('The AI ran for more than 6 minutes and was stopped.')));
    }, opts.timeoutMs ?? TIMEOUT_MS);

    if (opts.signal?.aborted) return onAbort();
    opts.signal?.addEventListener('abort', onAbort);

    // Lines are handed out as they complete, so the UI can follow the run live.
    const split = (buf: string, chunk: string, cb?: (l: string) => void) => {
      buf += chunk;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        if (line && cb) cb(line);
      }
      return buf;
    };
    child.stdout.setEncoding('utf8').on('data', (d: string) => {
      stdout += d;
      outBuf = split(outBuf, d, opts.onLine);
    });
    child.stderr.setEncoding('utf8').on('data', (d: string) => {
      stderr += d;
      errBuf = split(errBuf, d, opts.onErrLine);
    });
    child.on('error', (err) => finish(() => reject(err)));
    child.on('close', (code) => {
      if (outBuf && opts.onLine) opts.onLine(outBuf);
      if (errBuf && opts.onErrLine) opts.onErrLine(errBuf);
      finish(() => resolve({ code, stdout, stderr }));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(opts.input ?? '');
  });
}

/** Run one prompt through the user's own CLI login and return the model's final text. */
export async function runAi(o: RunOptions): Promise<string> {
  const bin = await resolveBin(o.provider);
  if (!bin) {
    throw new Error(
      o.provider === 'claude'
        ? 'The `claude` command is not on PATH. Install Claude Code and sign in first.'
        : 'The `codex` command is not on PATH. Install the Codex CLI and sign in first.',
    );
  }
  // An empty scratch directory: the CLI finds no project files, CLAUDE.md or AGENTS.md here.
  const dir = await mkdtemp(join(tmpdir(), 'xdev-draw-'));
  try {
    return o.provider === 'claude' ? await runClaude(bin, dir, o) : await runCodex(bin, dir, o);
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const parse = (line: string): any => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};
const tokens = (n: unknown) => (typeof n === 'number' ? (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)) : '?');

async function runClaude(bin: string, dir: string, o: RunOptions): Promise<string> {
  const log = o.onLog ?? (() => {});
  const sysFile = join(dir, 'system.md');
  await writeFile(sysFile, o.system, 'utf8');
  // No hooks (the user's or a repository's), no MCP servers, no skills or slash commands: a drawing job only
  // writes JSON. Exploring adds read-only tools in the user's folder and loads only the user's own settings.
  const settings = join(dir, 'settings.json');
  await writeFile(settings, JSON.stringify({ disableAllHooks: true }), 'utf8');
  const base = ['-p', '--system-prompt-file', sysFile, '--settings', settings, '--strict-mcp-config', '--disable-slash-commands'];
  const args = o.explore
    ? [...base, '--setting-sources', 'user', '--tools', 'Read', 'Grep', 'Glob', '--allowedTools', 'Read', 'Grep', 'Glob']
    : [...base, '--tools', ''];
  if (o.model) args.push('--model', o.model);
  if (o.effort) args.push('--effort', o.effort);
  // Always stream, so the terminal in the UI can follow the run.
  args.push('--output-format', 'stream-json', '--verbose', '--include-partial-messages');
  const images = o.images ?? [];
  if (images.length) args.push('--input-format', 'stream-json');
  if (o.explore) log({ k: 'info', t: `folder: ${o.explore} (read-only)` });
  log({ k: 'cmd', t: `claude -p${o.explore ? ' --tools Read,Grep,Glob' : ''}${o.model ? ` --model ${o.model}` : ''}${o.effort ? ` --effort ${o.effort}` : ''} --output-format stream-json${images.length ? ` (+${images.length} image${images.length > 1 ? 's' : ''})` : ''}` });

  const input = images.length
    ? JSON.stringify({
        type: 'user',
        message: {
          role: 'user',
          content: [
            ...images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: img.toString('base64') } })),
            { type: 'text', text: o.prompt },
          ],
        },
      }) + '\n'
    : o.prompt;

  let result: any = null;
  const r = await run(bin, args, {
    cwd: o.explore ?? dir, input, signal: o.signal, timeoutMs: o.explore ? 15 * 60 * 1000 : undefined,
    onLine: (line) => {
      const e = parse(line);
      if (!e) return;
      if (e.type === 'system' && e.subtype === 'init') log({ k: 'info', t: `model ${e.model}` });
      else if (e.type === 'assistant' && Array.isArray(e.message?.content)) {
        // The files and searches the model looks at while it explores the folder.
        for (const c of e.message.content) {
          if (c?.type === 'tool_use') log({ k: 'info', t: `→ ${c.name} ${c.input?.file_path ?? c.input?.pattern ?? c.input?.path ?? ''}`.trim() });
        }
      }
      else if (e.type === 'stream_event') {
        const ev = e.event;
        if (ev?.type === 'content_block_start' && ev.content_block?.type === 'thinking') log({ k: 'info', t: 'thinking…' });
        else if (ev?.type === 'content_block_delta' && ev.delta?.type === 'thinking_delta' && ev.delta.thinking) log({ k: 'think', t: ev.delta.thinking });
        else if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta') log({ k: 'out', t: ev.delta.text ?? '' });
      } else if (e.type === 'result') {
        result = e;
        const u = e.usage ?? {};
        log({
          k: e.is_error ? 'err' : 'info',
          t: `${e.is_error ? 'error' : 'done'} · ${Math.round((e.duration_ms ?? 0) / 100) / 10}s · in ${tokens((u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0))} · out ${tokens(u.output_tokens)}`,
        });
      }
    },
    onErrLine: (line) => log({ k: 'err', t: line }),
  });
  if (!result) result = r.stdout.split(/\r?\n/).map(parse).find((e) => e?.type === 'result');
  if (!result || result.is_error || typeof result.result !== 'string') {
    throw new Error(cliError('Claude', typeof result?.result === 'string' ? result.result : '', r));
  }
  return result.result;
}

/**
 * Codex brings the user's whole setup to every run: MCP servers (they run outside the read-only sandbox and
 * can read or write anything), plugins, hooks, a browser and computer use. A drawing job needs none of that,
 * so all of it is turned off; only a folder job keeps the shell, inside the read-only sandbox.
 */
const CODEX_OFF_ALWAYS = ['hooks', 'plugins', 'apps', 'browser_use', 'browser_use_external', 'computer_use', 'in_app_browser', 'image_generation', 'memories'];
const CODEX_OFF_UNLESS_EXPLORING = ['shell_tool', 'unified_exec', 'view_image'];
let codexFeatures: Promise<Set<string>> | null = null;

/** The feature flags this Codex knows: turning off an unknown one is an error, and versions differ. */
function knownCodexFeatures(bin: string): Promise<Set<string>> {
  codexFeatures ??= run(bin, ['features', 'list'], { timeoutMs: 20_000 })
    .then((r) => new Set(r.stdout.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((p) => p[0] && p[1] !== 'removed').map((p) => p[0])))
    .catch(() => new Set<string>());
  return codexFeatures;
}

/** MCP servers named in the user's Codex config.toml (plugin servers go with `plugins`). */
async function codexConfigServers(): Promise<string[]> {
  const home = process.env.CODEX_HOME ?? join(homedir(), '.codex');
  const text = await readFile(join(home, 'config.toml'), 'utf8').catch(() => '');
  return [...text.matchAll(/^\s*\[mcp_servers\.(?:"([A-Za-z0-9_-]+)"|([A-Za-z0-9_-]+))\]\s*$/gm)].map((m) => m[1] ?? m[2]);
}

async function codexLockdown(bin: string, exploring: boolean): Promise<string[]> {
  const known = await knownCodexFeatures(bin);
  const off = [...CODEX_OFF_ALWAYS, ...(exploring ? [] : CODEX_OFF_UNLESS_EXPLORING)].filter((f) => known.has(f));
  const args = off.flatMap((f) => ['--disable', f]);
  for (const name of await codexConfigServers()) args.push('-c', `mcp_servers.${name}.enabled=false`);
  args.push('-c', 'web_search="disabled"');
  return args;
}

async function runCodex(bin: string, dir: string, o: RunOptions): Promise<string> {
  const log = o.onLog ?? (() => {});
  const outFile = join(dir, 'last-message.txt');
  const args = ['exec', ...(await codexLockdown(bin, !!o.explore))];
  for (const [i, img] of (o.images ?? []).entries()) {
    const png = join(dir, `image-${i + 1}.png`);
    await writeFile(png, img);
    // `-i` takes several values, so it must be followed by another flag, never by the `-` prompt marker.
    args.push('-i', png);
  }
  args.push('--json', '--skip-git-repo-check', '--ephemeral', '--color', 'never', '-s', 'read-only', '-C', o.explore ?? dir, '-o', outFile);
  if (o.model) args.push('-m', o.model);
  if (o.effort) args.push('-c', `model_reasoning_effort=${o.effort}`);
  args.push('-');
  const n = o.images?.length ?? 0;
  log({ k: 'cmd', t: `codex exec --json -s read-only${o.model ? ` -m ${o.model}` : ''}${o.effort ? ` -c model_reasoning_effort=${o.effort}` : ''}${n ? ` (+${n} image${n > 1 ? 's' : ''})` : ''}` });
  const input = `${o.system}\n\n---\n\n${o.prompt}`;
  const seen = new Set<string>();
  if (o.explore) log({ k: 'info', t: `folder: ${o.explore} (read-only sandbox)` });
  const r = await run(bin, args, {
    cwd: o.explore ?? dir, input, signal: o.signal, timeoutMs: o.explore ? 15 * 60 * 1000 : undefined,
    onLine: (line) => {
      const e = parse(line);
      if (!e) return;
      const item = e.item;
      if (item?.type === 'command_execution' && e.type === 'item.started' && item.command) log({ k: 'info', t: `→ ${String(item.command).slice(0, 200)}` });
      if (e.type === 'thread.started') log({ k: 'info', t: 'thread started' });
      else if (item && (e.type === 'item.completed' || e.type === 'item.updated') && !seen.has(`${item.id}:${item.text}`)) {
        seen.add(`${item.id}:${item.text}`);
        if (item.type === 'reasoning' && item.text) log({ k: 'think', t: `${item.text}\n` });
        else if (item.type === 'agent_message' && e.type === 'item.completed') log({ k: 'out', t: item.text ?? '' });
        else if (item.type === 'error') log({ k: 'err', t: item.message ?? 'error' });
      } else if (e.type === 'turn.completed') {
        const u = e.usage ?? {};
        log({ k: 'info', t: `done · in ${tokens(u.input_tokens)} · out ${tokens(u.output_tokens)}${u.reasoning_output_tokens ? ` · reasoning ${tokens(u.reasoning_output_tokens)}` : ''}` });
      } else if (e.type === 'error' || e.type === 'turn.failed') log({ k: 'err', t: e.message ?? e.error?.message ?? 'error' });
    },
    onErrLine: (line) => {
      if (!/^\s*$/.test(line)) log({ k: 'err', t: line });
    },
  });
  const text = await readFile(outFile, 'utf8').catch(() => '');
  if (r.code !== 0 || !text.trim()) throw new Error(cliError('Codex', text, r));
  return text;
}

function cliError(name: string, text: string, r: ProcResult): string {
  const detail = (text.trim() || r.stderr.trim() || r.stdout.trim()).slice(-600);
  return `${name} CLI failed (exit ${r.code}). ${detail}`;
}

/** Pull the first complete JSON object out of a model reply. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  if (start < 0) throw new Error('AI không trả về JSON.');
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(cleaned.slice(start, i + 1));
  }
  throw new Error('JSON từ AI bị cắt giữa chừng.');
}
