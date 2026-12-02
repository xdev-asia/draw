import { toast } from '@xdev-asia/ui';
import { create } from 'zustand';
import { readXdraw } from './files';
import { lang, t } from './i18n';
import { libraryRemoved, setLibrary, useLibrary, type Preset } from './library';
import { emptyScene, uid } from './model';
import { persistDocNow, useStore } from './store';
import { detachFile, isSwapping, swapDoc, useWorkspace } from './workspace';

/**
 * Diagrams that follow an account (sign-in with xDev ID). On the public site the calls go to the cloud Worker on the
 * same host (cloud/); in the installed app they go to the local server, which holds the app's token (server/cloud.ts).
 *
 * A cloud diagram saves itself shortly after each change. Every save names the revision it started from: if the
 * diagram was saved somewhere else in between, this copy is kept as a new diagram instead of overwriting the other.
 * Without a network the changes wait (the document is in this browser's storage too) and go up when it is back.
 */

export interface CloudUser {
  email: string;
  name: string | null;
  picture: string | null;
}

export interface CloudDoc {
  id: string;
  name: string;
  rev: number;
  size: number;
  updatedAt: number;
}

interface Bound {
  id: string;
  rev: number;
  name: string;
}

export type CloudStatus = 'idle' | 'saving' | 'saved' | 'pending' | 'error';

interface CloudState {
  /** A cloud answers here: the site's Worker, or the installed app's link to it. False in VS Code and on a hub. */
  available: boolean;
  user: CloudUser | null;
  /** Signed in before, but xDev ID must vouch for the account again (every GRANT_DAYS). */
  reauth: boolean;
  offline: boolean;
  docs: CloudDoc[] | null;
  usage: { docs: number; bytes: number } | null;
  limits: { docs: number; docBytes: number; bytes: number } | null;
  /** The open document is this cloud diagram. */
  current: Bound | null;
  /** Changes not in the cloud yet. */
  dirty: boolean;
  status: CloudStatus;
}

export const useCloud = create<CloudState>(() => ({
  available: false, user: null, reauth: false, offline: false, docs: null, usage: null, limits: null, current: null, dirty: false, status: 'idle',
}));

class CloudError extends Error {
  status: number;
  code: string;
  data: Record<string, any>;
  constructor(status: number, code: string, data: Record<string, any>) {
    super(code);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'GET',
      headers: { ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), 'x-xdraw-lang': lang() },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new CloudError(0, 'offline', {});
  }
  const json = /application\/json/.test(res.headers.get('content-type') ?? '');
  const data = json ? await res.json().catch(() => ({})) : {};
  // A host without the cloud (a copy of the site elsewhere, a hub) answers its own 404 page.
  if (!res.ok) throw new CloudError(res.status, data.error ?? (json ? 'error' : 'no_cloud'), data);
  return data as T;
}

/* ---------- the open document's binding survives a reload, like the document itself ---------- */

const BOUND_KEY = 'xdev-draw:cloud-doc:v1';

function remember() {
  const { current, dirty } = useCloud.getState();
  try {
    if (current) localStorage.setItem(BOUND_KEY, JSON.stringify({ ...current, dirty }));
    else localStorage.removeItem(BOUND_KEY);
  } catch {
    /* a convenience */
  }
}

function recall(): (Bound & { dirty: boolean }) | null {
  try {
    const v = JSON.parse(localStorage.getItem(BOUND_KEY) ?? 'null');
    return v && typeof v.id === 'string' && Number.isInteger(v.rev) && typeof v.name === 'string' ? v : null;
  } catch {
    return null;
  }
}

/* ---------- saving ---------- */

/** Bumped when the document starts belonging to another diagram (or none): a late answer leaves it alone. */
let generation = 0;
/** Bumped on every edit, so a save knows whether edits came in while it was on its way. */
let edits = 0;
let timer: number | undefined;
let retry: number | undefined;
let saving: Promise<unknown> = Promise.resolve();
/** One notice per kind of trouble until a save works again. */
const told = new Set<string>();

const docBody = () => {
  const d = useStore.getState().doc();
  return { xdraw: 2, pageId: d.pageId, pages: d.pages };
};

function bind(current: Bound | null, dirty = false) {
  generation++;
  clearTimeout(timer);
  useCloud.setState({ current, dirty, status: current ? (dirty ? 'pending' : 'saved') : 'idle' });
  remember();
}

