import { create } from 'zustand';
import { cleanScene } from './clean';
import { autoSize, sceneBounds, snap } from './geometry';
import { lang, t } from './i18n';
import { presetLabel, type Preset } from './library';
import { emptyScene, uid, withDescendants, type Page, type SEdge, type SNode, type Scene } from './model';

export interface View {
  x: number;
  y: number;
  zoom: number;
}

export type Tool = 'select' | 'hand' | 'frame' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'note';

interface State {
  /** The scene of the current page. The other pages keep theirs in `pages`. */
  scene: Scene;
  pages: Page[];
  pageId: string;
  selNodes: string[];
  selEdges: string[];
  view: View;
  viewport: { w: number; h: number };
  past: Scene[];
  future: Scene[];
  editing: { kind: 'node' | 'edge'; id: string } | null;
  tool: Tool;

  /** Record the current scene as an undo step. Call once before a drag starts changing things. */
  snapshot(): void;
  /** Change the scene. `record` adds an undo step first. */
  apply(fn: (s: Scene) => Scene, record?: boolean): void;
  replaceScene(scene: Scene): void;
  undo(): void;
  redo(): void;
  select(nodes: string[], edges?: string[]): void;
  setView(v: View): void;
  setViewport(w: number, h: number): void;
  setEditing(e: State['editing']): void;
  setTool(tool: Tool): void;
  fit(): void;

  /** Pages with the current one's scene written back: what gets saved. */
  doc(): { pages: Page[]; pageId: string };
  switchPage(id: string): void;
  addPage(scene?: Scene, name?: string): string;
  renamePage(id: string, name: string): void;
  duplicatePage(id: string): void;
  deletePage(id: string): void;
  replaceDoc(pages: Page[], pageId?: string): void;
}

const DOC_KEY = 'xdev-draw:doc:v1';
const OLD_SCENE_KEY = 'xdev-draw:scene:v1';

export function isScene(s: any): s is Scene {
  return !!s && Array.isArray(s.nodes) && Array.isArray(s.edges) && typeof s.title === 'string';
}

function loadDoc(): { pages: Page[]; pageId: string } | null {
  try {
    const raw = localStorage.getItem(DOC_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      const pages: Page[] = Array.isArray(d?.pages)
        ? d.pages.filter((p: any) => p && typeof p.id === 'string' && isScene(p.scene)).map((p: any) => ({ id: p.id, name: String(p.name ?? ''), scene: cleanScene(p.scene) }))
        : [];
      if (pages.length) return { pages, pageId: pages.some((p: Page) => p.id === d.pageId) ? d.pageId : pages[0].id };
    }
    // Before pages existed the app saved one scene.
    const old = localStorage.getItem(OLD_SCENE_KEY);
    if (old) {
      const s = JSON.parse(old);
      if (isScene(s)) return { pages: [{ id: uid('page'), name: t('page.default', { n: 1 }), scene: cleanScene(s) }], pageId: '' };
    }
  } catch {
    /* corrupt or blocked storage: start fresh */
  }
  return null;
}

const saved = loadDoc();
export const hadSavedScene = saved !== null;
const firstPages = saved?.pages ?? [{ id: uid('page'), name: t('page.default', { n: 1 }), scene: emptyScene('paper', t('scene.untitled')) }];
const firstId = saved?.pageId || firstPages[0].id;

