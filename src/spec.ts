import { autoSize } from './geometry';
import { resolveIcon } from './icons';
import { layoutScene } from './layout';
import { t } from './i18n';
import { NODE_KINDS, isDecoration, type Arrow, type Flow, type Direction, type NodeKind, type SEdge, type SNode, type Scene, type Tone } from './model';

/** The diagram as the AI sees it: content and structure, no geometry. */
export interface Spec {
  title: string;
  /** The kind of diagram and its scope ("Container view · Checkout"). */
  subtitle?: string;
  direction: Direction;
  /** `style: "dashed"` on a group: a trust boundary, or a part that is planned and not built yet. */
  nodes: { id: string; kind: NodeKind; label: string; detail?: string; icon?: string; parent?: string; tone?: Tone; style?: 'dashed' }[];
  edges: { from: string; to: string; label?: string; style?: 'solid' | 'dashed'; arrow?: Arrow }[];
}

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Accept whatever the model returned and keep only what the editor can draw. */
export function normalizeSpec(raw: any): Spec {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.nodes)) {
    throw new Error(t('err.aiFormat'));
  }
  const seen = new Set<string>();
  const nodes: Spec['nodes'] = [];
  for (const r of raw.nodes) {
    const id = str(r?.id, 64).replace(/\s+/g, '-');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const kind: NodeKind = NODE_KINDS.includes(r.kind) && r.kind !== 'text' && r.kind !== 'image' ? r.kind : 'service';
    const label = str(r.label, kind === 'note' ? 200 : 60) || id;
    const tone: Tone | undefined = ['accent', 'warn', 'muted'].includes(r.tone) ? r.tone : undefined;
    nodes.push({
      id, kind, label,
      detail: kind === 'group' || kind === 'note' ? undefined : str(r.detail, 80) || undefined,
      icon: typeof r.icon === 'string' && resolveIcon(r.icon) ? r.icon : undefined,
      parent: str(r.parent, 64) || undefined,
      tone,
      style: kind === 'group' && r.style === 'dashed' ? 'dashed' : undefined,
    });
  }
  if (!nodes.length) throw new Error(t('err.aiEmpty'));

  // A parent must be an existing group, and the chain must not loop.
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    const p = n.parent ? byId.get(n.parent) : undefined;
    if (!p || p.kind !== 'group' || p.id === n.id) n.parent = undefined;
  }
  for (const n of nodes) {
    const trail = new Set([n.id]);
    let cur = n;
    while (cur.parent) {
      if (trail.has(cur.parent)) {
        cur.parent = undefined;
        break;
      }
      trail.add(cur.parent);
      cur = byId.get(cur.parent)!;
    }
  }

  const pairs = new Set<string>();
  const edges: Spec['edges'] = [];
  for (const r of Array.isArray(raw.edges) ? raw.edges : []) {
    const from = str(r?.from, 64);
    const to = str(r?.to, 64);
    const key = `${from}\u0000${to}`;
    if (!byId.has(from) || !byId.has(to) || from === to || pairs.has(key)) continue;
    pairs.add(key);
    edges.push({
      from, to,
      label: str(r.label, 48) || undefined,
      style: r.style === 'dashed' ? 'dashed' : undefined,
      arrow: r.arrow === 'both' || r.arrow === 'none' ? r.arrow : undefined,
    });
  }

  return {
    title: str(raw.title, 90) || t('scene.defaultTitle'),
    subtitle: str(raw.subtitle, 90) || undefined,
    direction: raw.direction === 'DOWN' ? 'DOWN' : 'RIGHT',
    nodes,
    edges,
  };
}

/** What the AI sees: the diagram's meaning, without hand-drawn text, images, bare shapes or free lines. */
export function sceneToSpec(scene: Scene): Spec {
  const keep = new Set(scene.nodes.filter((n) => !isDecoration(n)).map((n) => n.id));
  return {
    title: scene.title,
    ...(scene.subtitle ? { subtitle: scene.subtitle } : {}),
    direction: scene.direction,
    nodes: scene.nodes.filter((n) => keep.has(n.id)).map((n) => ({
      id: n.id, kind: n.kind, label: n.label,
      ...(n.detail ? { detail: n.detail } : {}),
      ...(n.icon ? { icon: n.icon } : {}),
      ...(n.parent && keep.has(n.parent) ? { parent: n.parent } : {}),
      ...(n.tone ? { tone: n.tone } : {}),
      ...(n.kind === 'group' && n.border === 'dashed' ? { style: 'dashed' as const } : {}),
    })),
    edges: scene.edges.filter((e) => e.from && e.to && keep.has(e.from) && keep.has(e.to)).map((e) => ({
      from: e.from!, to: e.to!,
      ...(e.label ? { label: e.label } : {}),
      ...(e.dashed ? { style: 'dashed' as const } : {}),
      ...(e.arrow && e.arrow !== 'end' ? { arrow: e.arrow } : {}),
    })),
  };
}

