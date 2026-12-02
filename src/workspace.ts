import { toast } from '@xdev-asia/ui';
import { create } from 'zustand';
import { STATIC } from './env';
import { buildPng, buildSvg, fileStem } from './export';
import { readDropped, readXdraw } from './files';
import { lang, t } from './i18n';
import { useStore } from './store';
import { emptyScene, uid } from './model';

/**
 * The drawing folder on the client: which folder is open, which file the document belongs to, and
 * whether it has unsaved changes. The folder itself lives on the local server (server/workspace.ts).
 */
export interface Entry {
  name: string;
  path: string;
  dir: boolean;
  diagram: boolean;
}

interface WsState {
  /** False on the shared server: folders exist only when the app runs on your machine or in VS Code. */
  available: boolean;
  root: string | null;
  name: string | null;
  /** Opened by VS Code or XDRAW_WORKSPACE: the folder cannot be switched from the UI. */
  locked: boolean;
  /** The workspace-relative .xdraw.json this document saves to. */
  file: string | null;
  /** `file` is only a suggested name (a draw.io copy): the first save picks a free name instead of overwriting. */
  fresh: boolean;
  dirty: boolean;
  /** Bumped to make the file lists reload. */
  version: number;
  /** Save on every change (VS Code embed). */
  autosave: boolean;
}

export const useWorkspace = create<WsState>(() => ({
  available: false, root: null, name: null, locked: false, file: null, fresh: false, dirty: false, version: 0, autosave: false,
}));

/** The save dialog (src/ui/SaveDialog.tsx): "save" puts the open diagram somewhere, "new" starts an empty one there. */
export const useSaveDialog = create<{ mode: 'save' | 'new' | null; open: (mode: 'save' | 'new') => void; close: () => void }>((set) => ({
  mode: null,
  open: (mode) => set({ mode }),
  close: () => set({ mode: null }),
}));

/** The folder this window thinks is open goes with every call: the server refuses if another window switched it. */
const H = () => {
  const root = useWorkspace.getState().root;
  return { 'content-type': 'application/json', 'x-xdraw-lang': lang(), ...(root ? { 'x-xdraw-root': encodeURIComponent(root) } : {}) };
};

/** True while the app itself swaps the document (opening a file): that is not an edit. */
let swapping = false;
/** Bumped when the document starts belonging to another file (or none), so a late save leaves it alone. */
let generation = 0;
/** Bumped on every edit, so a save knows whether edits came in while it was writing. */
let edits = 0;
let autosaveTimer: number | undefined;

/** True while the app itself is swapping the document in: listeners must not count it as an edit. */
export const isSwapping = () => swapping;

/** The document stops belonging to a file in the folder (it now belongs to a cloud diagram, src/cloud.ts). */
export function detachFile() {
  generation++;
  clearTimeout(autosaveTimer);
  useWorkspace.setState({ file: null, fresh: false, dirty: false });
}

export function swapDoc(pages: Parameters<ReturnType<typeof useStore.getState>['replaceDoc']>[0]) {
  generation++;
  clearTimeout(autosaveTimer);
  swapping = true;
  try {
    useStore.getState().replaceDoc(pages);
  } finally {
    swapping = false;
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: H() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || t('err.status', { status: res.status }));
  return data as T;
}

const RECENT = 'xdev-draw:recent-folders';
export function recentFolders(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? '[]').filter((x: unknown) => typeof x === 'string');
  } catch {
    return [];
  }
}
function remember(path: string) {
  try {
    localStorage.setItem(RECENT, JSON.stringify([path, ...recentFolders().filter((p) => p !== path)].slice(0, 6)));
  } catch {
    /* a convenience */
  }
}

