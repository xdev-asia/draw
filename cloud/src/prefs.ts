import { HttpError, json, now, readJson, type Env } from './http';
import type { Caller } from './auth';

/** What follows the account besides diagrams (the personal node library), one JSON object with a revision. */

const LIMIT = 512_000;

export async function handlePrefs(req: Request, env: Env, c: Caller): Promise<Response> {
  if (req.method === 'GET') {
    const row = await env.DB.prepare('SELECT body, rev, updated_at FROM prefs WHERE user_id = ?').bind(c.userId).first<{ body: string; rev: number; updated_at: number }>();
    if (!row) return json(200, { rev: 0, prefs: {}, updatedAt: null });
    return new Response(`{"rev":${row.rev},"updatedAt":${row.updated_at},"prefs":${row.body}}`, {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  }
  if (req.method === 'PUT') {
    const body = await readJson(req, LIMIT + 1024);
    const base = Number(body?.rev);
    const prefs = body?.prefs;
    if (!Number.isInteger(base) || base < 0) throw new HttpError(400, 'bad_rev');
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) throw new HttpError(400, 'bad_prefs');
    const text = JSON.stringify(prefs);
    if (text.length > LIMIT) throw new HttpError(413, 'too_large', { limit: LIMIT });
    const at = now();
    const done = base === 0
      ? await env.DB.prepare('INSERT INTO prefs (user_id, body, rev, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(user_id) DO NOTHING').bind(c.userId, text, at).run()
      : await env.DB.prepare('UPDATE prefs SET body = ?, rev = rev + 1, updated_at = ? WHERE user_id = ? AND rev = ?').bind(text, at, c.userId, base).run();
    if (!done.meta.changes) {
      // Changed on another device: the client merges with this and tries again.
      const row = await env.DB.prepare('SELECT body, rev FROM prefs WHERE user_id = ?').bind(c.userId).first<{ body: string; rev: number }>();
      throw new HttpError(409, 'conflict', { rev: row?.rev ?? 0, prefs: row ? JSON.parse(row.body) : {} });
    }
    return json(200, { rev: base + 1, updatedAt: at });
  }
  throw new HttpError(405, 'method_not_allowed');
}