/**
 * Turn a spec into a drawable scene. When the spec is an edit of `prev` that keeps the same set of
 * nodes and nesting, the user's hand-tuned positions are kept; otherwise the diagram is laid out again.
 */
export async function specToScene(spec: Spec, base: Pick<Scene, 'theme' | 'showTitle'>, prev?: Scene): Promise<Scene> {
  const old = new Map((prev?.nodes ?? []).map((n) => [n.id, n]));
  const oldEdges = new Map((prev?.edges ?? []).map((e) => [`${e.from}\u0000${e.to}`, e]));
  // What the AI never saw stays as the user drew it: text, images, bare shapes, free lines.
  const decor = (prev?.nodes ?? []).filter(isDecoration);
  const decorIds = new Set(decor.map((n) => n.id));
  const decorEdges = (prev?.edges ?? []).filter((e) => !e.from || !e.to || decorIds.has(e.from) || decorIds.has(e.to));
  const prevMeaning = (prev?.nodes ?? []).filter((n) => !isDecoration(n));
  const sameShape =
    !!prev && spec.direction === prev.direction && spec.nodes.length === prevMeaning.length &&
    spec.nodes.every((n) => old.has(n.id) && old.get(n.id)!.parent === n.parent && old.get(n.id)!.kind === n.kind);

  const nodes: SNode[] = spec.nodes.map(({ style, ...n }) => {
    const o = old.get(n.id);
    // The AI never sees or sets the look, so a node it keeps keeps the user's shape, colour, border and logo.
    // The one exception: a dashed group (a trust boundary, a planned part) is meaning, so the AI may set it.
    const border = n.kind === 'group' ? (style === 'dashed' ? 'dashed' : o?.border === 'dashed' ? undefined : o?.border) : o?.border;
    const look = o ? { shape: o.shape, color: o.color, iconColor: o.iconColor, image: o.image, glyph: o.glyph, icon: n.icon ?? o.icon, fontSize: o.fontSize, align: o.align, opacity: o.opacity, locked: o.locked, hidden: o.hidden } : {};
    return { ...n, ...look, ...(border ? { border } : {}), x: o?.x ?? 0, y: o?.y ?? 0, w: o?.w ?? 0, h: o?.h ?? 0 };
  });
  const edges: SEdge[] = spec.edges.map((e, i) => {
    const o = oldEdges.get(`${e.from}\u0000${e.to}`);
    return {
      id: o?.id ?? `e${i}-${e.from}-${e.to}`,
      from: e.from, to: e.to, label: e.label,
      dashed: e.style === 'dashed' || undefined,
      arrow: e.arrow,
      // Keep the old route only when its label did not change size.
      points: sameShape && o && o.label === e.label ? o.points : undefined,
      labelAt: sameShape && o && o.label === e.label ? o.labelAt : undefined,
    };
  });
  const scene: Scene = {
    title: spec.title, direction: spec.direction, theme: base.theme, showTitle: base.showTitle, nodes, edges,
    // The page's own settings survive an AI edit; the subtitle is the AI's to set, else it stays.
    ...(spec.subtitle || prev?.subtitle ? { subtitle: spec.subtitle ?? prev?.subtitle } : {}),
    ...(prev?.legend ? { legend: true } : {}),
  };

  const keepDecor = (s0: Scene): Scene => {
    // Flows survive an edit as far as their connections do (an edge between the same two nodes keeps its id).
    const s = prev?.flows?.length ? withFlows(s0, prev.flows, decorEdges.map((e) => e.id), prev.numbered) : s0;
    if (!decor.length && !decorEdges.length) return s;
    const ids = new Set([...s.nodes.map((n) => n.id), ...decorIds]);
    return {
      ...s,
      nodes: [...s.nodes, ...decor.map((n) => (n.parent && !ids.has(n.parent) ? { ...n, parent: undefined } : n))],
      edges: [...s.edges, ...decorEdges.filter((e) => (!e.from || ids.has(e.from)) && (!e.to || ids.has(e.to)))],
    };
  };

  if (!sameShape) return keepDecor(await layoutScene(scene));
  // Same structure: only let boxes grow when their text got longer.
  return keepDecor({
    ...scene,
    nodes: scene.nodes.map((n) => {
      if (n.kind === 'group') return n;
      const want = autoSize(n);
      return { ...n, w: Math.max(n.w, want.w), h: Math.max(n.h, want.h) };
    }),
  });
}

function withFlows(scene: Scene, flows: Flow[], extraEdgeIds: string[], numbered?: string): Scene {
  const ids = new Set([...scene.edges.map((e) => e.id), ...extraEdgeIds]);
  const kept = flows.map((f) => ({ ...f, steps: f.steps.filter((s) => ids.has(s.edge)) })).filter((f) => f.steps.length);
  if (!kept.length) return scene;
  // The numbered flow stays numbered while it survives the edit.
  return { ...scene, flows: kept, ...(numbered && kept.some((f) => f.id === numbered) ? { numbered } : {}) };
}
