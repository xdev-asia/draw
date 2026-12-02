import { cleanEdge, cleanNode } from './clean';
import { GROUP_PAD, snap } from './geometry';
import { t } from './i18n';
import { nodeMap, uid, withDescendants, type Rect, type SEdge, type SNode, type Scene } from './model';
import { cloneInto, dropRoutes } from './store';

/** The selected nodes that are not inside another selected node: the ones that move as units. */
export function topLevel(scene: Scene, ids: string[]): SNode[] {
  const sel = new Set(ids);
  const byId = nodeMap(scene);
  return scene.nodes.filter((n) => {
    if (!sel.has(n.id)) return false;
    let p = n.parent;
    while (p) {
      if (sel.has(p)) return false;
      p = byId.get(p)?.parent;
    }
    return true;
  });
}

export function boundsOf(nodes: Rect[]): Rect {
  const x0 = Math.min(...nodes.map((n) => n.x));
  const y0 = Math.min(...nodes.map((n) => n.y));
  const x1 = Math.max(...nodes.map((n) => n.x + n.w));
  const y1 = Math.max(...nodes.map((n) => n.y + n.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Move nodes (and what they contain) by per-node offsets. */
function shift(scene: Scene, moves: Map<string, { dx: number; dy: number }>): Scene {
  const by = new Map<string, { dx: number; dy: number }>();
  for (const [id, d] of moves) for (const m of withDescendants(scene, [id])) by.set(m, d);
  return {
    ...scene,
    nodes: scene.nodes.map((n) => {
      const d = by.get(n.id);
      return d ? { ...n, x: n.x + d.dx, y: n.y + d.dy } : n;
    }),
    edges: dropRoutes(scene, new Set(by.keys())),
  };
}

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

/** Align to the selection's bounds; one node inside a group aligns to that group, as in Figma. */
export function align(scene: Scene, ids: string[], mode: AlignMode): Scene {
  const units = topLevel(scene, ids);
  if (!units.length) return scene;
  let box: Rect;
  if (units.length === 1) {
    const parent = units[0].parent ? nodeMap(scene).get(units[0].parent) : undefined;
    if (!parent) return scene;
    box = { x: parent.x + GROUP_PAD.side, y: parent.y + GROUP_PAD.top, w: parent.w - GROUP_PAD.side * 2, h: parent.h - GROUP_PAD.top - GROUP_PAD.bottom };
  } else {
    box = boundsOf(units);
  }
  const moves = new Map<string, { dx: number; dy: number }>();
  for (const n of units) {
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = box.x - n.x;
    if (mode === 'right') dx = box.x + box.w - (n.x + n.w);
    if (mode === 'hcenter') dx = box.x + box.w / 2 - (n.x + n.w / 2);
    if (mode === 'top') dy = box.y - n.y;
    if (mode === 'bottom') dy = box.y + box.h - (n.y + n.h);
    if (mode === 'vcenter') dy = box.y + box.h / 2 - (n.y + n.h / 2);
    if (dx || dy) moves.set(n.id, { dx: Math.round(dx), dy: Math.round(dy) });
  }
  return moves.size ? shift(scene, moves) : scene;
}

/** Equal gaps between three or more nodes, keeping the two outermost where they are. */
export function distribute(scene: Scene, ids: string[], axis: 'h' | 'v'): Scene {
  const units = topLevel(scene, ids);
  if (units.length < 3) return scene;
  const pos = (n: SNode) => (axis === 'h' ? n.x : n.y);
  const size = (n: SNode) => (axis === 'h' ? n.w : n.h);
  const sorted = [...units].sort((a, b) => pos(a) - pos(b));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = pos(last) + size(last) - pos(first);
  const gap = (span - sorted.reduce((s, n) => s + size(n), 0)) / (sorted.length - 1);
  const moves = new Map<string, { dx: number; dy: number }>();
  let cursor = pos(first) + size(first) + gap;
  for (const n of sorted.slice(1, -1)) {
    const d = Math.round(cursor - pos(n));
    if (d) moves.set(n.id, axis === 'h' ? { dx: d, dy: 0 } : { dx: 0, dy: d });
    cursor += size(n) + gap;
  }
  return moves.size ? shift(scene, moves) : scene;
}

/** Wrap the selection in a new group (Ctrl+G). Returns the group's id. */
export function groupSelection(scene: Scene, ids: string[]): { scene: Scene; id: string | null } {
  const units = topLevel(scene, ids);
  if (!units.length) return { scene, id: null };
  const parents = new Set(units.map((n) => n.parent));
  const parent = parents.size === 1 ? units[0].parent : undefined;
  const b = boundsOf(units);
  const id = uid('group');
  const group: SNode = {
    id, kind: 'group', label: t('group.new'), parent,
    x: snap(b.x - GROUP_PAD.side), y: snap(b.y - GROUP_PAD.top),
    w: snap(b.w + GROUP_PAD.side * 2), h: snap(b.h + GROUP_PAD.top + GROUP_PAD.bottom),
  };
  const members = new Set(units.map((n) => n.id));
  return {
    id,
    scene: { ...scene, nodes: [group, ...scene.nodes.map((n) => (members.has(n.id) ? { ...n, parent: id } : n))] },
  };
}

/** Remove the selected groups and keep what they held (Ctrl+Shift+G). Returns the freed members. */
export function ungroup(scene: Scene, ids: string[]): { scene: Scene; ids: string[] } {
  const byId = nodeMap(scene);
  const groups = ids.map((id) => byId.get(id)).filter((n): n is SNode => n?.kind === 'group');
  if (!groups.length) return { scene, ids };
  const gone = new Map(groups.map((g) => [g.id, g.parent]));
  const freed: string[] = [];
  const nodes = scene.nodes
    .filter((n) => !gone.has(n.id))
    .map((n) => {
      if (!n.parent || !gone.has(n.parent)) return n;
      freed.push(n.id);
      return { ...n, parent: gone.get(n.parent) };
    });
  return { scene: { ...scene, nodes }, ids: freed };
}

export type ZMove = 'front' | 'back' | 'forward' | 'backward';

/** Reorder in the drawing order. Groups always draw under the boxes, so this orders siblings of a kind. */
export function zOrder(scene: Scene, ids: string[], move: ZMove): Scene {
  const sel = new Set(ids);
  const nodes = [...scene.nodes];
  if (move === 'front') return { ...scene, nodes: [...nodes.filter((n) => !sel.has(n.id)), ...nodes.filter((n) => sel.has(n.id))] };
  if (move === 'back') return { ...scene, nodes: [...nodes.filter((n) => sel.has(n.id)), ...nodes.filter((n) => !sel.has(n.id))] };
  if (move === 'forward') {
    for (let i = nodes.length - 2; i >= 0; i--) {
      if (sel.has(nodes[i].id) && !sel.has(nodes[i + 1].id)) [nodes[i], nodes[i + 1]] = [nodes[i + 1], nodes[i]];
    }
  } else {
    for (let i = 1; i < nodes.length; i++) {
      if (sel.has(nodes[i].id) && !sel.has(nodes[i - 1].id)) [nodes[i], nodes[i - 1]] = [nodes[i - 1], nodes[i]];
    }
  }
  return { ...scene, nodes };
}

export function setFlag(scene: Scene, ids: string[], flag: 'locked' | 'hidden', value: boolean): Scene {
  const sel = new Set(ids);
  return { ...scene, nodes: scene.nodes.map((n) => (sel.has(n.id) ? { ...n, [flag]: value || undefined } : n)) };
}

/* ---------- clipboard ---------- */

interface Clip {
  xdraw: 1;
  nodes: SNode[];
  edges: SEdge[];
}

let memory: Clip | null = null;
let pasteCount = 0;

export function copySelection(scene: Scene, ids: string[], edgeIds: string[]): boolean {
  const all = withDescendants(scene, ids);
  const picked = new Set(edgeIds);
  const clip: Clip = {
    xdraw: 1,
    nodes: scene.nodes.filter((n) => all.has(n.id)),
    edges: scene.edges.filter((e) => picked.has(e.id) || (e.from && e.to && all.has(e.from) && all.has(e.to))),
  };
  if (!clip.nodes.length && !clip.edges.length) return false;
  memory = clip;
  pasteCount = 0;
  // Also to the system clipboard, so a copy survives a reload and can go to another tab.
  navigator.clipboard?.writeText(JSON.stringify(clip)).catch(() => {});
  return true;
}

export function parseClip(text: string): Clip | null {
  try {
    const v = JSON.parse(text);
    if (v?.xdraw !== 1 || !Array.isArray(v.nodes) || !Array.isArray(v.edges)) return null;
    // The clipboard can hold anything another page put there.
    return {
      xdraw: 1,
      nodes: v.nodes.map(cleanNode).filter((n: SNode | null): n is SNode => !!n),
      edges: v.edges.map(cleanEdge).filter((e: SEdge | null): e is SEdge => !!e),
    };
  } catch {
    return null;
  }
}

/** Paste the last copy, shifted a step further each time, or centred on `at` when given. */
export function pasteClip(scene: Scene, clip: Clip | null = memory, at?: { x: number; y: number }) {
  if (!clip) return null;
  pasteCount += 1;
  let dx = 24 * pasteCount;
  let dy = 24 * pasteCount;
  if (at && clip.nodes.length) {
    const b = boundsOf(clip.nodes);
    dx = snap(at.x - (b.x + b.w / 2));
    dy = snap(at.y - (b.y + b.h / 2));
  }
  return cloneInto(scene, clip, dx, dy);
}

export const clipboardMemory = () => memory;