export const ws = {
  async init() {
    // The public web build cannot read a disk; the Files tab says to install the app instead.
    if (STATIC) return;
    try {
      const info = await call<{ available: boolean; root: string | null; name: string | null; locked: boolean }>('/api/ws');
      useWorkspace.setState({ available: info.available, root: info.root, name: info.name, locked: info.locked });
      // Reopen the last folder after a reload, unless the server already has one.
      const last = recentFolders()[0];
      if (!info.root && last) await ws.open(last, true).catch(() => {});
    } catch {
      useWorkspace.setState({ available: false });
    }
  },
  async open(path: string, quiet = false) {
    const r = await call<{ root: string; name: string }>('/api/ws/open', { method: 'POST', body: JSON.stringify({ path }) });
    remember(r.root);
    generation++;
    useWorkspace.setState((s) => ({ root: r.root, name: r.name, file: null, fresh: false, dirty: false, version: s.version + 1 }));
    if (!quiet) toast(t('ws.opened', { name: r.name }), { tone: 'ok' });
  },
  async close() {
    await call('/api/ws/close', { method: 'POST', body: '{}' });
    generation++;
    useWorkspace.setState({ root: null, name: null, file: null, fresh: false, dirty: false });
  },
  browse: (path?: string) => call<Folder>(`/api/ws/browse${path ? `?path=${encodeURIComponent(path)}` : ''}`),
  /** A new empty folder inside `parent` (an absolute path from browse). */
  mkdir: (parent: string, name: string) => call<{ path: string }>('/api/ws/mkdir', { method: 'POST', body: JSON.stringify({ parent, name }) }),
  list: (dir = '') => call<{ entries: Entry[] }>(`/api/ws/list?dir=${encodeURIComponent(dir)}`).then((r) => r.entries),
  diagrams: () => call<{ files: string[] }>('/api/ws/diagrams').then((r) => r.files),
  read: (path: string) => call<{ text?: string; base64?: string }>(`/api/ws/file?path=${encodeURIComponent(path)}`),
  /** replace: over the file. new: only if it does not exist. unique: a free name next to it if it does. */
  write: (path: string, body: { text?: string; base64?: string }, mode: 'replace' | 'new' | 'unique' = 'replace') =>
    call<{ path: string }>('/api/ws/file', { method: 'PUT', body: JSON.stringify({ path, mode, ...body }) }),

  /** Open a diagram from the folder. draw.io files open as a copy that saves next to them as .xdraw.json. */
  async openFile(path: string) {
    const w = useWorkspace.getState();
    if (w.dirty && !window.confirm(t('ws.discard'))) return;
    const data = await ws.read(path);
    let pages;
    if (/\.xdraw\.json$/i.test(path)) {
      pages = readXdraw(data.text ?? '');
    } else {
      const bytes = data.base64 ? Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0)) : new TextEncoder().encode(data.text ?? '');
      const type = /\.png$/i.test(path) ? 'image/png' : /\.svg$/i.test(path) ? 'image/svg+xml' : 'application/xml';
      const d = await readDropped(new File([bytes], path.split('/').pop()!, { type }));
      if (d.type !== 'pages') throw new Error(t('err.notDrawio'));
      pages = d.pages;
    }
    swapDoc(pages);
    if (/\.xdraw\.json$/i.test(path)) {
      useWorkspace.setState({ file: path, fresh: false, dirty: false });
    } else {
      // A draw.io file stays as it is; its copy saves next to it, under a free name if that one is taken.
      const file = path.replace(/\.(drawio\.png|drawio\.svg|drawio|dio|xml)$/i, '') + '.xdraw.json';
      useWorkspace.setState({ file, fresh: true, dirty: true });
    }
  },

  /** Save to the bound file; without one, into diagrams/ under the document's name (never over another file). */
  save(): Promise<string | null> {
    // One save at a time, each with the document as it is when its turn comes.
    const run = saving.then(saveNow);
    saving = run.catch(() => {});
    return run;
  },

  /**
   * Save the document as `name` in a folder picked anywhere on the machine (the save dialog). The server writes only
   * inside the drawing folder, so a folder outside it becomes the drawing folder. Asks before replacing a file.
   * Null when the user kept the existing file.
   */
  saveAs(folder: Folder, name: string): Promise<{ path: string; switched: boolean } | null> {
    const run = saving.then(() => saveAsNow(folder, name));
    saving = run.catch(() => {});
    return run;
  },

  /** A new, empty diagram called `name` in a folder picked anywhere on the machine; it becomes the open document. */
  async createIn(folder: Folder, name: string): Promise<{ path: string; switched: boolean } | null> {
    if (useWorkspace.getState().dirty && !window.confirm(t('ws.discard'))) return null;
    const stem = fileName(name);
    const title = stem;
    const pages = [{ id: uid('page'), name: title, scene: emptyScene(useStore.getState().scene.theme, title) }];
    const file = `${stem}.xdraw.json`;
    if (folder.files.some((f) => f.toLowerCase() === file.toLowerCase())) throw new Error(t('ws.exists', { path: file }));
    const { rel, switched } = await enter(folder);
    const path = `${rel ? `${rel}/` : ''}${file}`;
    // Created first, and only if the name is free: the open document is untouched when that fails.
    try {
      await ws.write(path, { text: JSON.stringify({ xdraw: 2, pageId: pages[0].id, pages }, null, 1) }, 'new');
    } catch (err) {
      throw new Error(/exists/.test(String((err as Error)?.message)) ? t('ws.exists', { path }) : String((err as Error)?.message ?? err));
    }
    swapDoc(pages);
    useWorkspace.setState((s) => ({ file: path, fresh: false, dirty: false, version: s.version + 1 }));
    return { path, switched };
  },

  /** Write the current page as SVG or PNG next to the diagram file, for Markdown docs to embed. */
  async exportHere(kind: 'svg' | 'png') {
    const w = useWorkspace.getState();
    const scene = useStore.getState().scene;
    const base = (w.file ?? `diagrams/${fileStem(scene)}.xdraw.json`).replace(/\.xdraw\.json$/i, '');
    const page = useStore.getState().pages.length > 1 ? `-${fileStem({ ...scene, title: useStore.getState().pages.find((p) => p.id === useStore.getState().pageId)?.name ?? '' })}` : '';
    // Next to a saved diagram the export replaces its own earlier copy; otherwise it never overwrites a file.
    const mode = w.file && !w.fresh ? 'replace' : 'unique';
    let written: string;
    if (kind === 'svg') {
      const { svg } = await buildSvg(scene, { transparent: false });
      written = (await ws.write(`${base}${page}.svg`, { text: svg }, mode)).path;
    } else {
      const { blob } = await buildPng(scene, { scale: 2 }, { transparent: false });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      written = (await ws.write(`${base}${page}.png`, { base64: btoa(bin) }, mode)).path;
    }
    useWorkspace.setState((s) => ({ version: s.version + 1 }));
    return written;
  },
};