function upsertListed(d: Partial<CloudDoc> & { id: string }) {
  const docs = useCloud.getState().docs;
  if (!docs) return;
  const i = docs.findIndex((x) => x.id === d.id);
  const next = i >= 0 ? docs.map((x) => (x.id === d.id ? { ...x, ...d } : x)) : [{ name: '', rev: 1, size: 0, updatedAt: 0, ...d } as CloudDoc, ...docs];
  useCloud.setState({ docs: next.sort((a, b) => b.updatedAt - a.updatedAt) });
}

function signInAgain(reauth: boolean) {
  if (told.has('auth')) return;
  told.add('auth');
  toast(reauth ? t('cloud.reauth') : t('cloud.signedOut'), {
    tone: 'warn', description: t('cloud.reauthHint'), duration: 0, id: 'xdraw-cloud-auth',
    action: { label: t('cloud.signInAgain'), onClick: () => cloud.signIn() },
  });
}

function scheduleRetry() {
  clearTimeout(retry);
  retry = window.setTimeout(() => void cloud.save(), 20_000);
}

async function saveNow(): Promise<void> {
  const st = useCloud.getState();
  const cur = st.current;
  if (!cur || !st.user) return;
  const gen = generation;
  const at = edits;
  const body = docBody();
  useCloud.setState({ status: 'saving' });
  try {
    const r = await api<{ rev: number; updatedAt: number; size: number }>(`/api/cloud/docs/${cur.id}`, { method: 'PUT', body: { rev: cur.rev, doc: body } });
    if (gen !== generation) return;
    const dirty = edits !== at;
    useCloud.setState({ current: { ...cur, rev: r.rev }, dirty, status: dirty ? 'pending' : 'saved', offline: false });
    remember();
    upsertListed({ id: cur.id, rev: r.rev, updatedAt: r.updatedAt, size: r.size });
    told.clear();
    toast.dismiss('xdraw-cloud-auth');
  } catch (err) {
    if (gen !== generation) return;
    const e = err as CloudError;
    if (e.code === 'conflict' || e.code === 'not_found') {
      // Saved somewhere else in between (or deleted there): this copy becomes a diagram of its own.
      const name = e.code === 'conflict' ? t('cloud.conflictName', { name: cur.name, when: new Date().toLocaleString(lang() === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) }) : cur.name;
      try {
        const made = await api<CloudDoc>('/api/cloud/docs', { method: 'POST', body: { name, doc: body } });
        if (gen !== generation) return;
        generation++;
        const dirty = edits !== at;
        useCloud.setState({ current: { id: made.id, rev: made.rev, name: made.name }, dirty, status: dirty ? 'pending' : 'saved' });
        remember();
        upsertListed(made);
        toast(e.code === 'conflict' ? t('cloud.conflict') : t('cloud.recreated'), { tone: 'warn', description: t('cloud.keptAs', { name: made.name }), duration: 10_000 });
        void cloud.refresh();
      } catch (e2) {
        useCloud.setState({ status: 'error' });
        toast(t('cloud.saveFailed'), { tone: 'danger', description: String((e2 as Error).message) });
      }
      return;
    }
    if (e.code === 'reauth' || e.code === 'signed_out') {
      useCloud.setState({ status: 'pending', dirty: true, reauth: e.code === 'reauth', user: e.code === 'signed_out' ? null : st.user });
      remember();
      signInAgain(e.code === 'reauth');
      return;
    }
    if (e.status === 0 || e.code === 'offline') {
      useCloud.setState({ status: 'pending', dirty: true, offline: true });
      remember();
      scheduleRetry();
      return;
    }
    useCloud.setState({ status: 'error', dirty: true });
    remember();
    if (!told.has(e.code)) {
      told.add(e.code);
      const why = e.code === 'too_large' ? t('cloud.tooLarge') : e.code.startsWith('quota') ? t('cloud.quota') : e.message;
      toast(t('cloud.saveFailed'), { tone: 'danger', description: why });
    }
  }
}

/* ---------- the personal library follows the account too ---------- */

let prefsRev = 0;
let pushingLibrary: number | undefined;
let applyingLibrary = false;

