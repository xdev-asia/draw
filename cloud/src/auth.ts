import {
  HttpError, challengeOf, int, json, langOf, now, randomToken, readCookie, readJson, redirect, safeEqual, safeReturn, sameSite, setCookie, sha256,
  html, type Env,
} from './http';
import { allowed, authorizeUrl, finishSignIn } from './oidc';
import { failPage, linkPage, notAllowedPage } from './pages';

/**
 * Who is calling: a browser with the site's session cookie, or an installed app with its bearer token.
 *
 * - Sign-in (`/api/auth/login` → xDev ID → `/api/auth/callback`) checks the account's grant and opens a web session.
 * - An installed app links through its loopback address (`/api/auth/app` → allow → `http://127.0.0.1:<port>/...`
 *   with a one-time code) and trades the code plus its PKCE verifier for a token (`/api/auth/token`).
 * - xDev ID gives no refresh token, so a sign-in vouches for the account for GRANT_DAYS; after that every session and
 *   app token of the account answers `reauth` until the person signs in again.
 */

const DAY = 86_400;
const WEB_TTL = 30 * DAY;
const APP_TTL = 180 * DAY;
const LOGIN_TTL = 600;
const CODE_TTL = 120;

export interface Caller {
  userId: string;
  email: string;
  name: string | null;
  picture: string | null;
  kind: 'web' | 'app';
  hash: string;
  /** When the grant lapses (unix seconds). */
  until: number;
}

const grantSeconds = (env: Env) => int(env.GRANT_DAYS, 14) * DAY;

function tokenOf(req: Request, env: Env): { token: string; kind: 'web' | 'app' } | null {
  const auth = req.headers.get('authorization') ?? '';
  const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(auth);
  if (m) return { token: m[1], kind: 'app' };
  const c = readCookie(req, env, 'xdraw_s');
  return c && /^[A-Za-z0-9_-]{20,200}$/.test(c) ? { token: c, kind: 'web' } : null;
}

/** The caller, `reauth` when the account's sign-in is too old, or null. */
export async function caller(req: Request, env: Env, ctx: ExecutionContext): Promise<Caller | 'reauth' | null> {
  const t = tokenOf(req, env);
  if (!t) return null;
  const hash = await sha256(t.token);
  const row = await env.DB.prepare(
    `SELECT s.kind, s.used_at, s.expires_at, u.id, u.email, u.name, u.picture, u.checked_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ?`,
  ).bind(hash).first<{ kind: 'web' | 'app'; used_at: number; expires_at: number; id: string; email: string; name: string | null; picture: string | null; checked_at: number }>();
  const at = now();
  if (!row || row.kind !== t.kind) return null;
  if (row.expires_at < at) {
    ctx.waitUntil(env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(hash).run());
    return null;
  }
  const until = row.checked_at + grantSeconds(env);
  if (until < at) return 'reauth';
  // Sliding expiry, written at most once an hour.
  if (row.used_at < at - 3600) {
    ctx.waitUntil(env.DB.prepare('UPDATE sessions SET used_at = ?, expires_at = ? WHERE hash = ?').bind(at, at + (row.kind === 'web' ? WEB_TTL : APP_TTL), hash).run());
  }
  return { userId: row.id, email: row.email, name: row.name, picture: row.picture, kind: row.kind, hash, until };
}

/** The caller, or a 401 the client understands (`signed_out` or `reauth`). */
export async function need(req: Request, env: Env, ctx: ExecutionContext): Promise<Caller> {
  const c = await caller(req, env, ctx);
  if (c === 'reauth') throw new HttpError(401, 'reauth');
  if (!c) throw new HttpError(401, 'signed_out');
  // A cookie is sent by the browser on its own: writes must come from the site's pages.
  if (c.kind === 'web' && req.method !== 'GET' && req.method !== 'HEAD' && !sameSite(req, env)) throw new HttpError(403, 'cross_site');
  return c;
}

export const publicUser = (c: Pick<Caller, 'email' | 'name' | 'picture'>) => ({ email: c.email, name: c.name, picture: c.picture });