export const useStore = create<State>((set, get) => ({
  scene: firstPages.find((p) => p.id === firstId)!.scene,
  pages: firstPages,
  pageId: firstId,
  selNodes: [],
  selEdges: [],
  view: { x: 0, y: 0, zoom: 1 },
  viewport: { w: 1200, h: 800 },
  past: [],
  future: [],
  editing: null,
  tool: 'select',

  snapshot() {
    set((s) => ({ past: [...s.past.slice(-99), s.scene], future: [] }));
  },
  apply(fn, record = true) {
    if (record) get().snapshot();
    set((s) => ({ scene: fn(s.scene) }));
  },
  replaceScene(scene) {
    get().snapshot();
    set({ scene, selNodes: [], selEdges: [], editing: null });
  },
  undo() {
    const { past, future, scene } = get();
    if (!past.length) return;
    set({ scene: past[past.length - 1], past: past.slice(0, -1), future: [scene, ...future], selNodes: [], selEdges: [], editing: null });
  },
  redo() {
    const { past, future, scene } = get();
    if (!future.length) return;
    set({ scene: future[0], future: future.slice(1), past: [...past, scene], selNodes: [], selEdges: [], editing: null });
  },
  select(nodes, edges = []) {
    set({ selNodes: nodes, selEdges: edges });
  },
  setView(view) {
    set({ view });
  },
  setViewport(w, h) {
    set({ viewport: { w, h } });
  },
  setEditing(editing) {
    set({ editing });
  },
  setTool(tool) {
    set({ tool, editing: null });
  },
  fit() {
    const { scene, viewport } = get();
    const b = sceneBounds(scene);
    const pad = 72;
    const zoom = Math.min(1.25, Math.max(0.1, Math.min((viewport.w - pad * 2) / Math.max(b.w, 1), (viewport.h - pad * 2) / Math.max(b.h, 1))));
    set({ view: { zoom, x: (viewport.w - b.w * zoom) / 2 - b.x * zoom, y: (viewport.h - b.h * zoom) / 2 - b.y * zoom } });
  },

  doc() {
    const { pages, pageId, scene } = get();
    return { pages: pages.map((p) => (p.id === pageId ? { ...p, scene } : p)), pageId };
  },
  switchPage(id) {
    const { pages, pageId } = get();
    if (id === pageId || !pages.some((p) => p.id === id)) return;
    const synced = get().doc().pages;
    // Undo history is per visit: switching pages starts a fresh one.
    set({ pages: synced, pageId: id, scene: synced.find((p) => p.id === id)!.scene, past: [], future: [], selNodes: [], selEdges: [], editing: null });
    get().fit();
  },
  addPage(scene, name) {
    const id = uid('page');
    const synced = get().doc().pages;
    const page: Page = {
      id,
      name: name ?? t('page.default', { n: synced.length + 1 }),
      scene: scene ?? emptyScene(get().scene.theme, t('scene.untitled')),
    };
    set({ pages: [...synced, page] });
    get().switchPage(id);
    return id;
  },
  renamePage(id, name) {
    set((s) => ({ pages: s.pages.map((p) => (p.id === id ? { ...p, name } : p)) }));
  },
  duplicatePage(id) {
    const synced = get().doc().pages;
    const src = synced.find((p) => p.id === id);
    if (!src) return;
    get().addPage(structuredClone(src.scene), t('page.copyOf', { name: src.name }));
  },
  deletePage(id) {
    const synced = get().doc().pages;
    if (synced.length < 2) return;
    const i = synced.findIndex((p) => p.id === id);
    const pages = synced.filter((p) => p.id !== id);
    if (get().pageId === id) {
      const next = pages[Math.max(0, i - 1)];
      set({ pages, pageId: next.id, scene: next.scene, past: [], future: [], selNodes: [], selEdges: [] });
      get().fit();
    } else {
      set({ pages });
    }
  },
  replaceDoc(pages, pageId) {
    const id = pageId && pages.some((p) => p.id === pageId) ? pageId : pages[0].id;
    set({ pages, pageId: id, scene: pages.find((p) => p.id === id)!.scene, past: [], future: [], selNodes: [], selEdges: [], editing: null });
    get().fit();
  },
}));

let saveTimer: number | undefined;

/** Write the document to this browser's storage now, before the page goes away (signing in leaves the page). */
export function persistDocNow() {
  clearTimeout(saveTimer);
  try {
    localStorage.setItem(DOC_KEY, JSON.stringify(useStore.getState().doc()));
  } catch {
    /* storage full or blocked */
  }
}

useStore.subscribe((s, prev) => {
  if (s.scene === prev.scene && s.pages === prev.pages && s.pageId === prev.pageId) return;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(DOC_KEY, JSON.stringify(useStore.getState().doc()));
      localStorage.removeItem(OLD_SCENE_KEY);
    } catch {
      /* storage full or blocked: the document simply is not autosaved */
    }
  }, 400);
});

/* ---------- scene operations (pure) ---------- */

/** Edges touching any of these nodes fall back to live routing. */
export function dropRoutes(scene: Scene, ids: Set<string>): SEdge[] {
  return scene.edges.map((e) =>
    e.points && ((e.from && ids.has(e.from)) || (e.to && ids.has(e.to))) ? { ...e, points: undefined, labelAt: undefined } : e,
  );
}

export function patchNode(scene: Scene, id: string, patch: Partial<SNode>, refit = false): Scene {
  const nodes = scene.nodes.map((n) => {
    if (n.id !== id) return n;
    const next = { ...n, ...patch };
    if (!refit || next.kind === 'group' || next.kind === 'image') return next;
    const want = autoSize(next);
    // Notes and free text always fit their words; a new shape takes its own proportions (a circle is square).
    if (next.kind === 'note' || next.kind === 'text' || ('shape' in patch && patch.shape !== n.shape)) return { ...next, ...want };
    // Otherwise grow to fit, never shrink what the user sized by hand.
    return { ...next, w: Math.max(next.w, want.w), h: Math.max(next.h, want.h) };
  });
  return { ...scene, nodes, edges: dropRoutes(scene, new Set([id])) };
}

