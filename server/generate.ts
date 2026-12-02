import { extractJson, type Provider } from './ai.ts';
import { msg, type Lang, type MsgKey } from './i18n.ts';
import { EXPLORE, ICON_SYSTEM, TRANSLATE_SYSTEM, buildSystemPrompt, buildUserPrompt, flowsSystem, iconUserPrompt, translateUserPrompt, type Mode } from './prompt.ts';
import { loadSkills } from './skills.ts';

/** One CLI run, everything decided: what the local server runs itself or sends to the agent. */
export interface Job {
  provider: Provider;
  model?: string;
  effort?: string;
  system: string;
  prompt: string;
  /** base64 PNGs. */
  images?: string[];
  /** A folder the model may read (local mode only). */
  explore?: string;
}

// No parameter properties: the image runs this file with Node's built-in type stripping.
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** An error whose message is a message key, translated where it is answered. */
export const keyed = (key: MsgKey) => new Error(`@${key}`);
export const translate = (lang: Lang, message: string) => (message.startsWith('@') ? msg(lang, message.slice(1) as MsgKey) ?? message : message);

const MAX_IMAGES = 4;

function readImages(body: any, lang: Lang): string[] {
  const raw: unknown[] = Array.isArray(body.images) ? body.images : typeof body.image === 'string' ? [body.image] : [];
  const out: string[] = [];
  for (const v of raw.slice(0, MAX_IMAGES)) {
    if (typeof v !== 'string' || !v) continue;
    const b64 = v.replace(/^data:image\/png;base64,/, '');
    if (Buffer.from(b64.slice(0, 16), 'base64').subarray(1, 4).toString('latin1') !== 'PNG') throw new HttpError(400, msg(lang, 'badImage'));
    out.push(b64);
  }
  return out;
}

/** Model and effort end up on a command line, so only plain names get through. */
export const model = (v: unknown) => (typeof v === 'string' && /^[\w.\-:[\]]{1,80}$/.test(v) ? v : undefined);
export const effort = (v: unknown) => (typeof v === 'string' && /^[a-z]{2,12}$/.test(v) ? v : undefined);

/** Validate a /api/generate body and build the prompts. Skills are read here, on the server that serves the UI. */
export async function prepareJob(body: any, lang: Lang, folder?: string | null): Promise<{ job: Job; mode: Mode }> {
  const provider: Provider = body?.provider === 'codex' ? 'codex' : 'claude';
  const mode: Mode = body?.mode === 'review' ? 'review' : body?.mode === 'import' ? 'import' : body?.mode === 'flows' ? 'flows' : 'draw';
  const request = String(body?.prompt ?? '').trim();
  if (!request && mode === 'draw') throw new HttpError(400, msg(lang, 'noPrompt'));
  if ((mode === 'review' || mode === 'flows') && !body.current) throw new HttpError(400, msg(lang, 'noDiagram'));
  const images = readImages(body, lang);
  // Read the user's folder only when asked to, and only where there is one (never on the hub).
  const explore = body?.workspace && folder && mode !== 'flows' ? folder : undefined;
  if (mode === 'import' && !images.length) throw new HttpError(400, msg(lang, 'noImages'));

  const wanted: string[] = Array.isArray(body.skills) ? body.skills.map(String) : [];
  const skills = (await loadSkills()).filter((s) => wanted.includes(s.id));
  return {
    mode,
    job: {
      provider,
      model: model(body.model),
      effort: effort(body.effort),
      images: images.length ? images : undefined,
      explore,
      system: mode === 'flows' ? flowsSystem(skills) : buildSystemPrompt(skills, mode) + (explore ? `\n\n${EXPLORE}` : ''),
      prompt: mode === 'flows'
        ? `CURRENT DIAGRAM:\n${JSON.stringify(body.current)}${request ? `\n\nREQUEST:\n${request}` : ''}`
        : buildUserPrompt(request, body.current ?? null, mode, images.length > 0),
    },
  };
}

/** Turn the model's reply into the answer the UI expects. */
export function finishJob(raw: string, mode: Mode, provider: Provider, ms: number) {
  const out: any = extractJson(raw);
  if (mode === 'flows') return { flows: Array.isArray(out?.flows) ? out.flows.slice(0, 6) : [], ms, provider };
  if (mode === 'review' || mode === 'import') {
    // Accept a bare diagram too, in case the reviewer skipped the wrapper.
    const spec = out && typeof out.diagram === 'object' ? out.diagram : out;
    const critique = Array.isArray(out?.critique) ? out.critique.map((c: unknown) => String(c).slice(0, 200)).slice(0, 8) : [];
    return { spec, critique, ms, provider };
  }
  return { spec: out, ms, provider };
}

/** Run flow's lines in another language. A light model is plenty for a dozen short sentences. */
export function prepareTranslateJob(body: any, lang: Lang): { job: Job; count: number } {
  const lines: string[] = Array.isArray(body?.lines) ? body.lines.slice(0, 60).map((l: unknown) => String(l ?? '').slice(0, 400)) : [];
  const target = String(body?.target ?? '').replace(/[^\p{L}\p{M}\s()_-]/gu, '').trim().slice(0, 40);
  if (!lines.length || !target) throw new HttpError(400, msg(lang, 'noTranslate'));
  const provider: Provider = body?.provider === 'codex' ? 'codex' : 'claude';
  return {
    count: lines.length,
    job: {
      provider,
      model: model(body?.model) ?? (provider === 'claude' ? 'sonnet' : undefined),
      effort: provider === 'codex' ? 'low' : undefined,
      system: TRANSLATE_SYSTEM,
      prompt: translateUserPrompt(target, lines),
    },
  };
}

export function finishTranslateJob(raw: string, count: number): { lines: string[] } {
  const out: any = extractJson(raw);
  const lines = Array.isArray(out?.lines) ? out.lines.map((l: unknown) => String(l ?? '').replace(/\s+/g, ' ').trim().slice(0, 400)) : [];
  if (lines.length !== count) throw new Error('@badTranslate');
  return { lines };
}

/** One icon, drawn by Codex in the house style (Claude when Codex is not there is the caller's call). */
export function prepareIconJob(body: any, lang: Lang): Job {
  const what = String(body?.what ?? '').trim().slice(0, 160);
  if (!what) throw new HttpError(400, msg(lang, 'noIcon'));
  return {
    provider: body?.provider === 'claude' ? 'claude' : 'codex',
    effort: 'medium',
    system: ICON_SYSTEM,
    prompt: iconUserPrompt(what),
  };
}

export function finishIconJob(raw: string): { svg: string } {
  const out: any = extractJson(raw);
  const svg = typeof out?.svg === 'string' ? out.svg : '';
  // Plain shapes only; the client sanitises again before it keeps anything.
  return { svg: svg.replace(/<script[\s\S]*?<\/script>/gi, '').slice(0, 8000) };
}