async function newSession(env: Env, userId: string, kind: 'web' | 'app', label: string | null): Promise<{ token: string; expires: number }> {
  const token = randomToken();
  const at = now();
  const expires = at + (kind === 'web' ? WEB_TTL : APP_TTL);
  await env.DB.prepare('INSERT INTO sessions (hash, user_id, kind, label, created_at, used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), userId, kind, label, at, at, expires).run();
  return { token, expires };
}

// --- Web sign-in -------------------------------------------------------------------------------------------------

export async function login(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const returnTo = safeReturn(url.searchParams.get('return'));
  const state = randomToken();
  const verifier = randomToken(48);
  const nonce = randomToken();
  const at = now();
  await env.DB.prepare('INSERT INTO logins (state, verifier, nonce, return_to, created_at) VALUES (?, ?, ?, ?, ?)').bind(state, verifier, nonce, returnTo, at).run();
  ctx.waitUntil(env.DB.prepare('DELETE FROM logins WHERE created_at < ?').bind(at - LOGIN_TTL).run());
  return redirect(await authorizeUrl(env, state, nonce, await challengeOf(verifier)), { 'set-cookie': setCookie(env, 'xdraw_st', state, LOGIN_TTL) });
}

export async function callback(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const lang = langOf(req);
  const state = url.searchParams.get('state') ?? '';
  const bound = readCookie(req, env, 'xdraw_st') ?? '';
  const clearState = setCookie(env, 'xdraw_st', '', 0);
  // The state must be the one this browser started with (no login CSRF), and is used once.
  const row = state && bound && safeEqual(state, bound)
    ? await env.DB.prepare('DELETE FROM logins WHERE state = ? RETURNING verifier, nonce, return_to, created_at').bind(state).first<{ verifier: string; nonce: string; return_to: string; created_at: number }>()
    : null;
  if (!row || row.created_at < now() - LOGIN_TTL) return html(400, failPage(lang, 'expired', env.SITE_ORIGIN), { 'set-cookie': clearState });
  if (url.searchParams.get('error')) return html(400, failPage(lang, 'cancelled', env.SITE_ORIGIN, row.return_to), { 'set-cookie': clearState });
  const code = url.searchParams.get('code');
  if (!code) return html(400, failPage(lang, 'expired', env.SITE_ORIGIN, row.return_to), { 'set-cookie': clearState });

  let who;
  try {
    who = await finishSignIn(env, code, row.verifier, row.nonce);
  } catch (err) {
    console.error('sign-in failed', err instanceof HttpError ? `${err.code} ${JSON.stringify(err.extra)}` : String(err));
    return html(502, failPage(lang, 'server', env.SITE_ORIGIN, row.return_to), { 'set-cookie': clearState });
  }
  if (!allowed(env, who)) return html(403, notAllowedPage(lang, who.email, env.SITE_ORIGIN), { 'set-cookie': clearState });

  const at = now();
  const user = await env.DB.prepare(
    `INSERT INTO users (id, sub, email, name, picture, role, created_at, seen_at, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture, role = excluded.role,
       seen_at = excluded.seen_at, checked_at = excluded.checked_at
     RETURNING id`,
  ).bind(randomToken(16), who.sub, who.email, who.name, who.picture, who.role, at, at, at).first<{ id: string }>();
  // A session cookie this browser already had (perhaps another account) ends here.
  const old = readCookie(req, env, 'xdraw_s');
  if (old) await env.DB.prepare("DELETE FROM sessions WHERE hash = ? AND kind = 'web'").bind(await sha256(old)).run();
  const { token } = await newSession(env, user!.id, 'web', null);
  const headers = new Headers();
  headers.append('set-cookie', clearState);
  headers.append('set-cookie', setCookie(env, 'xdraw_s', token, WEB_TTL));
  return redirect(`${env.SITE_ORIGIN}${row.return_to}`, headers);
}

export async function logout(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const t = tokenOf(req, env);
  if (t?.kind === 'web' && !sameSite(req, env)) throw new HttpError(403, 'cross_site');
  if (t) await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha256(t.token)).run();
  return json(200, { ok: true }, t?.kind === 'web' ? { 'set-cookie': setCookie(env, 'xdraw_s', '', 0) } : {});
}

/** Signed out is an ordinary answer here (200, `user: null`), not an error the browser logs on every page load. */
export async function me(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const c = await caller(req, env, ctx);
  if (c === 'reauth') return json(200, { user: null, reason: 'reauth' });
  if (!c) return json(200, { user: null, reason: 'signed_out' });
  return json(200, { user: publicUser(c), kind: c.kind, until: c.until });
}