let saving: Promise<unknown> = Promise.resolve();

/** A folder as the save dialog sees it (server/workspace.ts browse). `rel` is null outside the drawing folder. */
export interface Folder {
  path: string;
  parent: string | null;
  dirs: string[];
  files: string[];
  roots: string[];
  rel: string | null;
}

/** A file name without the extension, safe on every system. */
export function fileName(name: string): string {
  return (
    name.trim().replace(/\.xdraw\.json$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/^[.\s-]+|[.\s]+$/g, '').slice(0, 120) || 'diagram'
  );
}

/** Make `folder` reachable for writing: inside the drawing folder as it is, otherwise it becomes the drawing folder. */
async function enter(folder: Folder): Promise<{ rel: string; switched: boolean }> {
  if (folder.rel !== null && useWorkspace.getState().root) return { rel: folder.rel, switched: false };
  if (useWorkspace.getState().locked) throw new Error(t('save.locked'));
  await ws.open(folder.path, true);
  return { rel: '', switched: true };
}

async function saveAsNow(folder: Folder, name: string): Promise<{ path: string; switched: boolean } | null> {
  const stem = fileName(name);
  const file = `${stem}.xdraw.json`;
  // Asked before anything changes, the drawing folder included.
  const exists = folder.files.some((f) => f.toLowerCase() === file.toLowerCase());
  if (exists && !window.confirm(t('save.overwrite', { name: file }))) return null;
  const at = edits;
  const doc = useStore.getState().doc();
  const { rel, switched } = await enter(folder);
  const path = `${rel ? `${rel}/` : ''}${file}`;
  let r: { path: string };
  try {
    r = await ws.write(path, { text: JSON.stringify({ xdraw: 2, pageId: doc.pageId, pages: doc.pages }, null, 1) }, exists ? 'replace' : 'new');
  } catch (err) {
    // The folder switch cleared the unsaved mark; the drawing still is not saved anywhere.
    if (switched) useWorkspace.setState({ dirty: true });
    throw err;
  }
  // From now on the document belongs to this file: Ctrl+S saves here.
  generation++;
  useWorkspace.setState((s) => ({ file: r.path, fresh: false, dirty: edits !== at, version: s.version + 1 }));
  return { path: r.path, switched };
}

async function saveNow(): Promise<string | null> {
  const w = useWorkspace.getState();
  if (!w.root) return null;
  const gen = generation;
  const at = edits;
  const doc = useStore.getState().doc();
  const current = doc.pages.find((p) => p.id === doc.pageId)!.scene;
  const target = w.file ?? `diagrams/${fileStem(current)}.xdraw.json`;
  const first = !w.file || w.fresh;
  const r = await ws.write(target, { text: JSON.stringify({ xdraw: 2, pageId: doc.pageId, pages: doc.pages }, null, 1) }, first ? 'unique' : 'replace');
  // Another file was opened while this one was being written: its state is not ours to change.
  if (gen !== generation) return r.path;
  useWorkspace.setState((s) => ({ file: r.path, fresh: false, dirty: edits !== at, version: first ? s.version + 1 : s.version }));
  return r.path;
}

// Any change to the document after it was opened or saved makes it dirty; in VS Code it saves itself.
useStore.subscribe((s, prev) => {
  if (s.scene === prev.scene && s.pages === prev.pages) return;
  if (swapping) return;
  edits++;
  const w = useWorkspace.getState();
  if (!w.root || !w.file) return;
  if (!w.dirty) useWorkspace.setState({ dirty: true });
  if (w.autosave) {
    clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => ws.save().catch((err) => toast(t('ws.saveFailed'), { tone: 'danger', description: String(err?.message ?? err) })), 800);
  }
});