export function patchEdge(scene: Scene, id: string, patch: Partial<SEdge>): Scene {
  return { ...scene, edges: scene.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
}

export function removeSelection(scene: Scene, nodeIds: string[], edgeIds: string[]): Scene {
  const gone = withDescendants(scene, nodeIds);
  const edgeGone = new Set(edgeIds);
  return {
    ...scene,
    nodes: scene.nodes.filter((n) => !gone.has(n.id)),
    edges: scene.edges.filter((e) => !edgeGone.has(e.id) && !(e.from && gone.has(e.from)) && !(e.to && gone.has(e.to))),
  };
}

/** Drop a palette item (built-in or the user's own template) centred on `at`, inside `parent` if given. */
export function addPreset(scene: Scene, preset: Preset, at: { x: number; y: number }, parent?: string): { scene: Scene; id: string } {
  const kind = preset.kind;
  const id = uid(kind);
  const draft: SNode = {
    id, kind, x: 0, y: 0, w: 0, h: 0, parent,
    label: preset.id === 'group' ? t('group.new') : presetLabel(preset, lang()),
    detail: preset.detail, icon: preset.icon, image: preset.image, glyph: preset.glyph,
    shape: preset.shape, color: preset.color, iconColor: preset.iconColor, border: preset.border,
  };
  const want = autoSize(draft);
  const size = { w: Math.max(preset.w ?? 0, want.w), h: Math.max(preset.h ?? 0, want.h) };
  return insertNode(scene, { ...draft, ...size, x: snap(at.x - size.w / 2), y: snap(at.y - size.h / 2) });
}

/** Groups go first so they draw underneath; everything else goes on top. */
export function insertNode(scene: Scene, node: SNode): { scene: Scene; id: string } {
  const nodes = node.kind === 'group' ? [node, ...scene.nodes] : [...scene.nodes, node];
  return { scene: { ...scene, nodes }, id: node.id };
}

export function addEdge(scene: Scene, from: string, to: string): { scene: Scene; id: string | null } {
  if (from === to) return { scene, id: null };
  const existing = scene.edges.find((e) => e.from === from && e.to === to);
  if (existing) return { scene, id: existing.id };
  const id = uid('e');
  return { scene: { ...scene, edges: [...scene.edges, { id, from, to }] }, id };
}

/**
 * Copy nodes (with what they contain) and the edges among them, plus any selected free lines,
 * shifted by (dx, dy). New ids everywhere; edges to nodes outside the copy are left out.
 */
export function cloneInto(
  scene: Scene, src: { nodes: SNode[]; edges: SEdge[] }, dx: number, dy: number,
): { scene: Scene; ids: string[]; edgeIds: string[] } {
  const rename = new Map<string, string>();
  for (const n of src.nodes) rename.set(n.id, uid(n.kind));
  const nodes = src.nodes.map((n) => ({
    ...n, id: rename.get(n.id)!, x: n.x + dx, y: n.y + dy,
    parent: n.parent && rename.has(n.parent) ? rename.get(n.parent) : n.parent && scene.nodes.some((m) => m.id === n.parent) ? n.parent : undefined,
  }));
  const edges = src.edges
    .filter((e) => (!e.from || rename.has(e.from)) && (!e.to || rename.has(e.to)))
    .map((e) => ({
      ...e, id: uid('e'),
      from: e.from ? rename.get(e.from) : undefined, to: e.to ? rename.get(e.to) : undefined,
      p1: e.p1 && { x: e.p1.x + dx, y: e.p1.y + dy }, p2: e.p2 && { x: e.p2.x + dx, y: e.p2.y + dy },
      points: undefined, labelAt: undefined,
    }));
  const groups = nodes.filter((n) => n.kind === 'group');
  const rest = nodes.filter((n) => n.kind !== 'group');
  const topIds = src.nodes.filter((n) => !n.parent || !rename.has(n.parent)).map((n) => rename.get(n.id)!);
  return {
    scene: { ...scene, nodes: [...groups, ...scene.nodes, ...rest], edges: [...scene.edges, ...edges] },
    ids: topIds,
    edgeIds: edges.filter((e) => !e.from && !e.to).map((e) => e.id),
  };
}

export function duplicateNodes(scene: Scene, ids: string[], edgeIds: string[] = []): { scene: Scene; ids: string[]; edgeIds: string[] } {
  const all = withDescendants(scene, ids);
  const picked = new Set(edgeIds);
  return cloneInto(
    scene,
    {
      nodes: scene.nodes.filter((n) => all.has(n.id)),
      edges: scene.edges.filter((e) => picked.has(e.id) || (e.from && e.to && all.has(e.from) && all.has(e.to))),
    },
    24, 24,
  );
}
