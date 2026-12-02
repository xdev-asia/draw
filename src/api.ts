import { lang, t } from './i18n';
import { useWorkspace } from './workspace';

export type Provider = 'claude' | 'codex';

export interface SkillInfo {
  id: string;
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  kind: 'diagram' | 'craft';
  default: boolean;
}

export interface ModelOption {
  id: string;
  label: string;
  efforts: string[];
  defaultEffort?: string;
}

export interface ProviderInfo {
  installed: boolean;
  version: string | null;
  loggedIn: boolean;
  account: string | null;
  defaultModel: string | null;
  defaultEffort: string | null;
  models: ModelOption[];
  source: string;
}

/**
 * Where the AI runs. `local`: this server starts the CLIs itself. `agent`: this server is a hub (the
 * deployed copy) and forwards AI work to an agent on a machine where the CLIs are signed in.
 */
export interface AiHost {
  mode: 'local' | 'agent';
  online: boolean;
  host?: string;
  since?: string;
}

export type Providers = Record<Provider, ProviderInfo> & { ai: AiHost };

/** Server messages come back in the UI language. */
const headers = (json = false): Record<string, string> => ({
  'x-xdraw-lang': lang(),
  ...(json ? { 'content-type': 'application/json' } : {}),
});

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: headers() });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

export const getProviders = (refresh = false) => get<Providers>(`/api/providers${refresh ? '?refresh=1' : ''}`);
export const getSkills = () => get<{ skills: SkillInfo[] }>('/api/skills').then((r) => r.skills);

export interface GenerateRequest {
  provider: Provider;
  /** draw: from text. review: fix the current diagram. import: review and redraw a diagram from images. */
  mode: 'draw' | 'review' | 'import' | 'flows';
  model?: string;
  effort?: string;
  prompt: string;
  skills: string[];
  current: unknown | null;
  /** base64 PNGs: the rendered diagram for review, or the pictures of a diagram to import. */
  images?: string[];
  /** Let the model read the drawing folder (local mode). */
  workspace?: boolean;
}

/** What the CLI is doing, streamed while it runs (see server/ai.ts LogEvent). */
export interface LogEvent {
  k: 'cmd' | 'think' | 'out' | 'info' | 'err';
  t: string;
}
export type OnLog = (events: LogEvent[]) => void;

/**
 * POST and read the answer as a stream of JSON lines: `log` events while the CLI works, then one
 * `result` or `error`. Validation errors still come back as plain JSON with an error status.
 */
async function post<T>(url: string, body: unknown, signal: AbortSignal, onLog?: OnLog): Promise<T> {
  let res: Response;
  try {
    // A run that reads the folder says which one this window has open (see server sameFolder).
    const root = (body as { workspace?: boolean })?.workspace ? useWorkspace.getState().root : null;
    res = await fetch(url, { method: 'POST', headers: { ...headers(true), ...(root ? { 'x-xdraw-root': encodeURIComponent(root) } : {}) }, body: JSON.stringify(body), signal });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new Error(t('err.server'));
  }
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('ndjson') || !res.body) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || t('err.status', { status: res.status }));
    return data;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.type === 'log') onLog?.(msg.events);
      else if (msg.type === 'result') return msg.data as T;
      else if (msg.type === 'error') throw new Error(msg.error || t('err.server'));
    }
  }
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  throw new Error(t('err.server'));
}

export const generate = (body: GenerateRequest, signal: AbortSignal, onLog?: OnLog) =>
  post<{ spec: unknown; critique?: string[]; ms: number }>('/api/generate', body, signal, onLog);

/** The AI proposes named walkthroughs (Run flow) of the current diagram. */
export const suggestFlows = (body: Omit<GenerateRequest, 'mode'>, signal: AbortSignal, onLog?: OnLog) =>
  post<{ flows: { name: string; steps: { from: string; to: string; note?: string }[] }[] }>('/api/generate', { ...body, mode: 'flows' }, signal, onLog);

/** The AI panel's provider choice, so flow suggestions and translations use the model the user picked there. */
export function preferredProvider(): { provider: Provider; model?: string; effort?: string } {
  try {
    const p = JSON.parse(localStorage.getItem('xdev-draw:ai:v2') ?? 'null');
    const provider: Provider = p?.mode === 'codex' || (p?.mode === 'mix' && p?.drafter === 'codex') ? 'codex' : 'claude';
    return { provider, model: p?.cfg?.[provider]?.model || undefined, effort: p?.cfg?.[provider]?.effort || undefined };
  } catch {
    return { provider: 'claude' };
  }
}

/** Run flow's spoken lines in another language (`target` is the language's name, e.g. "English"). */
export const translateLines = (body: { lines: string[]; target: string; provider?: Provider; model?: string }, signal: AbortSignal, onLog?: OnLog) =>
  post<{ lines: string[] }>('/api/translate', body, signal, onLog).then((r) => r.lines);

/** Codex draws one icon in the house style; returns raw SVG shapes, to be sanitised by the caller. */
export const drawIcon = (what: string, signal: AbortSignal, onLog?: OnLog) =>
  post<{ svg: string }>('/api/icon', { what }, signal, onLog).then((r) => r.svg);
