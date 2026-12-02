import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, platform } from 'node:os';
import { dirname, join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * The installed app's link to the cloud (sign-in with xDev ID on draw.xdev.asia). The browser signs in on the site,
 * which hands this server a one-time code on its loopback address; the server trades it, with its PKCE verifier, for
 * an app token kept in a file only the user can read, and passes the editor's /api/me and /api/cloud/* calls on with
 * it. The editor's pages never see the token. Local mode only: a shared hub must not hold one person's token.
 */

const CLOUD = (process.env.XDRAW_CLOUD ?? 'https://draw.xdev.asia').replace(/\/$/, '');
const FILE = process.env.XDRAW_CLOUD_FILE
  ?? (platform() === 'win32'
    ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'xdev-draw', 'cloud.json')
    : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'xdev-draw', 'cloud.json'));

interface Saved {
  cloud: string;
  token: string;
  user: { email: string; name: string | null; picture: string | null };
  until?: number;
}

/** Sign-ins started from this server: state → verifier, the callback it expects, where to go after. */
const pending = new Map<string, { verifier: string; redirectUri: string; back: string; at: number }>();

function load(): Saved | null {
  try {
    const s = JSON.parse(readFileSync(FILE, 'utf8').replace(/^﻿/, ''));
    // A token for another cloud (XDRAW_CLOUD changed) is not sent there.
    return s && typeof s.token === 'string' && s.cloud === CLOUD ? (s as Saved) : null;
  } catch {
    return null;
  }
}

function save(s: Saved) {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(s, null, 1), { mode: 0o600 });
}

function forget() {
  rmSync(FILE, { force: true });
}

const b64url = (b: Buffer) => b.toString('base64url');

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function go(res: ServerResponse, to: string) {
  res.writeHead(302, { location: to, 'cache-control': 'no-store' });
  res.end();
}

/** A path on this app to return to, never another host. */
const safeBack = (v: string | null) => (v && v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') ? v.slice(0, 2000) : '/');

/** `?xdraw_cloud=<outcome>` on the page the sign-in returns to, so the editor can say how it went. */
function withOutcome(back: string, outcome: string): string {
  const u = new URL(back, 'http://x');
  u.searchParams.set('xdraw_cloud', outcome);
  return u.pathname + u.search + u.hash;
}

async function readAll(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

let ready: { at: number; ok: boolean } | null = null;

/**
 * Whether the site offers sign-in at all (its Worker is there and has an xDev ID client). Asked again after 10 minutes,
 * or 2 while the answer is no, so a newly configured site lights up soon. Unreachable counts as yes: the button then
 * leads to the browser's own "no connection" page rather than hiding the account for good.
 */
async function cloudReady(): Promise<boolean> {
  if (ready && Date.now() - ready.at < (ready.ok ? 10 : 2) * 60_000) return ready.ok;
  let ok = true;
  try {
    const r = await fetch(`${CLOUD}/api/me`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    const body = /application\/json/.test(r.headers.get('content-type') ?? '') ? ((await r.json()) as { cloud?: boolean }) : null;
    ok = !!body && r.ok && body.cloud !== false;
  } catch {
    ok = true;
  }
  ready = { at: Date.now(), ok };
  return ok;
}

/** True when this request was a cloud route (answered here). */
export async function handleCloud(req: IncomingMessage, res: ServerResponse, url: string, query: string, opts: { host: string; json: RegExp }): Promise<boolean> {
  const q = new URLSearchParams(query);

  if (url === '/api/auth/login' && req.method === 'GET') {
    const verifier = b64url(randomBytes(48));
    const state = b64url(randomBytes(24));
    // Back to this server the way the browser reached it (127.0.0.1 or localhost, this port or the dev server's).
    const redirectUri = `http://${opts.host}/api/cloud/callback`;
    const now = Date.now();
    for (const [k, v] of pending) if (now - v.at > 10 * 60_000) pending.delete(k);
    if (pending.size > 20) pending.delete(pending.keys().next().value!);
    pending.set(state, { verifier, redirectUri, back: safeBack(q.get('return')), at: now });
    const link = new URL(`${CLOUD}/api/auth/app`);
    link.search = new URLSearchParams({
      redirect_uri: redirectUri,
      state,
      code_challenge: b64url(createHash('sha256').update(verifier).digest()),
      code_challenge_method: 'S256',
      label: hostname().slice(0, 60),
    }).toString();
    go(res, link.toString());
    return true;
  }

  if (url === '/api/cloud/callback' && req.method === 'GET') {
    const state = q.get('state') ?? '';
    const p = pending.get(state);
    pending.delete(state);
    if (!p || Date.now() - p.at > 10 * 60_000) {
      go(res, withOutcome('/', 'expired'));
      return true;
    }
    if (q.get('error')) {
      go(res, withOutcome(p.back, 'denied'));
      return true;
    }
    try {
      const r = await fetch(`${CLOUD}/api/auth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: q.get('code') ?? '', code_verifier: p.verifier, redirect_uri: p.redirectUri }),
        signal: AbortSignal.timeout(20_000),
      });
      const data = (await r.json().catch(() => ({}))) as { token?: string; user?: Saved['user']; until?: number };
      if (!r.ok || !data.token || !data.user) throw new Error(`token ${r.status}`);
      save({ cloud: CLOUD, token: data.token, user: data.user, until: data.until });
      go(res, withOutcome(p.back, 'ok'));
    } catch {
      go(res, withOutcome(p.back, 'failed'));
    }
    return true;
  }

  if (url === '/api/auth/logout' && req.method === 'POST') {
    if (!opts.json.test(req.headers['content-type'] ?? '')) {
      send(res, 415, { error: 'need_json' });
      return true;
    }
    const s = load();
    forget();
    // Ends the token on the cloud too; signed out here either way.
    if (s) await fetch(`${CLOUD}/api/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${s.token}` }, signal: AbortSignal.timeout(10_000) }).catch(() => {});
    send(res, 200, { ok: true });
    return true;
  }

  if (url === '/api/me' || url === '/api/cloud/docs' || url.startsWith('/api/cloud/docs/') || url === '/api/cloud/prefs') {
    const s = load();
    if (!s) {
      // Signed out is an answer, not an error, for "who am I"; no sign-in is offered while the site has no cloud.
      if (url === '/api/me') send(res, 200, (await cloudReady()) ? { user: null, reason: 'signed_out', via: 'app' } : { user: null, cloud: false, via: 'app' });
      else send(res, 401, { error: 'signed_out', via: 'app' });
      return true;
    }
    if (req.method !== 'GET' && req.method !== 'DELETE' && !opts.json.test(req.headers['content-type'] ?? '')) {
      send(res, 415, { error: 'need_json' });
      return true;
    }
    let body: string | undefined;
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') body = (await readAll(req, 24_000_000)).toString('utf8');
    let r: Response;
    try {
      r = await fetch(`${CLOUD}${url}${query ? `?${query}` : ''}`, {
        method: req.method,
        headers: { authorization: `Bearer ${s.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body,
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      // No network: the editor keeps working and says so; the account is still known.
      send(res, 503, { error: 'offline', user: s.user });
      return true;
    }
    const text = await r.text();
    // The cloud no longer knows this token (signed out there, or removed): forget it here too.
    if (/"signed_out"/.test(text) && (r.status === 401 || (r.status === 200 && url === '/api/me'))) forget();
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(text);
    return true;
  }

  return false;
}
