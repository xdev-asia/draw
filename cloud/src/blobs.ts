import type { Env } from './http';

/**
 * Where diagram bodies live: R2 when the Worker has a BLOBS bucket, otherwise D1 itself, split into parts that stay
 * under D1's 2 MB row limit. Keys are never reused (each revision gets its own), so a body is written once and only
 * read or deleted afterwards.
 */
export interface Blobs {
  put(key: string, text: string): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
}

/** Characters per D1 part: at most 1.2 MB of UTF-8 even when every character takes three bytes. */
const PART = 400_000;

function d1(db: D1Database): Blobs {
  return {
    async put(key, text) {
      const parts: string[] = [];
      for (let i = 0; i < text.length;) {
        let end = Math.min(text.length, i + PART);
        // Never split a surrogate pair: each part must be valid text on its own.
        if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
        parts.push(text.slice(i, end));
        i = end;
      }
      await db.batch(parts.map((p, n) => db.prepare('INSERT INTO blobs (key, part, data) VALUES (?, ?, ?)').bind(key, n, p)));
    },
    async get(key) {
      const { results } = await db.prepare('SELECT data FROM blobs WHERE key = ? ORDER BY part').bind(key).all<{ data: string }>();
      return results.length ? results.map((r) => r.data).join('') : null;
    },
    async delete(key) {
      await db.prepare('DELETE FROM blobs WHERE key = ?').bind(key).run();
    },
  };
}

function r2(bucket: R2Bucket): Blobs {
  return {
    async put(key, text) {
      await bucket.put(key, text, { httpMetadata: { contentType: 'application/json' } });
    },
    async get(key) {
      const obj = await bucket.get(key);
      return obj ? obj.text() : null;
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}

export const blobs = (env: Env): Blobs => (env.BLOBS ? r2(env.BLOBS) : d1(env.DB));