// --- Linking an installed app (loopback + PKCE) -------------------------------------------------------------------

/** Only the app's own callback on this computer: http://127.0.0.1:<port>/api/cloud/callback (or localhost). */
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost):(\d{2,5})\/api\/cloud\/callback$/;

interface LinkRequest {
  redirect_uri: string;
  state: string;
  code_challenge: string;
  label: string;
}

function linkRequest(p: URLSearchParams): LinkRequest | null {
  const redirectUri = p.get('redirect_uri') ?? '';
  const m = LOOPBACK.exec(redirectUri);
  const port = m ? Number(m[2]) : 0;
  const state = p.get('state') ?? '';
  const challenge = p.get('code_challenge') ?? '';
  if (!m || port < 1024 || port > 65535) return null;
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(state)) return null;
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || (p.get('code_challenge_method') ?? 'S256') !== 'S256') return null;
  const label = (p.get('label') ?? '').replace(/[\x00-\x1f\x7f<>]/g, '').trim().slice(0, 60) || 'this computer';
  return { redirect_uri: redirectUri, state, code_challenge: challenge, label };
}

/** The app opened this in the browser: sign in first if needed, then ask before handing the app a code. */
export async function linkStart(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const link = linkRequest(url.searchParams);
  if (!link) return json(400, { error: 'bad_link_request' });
  const c = await caller(req, env, ctx);
  if (!c || c === 'reauth' || c.kind !== 'web') return redirect(`/api/auth/login?return=${encodeURIComponent(url.pathname + url.search)}`);
  return html(200, linkPage(langOf(req), link.label, c.email, { ...link, code_challenge_method: 'S256' }));
}

export async function linkDecide(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!sameSite(req, env)) throw new HttpError(403, 'cross_site');
  const form = new URLSearchParams(await req.text());
  const link = linkRequest(form);
  if (!link) return json(400, { error: 'bad_link_request' });
  const back = new URL(link.redirect_uri);
  back.searchParams.set('state', link.state);
  if (form.get('decision') !== 'allow') {
    back.searchParams.set('error', 'access_denied');
    return redirect(back.toString());
  }
  const c = await caller(req, env, ctx);
  if (!c || c === 'reauth' || c.kind !== 'web') return redirect(`/api/auth/login?return=${encodeURIComponent('/')}`);
  const code = randomToken();
  await env.DB.prepare('INSERT INTO codes (hash, user_id, challenge, redirect_uri, label, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(code), c.userId, link.code_challenge, link.redirect_uri, link.label, now() + CODE_TTL).run();
  ctx.waitUntil(env.DB.prepare('DELETE FROM codes WHERE expires_at < ?').bind(now()).run());
  back.searchParams.set('code', code);
  return redirect(back.toString());
}

/** The app trades its code and PKCE verifier for a token it keeps on the computer. */
export async function linkToken(req: Request, env: Env): Promise<Response> {
  const body = await readJson(req, 4096);
  const code = String(body?.code ?? '');
  const verifier = String(body?.code_verifier ?? '');
  const redirectUri = String(body?.redirect_uri ?? '');
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return json(400, { error: 'invalid_grant' });
  const row = await env.DB.prepare('DELETE FROM codes WHERE hash = ? RETURNING user_id, challenge, redirect_uri, label, expires_at')
    .bind(await sha256(code)).first<{ user_id: string; challenge: string; redirect_uri: string; label: string | null; expires_at: number }>();
  if (!row || row.expires_at < now() || row.redirect_uri !== redirectUri || !safeEqual(await challengeOf(verifier), row.challenge)) {
    return json(400, { error: 'invalid_grant' });
  }
  const user = await env.DB.prepare('SELECT email, name, picture, checked_at FROM users WHERE id = ?').bind(row.user_id)
    .first<{ email: string; name: string | null; picture: string | null; checked_at: number }>();
  if (!user || user.checked_at + grantSeconds(env) < now()) return json(400, { error: 'invalid_grant' });
  const { token, expires } = await newSession(env, row.user_id, 'app', row.label);
  return json(200, { token, expires, user: publicUser(user), until: user.checked_at + grantSeconds(env) });
}
