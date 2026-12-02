/** Small helpers shared by the routes: answers, cookies, random tokens, hashing, request checks. */

export interface Env {
  DB: D1Database;
  /** Optional: diagram bodies go to R2 when bound, else into D1 (cloud/src/blobs.ts). */
  BLOBS?: R2Bucket;
  /** The site the editor is served from (https://draw.xdev.asia); writes made with a cookie must come from it. */
  SITE_ORIGIN: string;
  /** xDev ID: https://id.xdev.asia/api/auth */
  OIDC_ISSUER: string;
  OIDC_CLIENT_ID: string;
  /** A Wrangler secret, never in the repository. */
  OIDC_CLIENT_SECRET: string;
  /** Comma-separated emails that may sign in without an xDev ID grant: the owner's way in while setting up. */
  ALLOW_EMAILS?: string;
  /** Days a sign-in keeps the account usable (default 14); then a new sign-in rechecks the grant. */
  GRANT_DAYS?: string;
  MAX_DOCS?: string;
  MAX_DOC_BYTES?: string;
  MAX_USER_BYTES?: string;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

const NO_STORE = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

export function json(status: number, body: unknown, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...NO_STORE, ...headers } });
}

/** The few pages the Worker draws itself (linking an app, a refused sign-in): no script, no framing. */
export function html(status: number, body: string, headers: HeadersInit = {}): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      ...NO_STORE,
      // form-action also covers the redirect after the form: allowing an app goes on to its loopback address.
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' https: data:; form-action 'self' http://127.0.0.1:* http://localhost:*; frame-ancestors 'none'; base-uri 'none'",
      'x-frame-options': 'DENY',
      // Not "no-referrer": with it Chrome sends `Origin: null` on the page's own form POST, and the allow button
      // would fail the same-site check. same-origin still tells nothing to other hosts.
      'referrer-policy': 'same-origin',
      ...headers,
    },
  });
}

export function redirect(to: string, headers: HeadersInit = {}): Response {
  const h = new Headers(headers);
  h.set('location', to);
  h.set('cache-control', 'no-store');
  return new Response(null, { status: 302, headers: h });
}

export const now = () => Math.floor(Date.now() / 1000);

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of a) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 32 random bytes, URL-safe: tokens, states, verifiers. */
export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** PKCE S256: BASE64URL(SHA-256(verifier)). */
export async function challengeOf(verifier: string): Promise<string> {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
}

/** Constant-time comparison of two strings of the same alphabet. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const secureSite = (env: Env) => env.SITE_ORIGIN.startsWith('https://');

/** `__Host-` cookies on the https site; plain names on a local test site over http. */
export const cookieName = (env: Env, name: string) => (secureSite(env) ? `__Host-${name}` : name);

export function setCookie(env: Env, name: string, value: string, maxAge: number): string {
  return [`${cookieName(env, name)}=${value}`, 'Path=/', `Max-Age=${maxAge}`, 'HttpOnly', 'SameSite=Lax', ...(secureSite(env) ? ['Secure'] : [])].join('; ');
}

export function readCookie(req: Request, env: Env, name: string): string | null {
  const want = cookieName(env, name);
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === want) return part.slice(i + 1).trim() || null;
  }
  return null;
}

/** A write made with the site's cookie must come from the site's own pages (with SameSite=Lax, against CSRF). */
export function sameSite(req: Request, env: Env): boolean {
  return req.headers.get('origin') === env.SITE_ORIGIN;
}

/** A JSON body of at most `limit` bytes. */
export async function readJson(req: Request, limit: number): Promise<any> {
  if (!/^application\/json\s*(;|$)/i.test(req.headers.get('content-type') ?? '')) throw new HttpError(415, 'need_json');
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > limit) throw new HttpError(413, 'too_large', { limit });
  const text = await req.text();
  if (text.length > limit) throw new HttpError(413, 'too_large', { limit });
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new HttpError(400, 'not_json');
  }
}

/** Where to go after signing in: a path on the site, never another host. */
export function safeReturn(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value.slice(0, 2000);
}

export const int = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

/** Vietnamese or English for the Worker's own pages, from the browser's languages. */
export const langOf = (req: Request): 'vi' | 'en' => (/^\s*vi\b/i.test(req.headers.get('accept-language') ?? '') ? 'vi' : 'en');
