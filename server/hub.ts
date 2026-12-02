import type { IncomingMessage, Server } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { OnLog } from './ai.ts';
import type { ProviderInfo } from './cli-info.ts';
import type { Job } from './generate.ts';

/**
 * Hub mode: the deployed copy has no signed-in CLI, so an agent on a machine that has one dials in
 * over a WebSocket and runs the jobs. The agent connects out, so that machine needs no open port.
 * One agent at a time; a new connection replaces the old one.
 */

interface Pending {
  resolve: (v: any) => void;
  reject: (e: Error) => void;
  log?: OnLog;
}

interface Agent {
  ws: WebSocket;
  host: string;
  since: Date;
  pending: Map<string, Pending>;
  alive: boolean;
}

let agent: Agent | null = null;
let seq = 0;

export const OFFLINE: ProviderInfo = {
  installed: false, version: null, loggedIn: false, account: null,
  defaultModel: null, defaultEffort: null, models: [], source: 'agent offline',
};

export function agentStatus() {
  return agent
    ? { mode: 'agent' as const, online: true, host: agent.host, since: agent.since.toISOString() }
    : { mode: 'agent' as const, online: false };
}

function tokenOk(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function attachHub(server: Server, token: string) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 24 * 1024 * 1024 });

  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    socket.on('error', () => {});
    // A malformed request line must not take the hub down: an exception here would end the process.
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://hub');
    } catch {
      socket.end('HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n');
      return;
    }
    const given = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '') || null;
    if (url.pathname !== '/api/agent' || !tokenOk(given, token)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const host = String(url.searchParams.get('host') ?? 'agent').slice(0, 64);
      if (agent) {
        failAll(agent, '@agentLost');
        agent.ws.close(4000, 'replaced');
      }
      const me: Agent = { ws, host, since: new Date(), pending: new Map(), alive: true };
      agent = me;
      console.log(`agent online: ${host}`);

      ws.on('pong', () => (me.alive = true));
      ws.on('message', (data) => {
        let msg: any;
        try {
          msg = JSON.parse(String(data));
        } catch {
          return;
        }
        const p = me.pending.get(msg.id);
        if (!p) return;
        // Progress for the terminal panel; the job is still running.
        if (msg.type === 'log') {
          if (Array.isArray(msg.events)) for (const e of msg.events) p.log?.(e);
          return;
        }
        me.pending.delete(msg.id);
        if (msg.ok) p.resolve(msg.data);
        else p.reject(new Error(msg.error || 'agent error'));
      });
      ws.on('close', () => {
        failAll(me, '@agentLost');
        if (agent === me) {
          agent = null;
          console.log(`agent offline: ${host}`);
        }
      });
      ws.on('error', () => {});
    });
  });

  // Drop an agent that stops answering pings (sleeping laptop, dead network) instead of waiting on it.
  setInterval(() => {
    if (!agent) return;
    if (!agent.alive) {
      agent.ws.terminate();
      return;
    }
    agent.alive = false;
    agent.ws.ping();
  }, 20_000).unref();
}

function failAll(a: Agent, message: string) {
  for (const p of a.pending.values()) p.reject(new Error(message));
  a.pending.clear();
}

function call<T>(type: string, payload: object, signal?: AbortSignal, log?: OnLog): Promise<T> {
  const a = agent;
  if (!a) return Promise.reject(new Error('@agentOffline'));
  const id = `${Date.now().toString(36)}-${++seq}`;
  return new Promise<T>((resolve, reject) => {
    a.pending.set(id, { resolve, reject, log });
    a.ws.send(JSON.stringify({ type, id, ...payload }));
    signal?.addEventListener('abort', () => {
      if (!a.pending.delete(id)) return;
      if (a.ws.readyState === a.ws.OPEN) a.ws.send(JSON.stringify({ type: 'cancel', id }));
      reject(new Error('cancelled'));
    });
  });
}

/**
 * A hub has no sign-in: everyone who can reach it sees it, so the agent owner's email is not passed on:
 * viewers see the plan and the login method, not whose account it is.
 */
function redact(info: ProviderInfo): ProviderInfo {
  const account = info.account?.replace(/[^\s·]+@[^\s·]+/g, '').replace(/^\s*·\s*|\s*·\s*$/g, '').trim() || null;
  return { ...info, account };
}

export const agentProviders = (refresh: boolean) =>
  call<Record<'claude' | 'codex', ProviderInfo>>('providers', { refresh }, AbortSignal.timeout(45_000)).then((p) => ({
    claude: redact(p.claude),
    codex: redact(p.codex),
  }));

/**
 * Run flow's voice, said on the agent machine: on a server CPU without AVX2 Piper takes several times longer
 * than the line itself, a laptop takes a tenth of a second. Answers WAV bytes.
 */
export async function agentTts(voice: string, text: string, rate: number, signal: AbortSignal): Promise<Buffer> {
  const b64 = await call<string>('tts', { voice, text, rate }, signal);
  return Buffer.from(b64, 'base64');
}

/** Jobs the hub sends at once; the agent laptop runs a CLI for each, so the rest are refused. */
const MAX_RUNS = 3;
let runs = 0;

export async function agentRun(job: Job, signal: AbortSignal, log?: OnLog): Promise<string> {
  if (!agent) throw new Error('@agentOffline');
  if (runs >= MAX_RUNS) throw new Error('@agentBusy');
  runs++;
  try {
    return await call<string>('run', { job }, signal, log);
  } finally {
    runs--;
  }
}
