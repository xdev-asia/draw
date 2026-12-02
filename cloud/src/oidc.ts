import { HttpError, type Env } from './http';

/**
 * xDev ID (OpenID Connect): a confidential client with PKCE S256, client_secret_basic, scopes openid profile email.
 * xDev ID issues no refresh token and puts the app grant (`xdev_role`) only in userinfo, so the grant is read once
 * per sign-in. Endpoints come from the issuer's discovery document, else xDev ID's own `/oauth2/*` paths.
 */

interface Endpoints {
  authorize: string;
  token: string;
  userinfo: string;
}

const cache = new Map<string, { at: number; endpoints: Endpoints }>();

const httpsOr = (v: unknown, allowHttp: boolean): string | null => {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || (allowHttp && u.protocol === 'http:') ? u.toString() : null;
  } catch {
    return null;
  }
};

export async function endpoints(env: Env): Promise<Endpoints> {
  const issuer = env.OIDC_ISSUER.replace(/\/$/, '');
  const hit = cache.get(issuer);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.endpoints;
  // A local test provider runs over http; the real one is https only.
  const allowHttp = issuer.startsWith('http://');
  let found: Endpoints = { authorize: `${issuer}/oauth2/authorize`, token: `${issuer}/oauth2/token`, userinfo: `${issuer}/oauth2/userinfo` };
  try {
    const res = await fetch(`${issuer}/.well-known/openid-configuration`, { headers: { accept: 'application/json' } });
    if (res.ok) {
      const doc = (await res.json()) as Record<string, unknown>;
      const authorize = httpsOr(doc.authorization_endpoint, allowHttp);
      const token = httpsOr(doc.token_endpoint, allowHttp);
      const userinfo = httpsOr(doc.userinfo_endpoint, allowHttp);
      if (doc.issuer === issuer && authorize && token && userinfo) found = { authorize, token, userinfo };
    }
  } catch {
    // Unreachable for now: the default paths, asked again on the next sign-in.
  }
  cache.set(issuer, { at: Date.now(), endpoints: found });
  return found;
}

export const callbackUrl = (env: Env) => `${env.SITE_ORIGIN}/api/auth/callback`;

export async function authorizeUrl(env: Env, state: string, nonce: string, challenge: string): Promise<string> {
  const u = new URL((await endpoints(env)).authorize);
  u.search = new URLSearchParams({
    response_type: 'code',
    client_id: env.OIDC_CLIENT_ID,
    redirect_uri: callbackUrl(env),
    scope: 'openid profile email',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  return u.toString();
}

export interface Identity {
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
  /** The grant xDev ID gives this account on draw's client ('admin' | 'member'), or null. */
  role: string | null;
}

function claimsOf(jwt: string): Record<string, unknown> | null {
  const part = jwt.split('.')[1];
  if (!part) return null;
  try {
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')));
  } catch {
    return null;
  }
}

/**
 * Trade the code for tokens, check the ID token's claims, then read userinfo. The ID token comes straight from the
 * token endpoint over TLS, so its claims are checked without verifying the signature (OIDC Core 3.1.3.7).
 */
export async function finishSignIn(env: Env, code: string, verifier: string, nonce: string): Promise<Identity> {
  const ep = await endpoints(env);
  const basic = btoa(`${encodeURIComponent(env.OIDC_CLIENT_ID)}:${encodeURIComponent(env.OIDC_CLIENT_SECRET)}`);
  const res = await fetch(ep.token, {
    method: 'POST',
    headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl(env), code_verifier: verifier }),
  });
  if (!res.ok) throw new HttpError(502, 'token_failed', { status: res.status });
  const tokens = (await res.json()) as { access_token?: string; id_token?: string };
  if (!tokens.access_token || !tokens.id_token) throw new HttpError(502, 'token_failed');
  const id = claimsOf(tokens.id_token);
  const issuer = env.OIDC_ISSUER.replace(/\/$/, '');
  const aud = id?.aud;
  const audOk = aud === env.OIDC_CLIENT_ID || (Array.isArray(aud) && aud.includes(env.OIDC_CLIENT_ID));
  if (!id || id.iss !== issuer || !audOk || id.nonce !== nonce || typeof id.sub !== 'string' || typeof id.exp !== 'number' || id.exp * 1000 < Date.now() - 60_000) {
    throw new HttpError(502, 'bad_id_token');
  }
  const info = await fetch(ep.userinfo, { headers: { authorization: `Bearer ${tokens.access_token}`, accept: 'application/json' } });
  if (!info.ok) throw new HttpError(502, 'userinfo_failed', { status: info.status });
  const u = (await info.json()) as Record<string, unknown>;
  if (u.sub !== id.sub) throw new HttpError(502, 'bad_userinfo');
  if (u.email_verified !== true || typeof u.email !== 'string' || !u.email) throw new HttpError(403, 'email_unverified');
  return {
    sub: id.sub,
    email: u.email.toLowerCase(),
    name: typeof u.name === 'string' && u.name.trim() ? u.name.trim().slice(0, 120) : null,
    picture: typeof u.picture === 'string' && /^https:\/\//.test(u.picture) ? u.picture.slice(0, 1000) : null,
    role: typeof u.xdev_role === 'string' && u.xdev_role ? u.xdev_role : null,
  };
}

/** Granted on xDev ID, or listed in ALLOW_EMAILS. */
export function allowed(env: Env, who: Identity): boolean {
  if (who.role) return true;
  const list = (env.ALLOW_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.includes(who.email);
}
