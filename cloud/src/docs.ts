import { HttpError, int, json, now, randomToken, readJson, type Env } from './http';
import type { Caller } from './auth';

/**
 * Diagrams in the cloud: the list in D1, each revision's body in R2. A save names the revision it started from;
 * when someone saved in between, it gets 409 with the current revision and the client keeps both copies.
 */

const ID = /^[A-Za-z0-9_-]{16,40}$/;

const limits = (env: Env) => ({
  docs: int(env.MAX_DOCS, 500),
  docBytes: int(env.MAX_DOC_BYTES, 10_000_000),
  bytes: int(env.MAX_USER_BYTES, 200_000_000),
});

function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return s || null;
}

/** An xdraw document (version 2, with pages), as text. The editor cleans everything it opens; this only checks the shape. */
function docText(doc: unknown): string {
  const d = doc as { xdraw?: unknown; pages?: unknown };
  if (!d || typeof d !== 'object' || d.xdraw !== 2 || !Array.isArray(d.pages) || !d.pages.length || d.pages.length > 200) throw new HttpError(400, 'bad_doc');
  for (const p of d.pages as unknown[]) {
    const page = p as { scene?: unknown };
    if (!page || typeof page !== 'object' || !page.scene || typeof page.scene !== 'object') throw new HttpError(400, 'bad_doc');
  }
  return JSON.stringify(doc);
}

const blobKey = (userId: string, id: string, rev: number) => `d/${userId}/${id}/${rev}-${randomToken(9)}.json`;

async function usage(env: Env, userId: string): Promise<{ docs: number; bytes: number }> {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM docs WHERE user_id = ?').bind(userId).first<{ n: number; b: number }>();
  return { docs: r?.n ?? 0, bytes: r?.b ?? 0 };
}

export async function handleDocs(req: Request, env: Env, ctx: ExecutionContext, c: Caller, rest: string): Promise<Response> {
  const lim = limits(env);
  // Room for the name and the revision around the document.
  const bodyLimit = lim.docBytes + 4096;

  if (rest === '') {
    if (req.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT id, name, rev, size, updated_at FROM docs WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1000')
        .bind(c.userId).all<{ id: string; name: string; rev: number; size: number; updated_at: number }>();
      return json(200, {
        docs: results.map((r) => ({ id: r.id, name: r.name, rev: r.rev, size: r.size, updatedAt: r.updated_at })),
        usage: await usage(env, c.userId),
        limits: lim,
      });
    }
    if (req.method === 'POST') {
      const body = await readJson(req, bodyLimit);
      const name = cleanName(body?.name);
      if (!name) throw new HttpError(400, 'bad_name');
      const text = docText(body?.doc);
      if (text.length > lim.docBytes) throw new HttpError(413, 'too_large', { limit: lim.docBytes });
      const u = await usage(env, c.userId);
      if (u.docs >= lim.docs) throw new HttpError(409, 'quota_docs', { limit: lim.docs });
      if (u.bytes + text.length > lim.bytes) throw new HttpError(409, 'quota_bytes', { limit: lim.bytes });
      const id = randomToken(16);
      const key = blobKey(c.userId, id, 1);
      await env.BLOBS.put(key, text, { httpMetadata: { contentType: 'application/json' } });
      const at = now();
      await env.DB.prepare('INSERT INTO docs (id, user_id, name, rev, blob, size, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)')
        .bind(id, c.userId, name, key, text.length, at, at).run();
      return json(201, { id, name, rev: 1, size: text.length, updatedAt: at });
    }
    throw new HttpError(405, 'method_not_allowed');
  }

  const id = rest.slice(1);
  if (!rest.startsWith('/') || !ID.test(id)) throw new HttpError(404, 'not_found');
  const row = await env.DB.prepare('SELECT name, rev, blob, size, updated_at FROM docs WHERE id = ? AND user_id = ?')
    .bind(id, c.userId).first<{ name: string; rev: number; blob: string; size: number; updated_at: number }>();
  if (!row) throw new HttpError(404, 'not_found');

  if (req.method === 'GET') {
    let current = row;
    let obj = await env.BLOBS.get(current.blob);
    // A save swapped the revision between the two reads: read the new one.
    if (!obj) {
      const again = await env.DB.prepare('SELECT name, rev, blob, size, updated_at FROM docs WHERE id = ? AND user_id = ?')
        .bind(id, c.userId).first<typeof row>();
      if (!again) throw new HttpError(404, 'not_found');
      current = again;
      obj = await env.BLOBS.get(current.blob);
      if (!obj) throw new HttpError(500, 'missing_body');
    }
    const text = await obj.text();
    // The body is already JSON: put it in as it is.
    const head = JSON.stringify({ id, name: current.name, rev: current.rev, size: current.size, updatedAt: current.updated_at });
    return new Response(`${head.slice(0, -1)},"doc":${text}}`, {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  }

  if (req.method === 'PUT') {
    const body = await readJson(req, bodyLimit);
    const base = Number(body?.rev);
    if (!Number.isInteger(base) || base < 1) throw new HttpError(400, 'bad_rev');
    const name = body?.name === undefined ? null : cleanName(body.name);
    if (body?.name !== undefined && !name) throw new HttpError(400, 'bad_name');
    const text = docText(body?.doc);
    if (text.length > lim.docBytes) throw new HttpError(413, 'too_large', { limit: lim.docBytes });
    const u = await usage(env, c.userId);
    if (u.bytes - row.size + text.length > lim.bytes) throw new HttpError(409, 'quota_bytes', { limit: lim.bytes });
    if (base !== row.rev) throw new HttpError(409, 'conflict', { rev: row.rev, updatedAt: row.updated_at });
    const next = base + 1;
    const key = blobKey(c.userId, id, next);
    await env.BLOBS.put(key, text, { httpMetadata: { contentType: 'application/json' } });
    const at = now();
    const done = await env.DB.prepare('UPDATE docs SET rev = ?, blob = ?, size = ?, name = COALESCE(?, name), updated_at = ? WHERE id = ? AND user_id = ? AND rev = ?')
      .bind(next, key, text.length, name, at, id, c.userId, base).run();
    if (!done.meta.changes) {
      // Someone else saved first: this body was never the document's.
      ctx.waitUntil(env.BLOBS.delete(key));
      const now2 = await env.DB.prepare('SELECT rev, updated_at FROM docs WHERE id = ? AND user_id = ?').bind(id, c.userId).first<{ rev: number; updated_at: number }>();
      if (!now2) throw new HttpError(404, 'not_found');
      throw new HttpError(409, 'conflict', { rev: now2.rev, updatedAt: now2.updated_at });
    }
    ctx.waitUntil(env.BLOBS.delete(row.blob));
    return json(200, { id, rev: next, size: text.length, updatedAt: at, name: name ?? row.name });
  }

  if (req.method === 'PATCH') {
    const body = await readJson(req, 4096);
    const name = cleanName(body?.name);
    if (!name) throw new HttpError(400, 'bad_name');
    await env.DB.prepare('UPDATE docs SET name = ? WHERE id = ? AND user_id = ?').bind(name, id, c.userId).run();
    return json(200, { id, name });
  }

  if (req.method === 'DELETE') {
    const gone = await env.DB.prepare('DELETE FROM docs WHERE id = ? AND user_id = ? RETURNING blob').bind(id, c.userId).first<{ blob: string }>();
    if (gone) ctx.waitUntil(env.BLOBS.delete(gone.blob));
    return json(200, { ok: true });
  }

  throw new HttpError(405, 'method_not_allowed');
}