function mergeLibrary(local: Preset[], remote: Preset[], removed: string[]): Preset[] {
  const gone = new Set(removed);
  const seen = new Set<string>();
  const out: Preset[] = [];
  for (const p of [...local, ...remote]) {
    if (!p || typeof p.id !== 'string' || seen.has(p.id) || gone.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out.slice(0, 60);
}

const sameIds = (a: Preset[], b: Preset[]) => a.length === b.length && a.every((p, i) => p.id === b[i].id);

async function syncLibrary(): Promise<void> {
  if (!useCloud.getState().user) return;
  for (let tries = 0; tries < 3; tries++) {
    let remote: { rev: number; prefs: { library?: Preset[]; libraryRemoved?: string[] } };
    try {
      remote = await api('/api/cloud/prefs');
    } catch {
      return;
    }
    const removed = [...new Set([...(remote.prefs.libraryRemoved ?? []), ...libraryRemoved()])].slice(-300);
    const merged = mergeLibrary(useLibrary.getState().mine, Array.isArray(remote.prefs.library) ? remote.prefs.library : [], removed);
    if (!sameIds(merged, useLibrary.getState().mine)) {
      applyingLibrary = true;
      setLibrary(merged);
      applyingLibrary = false;
    }
    prefsRev = remote.rev;
    if (sameIds(merged, remote.prefs.library ?? []) && removed.length === (remote.prefs.libraryRemoved ?? []).length) return;
    try {
      const r = await api<{ rev: number }>('/api/cloud/prefs', { method: 'PUT', body: { rev: remote.rev, prefs: { ...remote.prefs, library: merged, libraryRemoved: removed } } });
      prefsRev = r.rev;
      return;
    } catch (err) {
      // Changed on another device meanwhile: merge again. Anything else (too large, offline): try another time.
      if ((err as CloudError).code !== 'conflict') return;
    }
  }
}

useLibrary.subscribe((s, prev) => {
  if (s.mine === prev.mine || applyingLibrary || !useCloud.getState().user) return;
  clearTimeout(pushingLibrary);
  pushingLibrary = window.setTimeout(() => void syncLibrary(), 1500);
});

/* ---------- edits ---------- */

useStore.subscribe((s, prev) => {
  if (s.scene === prev.scene && s.pages === prev.pages) return;
  if (isSwapping()) return;
  edits++;
  const st = useCloud.getState();
  if (!st.current) return;
  if (!st.dirty || st.status !== 'pending') {
    useCloud.setState({ dirty: true, status: st.status === 'saving' ? 'saving' : 'pending' });
    remember();
  }
  if (!st.user || st.reauth) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => void cloud.save(), 1500);
});

// A file in the drawing folder took the document: it no longer belongs to the cloud diagram.
useWorkspace.subscribe((s, prev) => {
  if (s.file && s.file !== prev.file && useCloud.getState().current) bind(null);
});

/* ---------- the API the UI uses ---------- */

export const cloud = {
  async init() {
    // VS Code's webview cannot go through a browser sign-in yet.
    if (new URLSearchParams(location.search).get('embed')) return;
    const params = new URLSearchParams(location.search);
    const outcome = params.get('xdraw_cloud');
    if (outcome) {
      params.delete('xdraw_cloud');
      const q = params.toString();
      history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
    }
    const bound = recall();
    if (bound) useCloud.setState({ current: { id: bound.id, rev: bound.rev, name: bound.name }, dirty: bound.dirty, status: bound.dirty ? 'pending' : 'saved' });
    await cloud.check();
    const { user } = useCloud.getState();
    if (outcome === 'ok' && user) toast(t('cloud.signedIn', { email: user.email }), { tone: 'ok' });
    else if (outcome === 'denied') toast(t('cloud.linkDenied'), { tone: 'info' });
    else if (outcome === 'failed' || outcome === 'expired') toast(t('cloud.signInFailed'), { tone: 'warn', action: { label: t('cloud.signInAgain'), onClick: () => cloud.signIn() } });
    if (user) {
      void cloud.refresh();
      void syncLibrary();
      if (useCloud.getState().current && useCloud.getState().dirty) void cloud.save();
    }
    window.addEventListener('online', () => {
      if (!useCloud.getState().available) void cloud.check();
      if (useCloud.getState().dirty) void cloud.save();
    });
  },

  /** Who is signed in, if a cloud answers here at all. */
  async check() {
    try {
      // Signed out is `user: null` (with `reason: 'reauth'` when xDev ID must vouch again); a hub says `cloud: false`.
      const me = await api<{ user: CloudUser | null; reason?: string; cloud?: boolean }>('/api/me');
      if (me.cloud === false) useCloud.setState({ available: false });
      else useCloud.setState({ available: true, user: me.user, reauth: !me.user && me.reason === 'reauth', offline: false });
    } catch (err) {
      const e = err as CloudError;
      // The installed app without a network still knows the account.
      if (e.code === 'offline' && e.data.user) useCloud.setState({ available: true, user: e.data.user, offline: true });
      else useCloud.setState({ available: false });
    }
  },

  /** Off to xDev ID (through the site), back to this page afterwards. The document stays in this browser meanwhile. */
  signIn() {
    persistDocNow();
    remember();
    location.assign(`/api/auth/login?return=${encodeURIComponent(location.pathname + location.search + location.hash)}`);
  },

  async signOut() {
    const { dirty, current } = useCloud.getState();
    if (current && dirty && !window.confirm(t('cloud.signOutUnsaved'))) return;
    await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    bind(null);
    useCloud.setState({ user: null, reauth: false, docs: null, usage: null });
    told.clear();
    toast(t('cloud.signedOutDone'), { tone: 'info' });
  },

  async refresh() {
    try {
      const r = await api<{ docs: CloudDoc[]; usage: CloudState['usage']; limits: CloudState['limits'] }>('/api/cloud/docs');
      useCloud.setState({ docs: r.docs, usage: r.usage, limits: r.limits, offline: false });
    } catch (err) {
      const e = err as CloudError;
      if (e.code === 'reauth' || e.code === 'signed_out') useCloud.setState({ reauth: e.code === 'reauth', user: e.code === 'signed_out' ? null : useCloud.getState().user });
      else if (e.status === 0 || e.code === 'offline') useCloud.setState({ offline: true });
    }
  },

  /** Save the open cloud diagram now (Ctrl+S); one save at a time. */
  save(): Promise<void> {
    clearTimeout(timer);
    clearTimeout(retry);
    const run = saving.then(saveNow);
    saving = run.catch(() => {});
    return run;
  },

  /** Put the open document in the cloud as a new diagram; from then on it saves there. */
  async saveAs(name: string): Promise<CloudDoc> {
    const made = await api<CloudDoc>('/api/cloud/docs', { method: 'POST', body: { name: name.trim() || t('scene.untitled'), doc: docBody() } });
    detachFile();
    bind({ id: made.id, rev: made.rev, name: made.name });
    upsertListed(made);
    void cloud.refresh();
    return made;
  },

  async open(id: string) {
    const { current, dirty } = useCloud.getState();
    const ws = useWorkspace.getState();
    if (((current && dirty) || (ws.file && ws.dirty)) && !window.confirm(t('ws.discard'))) return;
    const d = await api<CloudDoc & { doc: unknown }>(`/api/cloud/docs/${id}`);
    const pages = readXdraw(JSON.stringify(d.doc));
    detachFile();
    swapDoc(pages);
    bind({ id: d.id, rev: d.rev, name: d.name });
  },

  /** A new, empty diagram in the cloud, opened. */
  async create(name: string) {
    const { current, dirty } = useCloud.getState();
    const ws = useWorkspace.getState();
    if (((current && dirty) || (ws.file && ws.dirty)) && !window.confirm(t('ws.discard'))) return;
    const title = name.trim() || t('scene.untitled');
    const pages = [{ id: uid('page'), name: title, scene: emptyScene(useStore.getState().scene.theme, title) }];
    const made = await api<CloudDoc>('/api/cloud/docs', { method: 'POST', body: { name: title, doc: { xdraw: 2, pageId: pages[0].id, pages } } });
    detachFile();
    swapDoc(pages);
    bind({ id: made.id, rev: made.rev, name: made.name });
    upsertListed(made);
    void cloud.refresh();
  },

  async rename(id: string, name: string) {
    const r = await api<{ name: string }>(`/api/cloud/docs/${id}`, { method: 'PATCH', body: { name } });
    upsertListed({ id, name: r.name });
    const cur = useCloud.getState().current;
    if (cur?.id === id) {
      useCloud.setState({ current: { ...cur, name: r.name } });
      remember();
    }
  },

  async remove(id: string) {
    await api(`/api/cloud/docs/${id}`, { method: 'DELETE' });
    useCloud.setState((s) => ({ docs: s.docs?.filter((d) => d.id !== id) ?? null }));
    // The open document stays on screen, no longer tied to the deleted diagram.
    if (useCloud.getState().current?.id === id) bind(null);
    void cloud.refresh();
  },

  /** Stop saving the open document to the cloud (it stays on screen). */
  detach() {
    bind(null);
  },
};
