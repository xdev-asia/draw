/**
 * Runs on a machine where `claude` and `codex` are signed in, and does the AI work for a deployed
 * xdev-draw (the hub). It dials out to the hub, so this machine needs no open port.
 *
 *   npm run agent
 *
 * Settings come from the environment or from `.env.agent` next to package.json:
 *   XDRAW_HUB          the hub's address, e.g. https://draw.example.com
 *   XDRAW_AGENT_TOKEN  the token the hub was deployed with
 */
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAi } from './ai.ts';
import { providerInfo } from './cli-info.ts';
import { batchLogs } from './logbatch.ts';
import { synthesizeInstalling } from './tts.ts';
import { effort as cleanEffort, model as cleanModel, type Job } from './generate.ts';

/** Jobs run at once on this machine; more are refused until one finishes. */
const MAX_JOBS = 3;

const envFile = join(dirname(fileURLToPath(import.meta.url)), '..', '.env.agent');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const HUB = (process.env.XDRAW_HUB ?? '').replace(/\/+$/, '');
const TOKEN = process.env.XDRAW_AGENT_TOKEN ?? '';
if (!HUB || !TOKEN) {
  console.error('Thiếu XDRAW_HUB hoặc XDRAW_AGENT_TOKEN (đặt trong biến môi trường hoặc file .env.agent).');
  // 2: a setup problem that a restart will not fix (scripts/agent-loop.ps1 stops on it).
  process.exit(2);
}

const url = `${HUB.replace(/^http/, 'ws')}/api/agent?host=${encodeURIComponent(hostname())}`;
const running = new Map<string, AbortController>();
let delay = 1000;

function connect() {
  // Node's built-in WebSocket takes headers through this non-standard init (undici).
  const ws = new WebSocket(url, { headers: { authorization: `Bearer ${TOKEN}` } } as any);

  ws.addEventListener('open', () => {
    delay = 1000;
    console.log(`Đã kết nối ${HUB} với tên ${hostname()}. Đang chờ việc…`);
  });

  ws.addEventListener('message', async (ev) => {
    let msg: any;
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    const reply = (ok: boolean, data?: unknown, error?: string) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: msg.id, ok, data, error }));
    };

    if (msg.type === 'cancel') {
      running.get(msg.id)?.abort();
      return;
    }
    if (msg.type === 'providers') {
      try {
        reply(true, await providerInfo(!!msg.refresh));
      } catch (err) {
        reply(false, undefined, err instanceof Error ? err.message : String(err));
      }
      return;
    }
    // Run flow's voice for the hub: Piper on this machine (catalog voices only, downloaded once, digests checked).
    if (msg.type === 'tts') {
      try {
        const audio = await synthesizeInstalling(String(msg.voice ?? ''), String(msg.text ?? '').slice(0, 800), Number(msg.rate) || 1);
        reply(true, audio.toString('base64'));
      } catch (err) {
        reply(false, undefined, err instanceof Error ? err.message : String(err));
      }
      return;
    }
    if (msg.type === 'run') {
      const job: Job = msg.job;
      if (running.size >= MAX_JOBS) {
        reply(false, undefined, '@agentBusy');
        return;
      }
      const ctl = new AbortController();
      running.set(msg.id, ctl);
      const t0 = Date.now();
      console.log(`→ ${job.provider}${job.model ? ` (${job.model})` : ''}${job.images?.length ? ` + ${job.images.length} image(s)` : ''}`);
      // Progress goes to the hub as it happens, batched, for the terminal panel in the browser.
      const { log, flush } = batchLogs((events) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: msg.id, type: 'log', events }));
      });
      try {
        const text = await runAi({
          provider: job.provider === 'codex' ? 'codex' : 'claude',
          // Checked again here: the hub is trusted for jobs, not for what goes on this machine's command line.
          model: cleanModel(job.model),
          effort: cleanEffort(job.effort),
          system: String(job.system),
          prompt: String(job.prompt),
          images: Array.isArray(job.images) ? job.images.slice(0, 4).map((b) => Buffer.from(String(b), 'base64')) : undefined,
          signal: ctl.signal,
          onLog: log,
        });
        flush();
        console.log(`✓ ${job.provider} · ${Math.round((Date.now() - t0) / 1000)} giây`);
        reply(true, text);
      } catch (err) {
        flush();
        const message = err instanceof Error ? err.message : String(err);
        console.log(`✗ ${job.provider} · ${message.slice(0, 160)}`);
        reply(false, undefined, message);
      } finally {
        running.delete(msg.id);
      }
    }
  });

  ws.addEventListener('close', (ev) => {
    for (const c of running.values()) c.abort();
    running.clear();
    if (ev.code === 4000) {
      // Reconnecting here would kick the other agent off in turn, forever.
      console.log('Một máy khác đã kết nối thay máy này. Agent dừng.');
      process.exit(0);
    }
    console.log(`Mất kết nối (${ev.code}). Thử lại sau ${Math.round(delay / 1000)} giây.`);
    setTimeout(connect, delay);
    delay = Math.min(delay * 2, 30_000);
  });
  ws.addEventListener('error', () => {
    /* close follows and schedules the retry */
  });
}

connect();
