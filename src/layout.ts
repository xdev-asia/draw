import ELK from 'elkjs/lib/elk.bundled.js';
import { fontsReady } from './fonts';
import { GROUP_PAD, autoSize } from './geometry';
import { FONT, resetMeasureCache, textWidth } from './measure';
import { isDecoration, type Pt, type SEdge, type SNode, type Scene } from './model';

const elk = new ELK();

/**
 * Size every node for its text, then let ELK place the nodes and route the edges.
 * Spacing is deliberately generous and on a 4 px rhythm: cramped, uneven gaps are what make
 * auto-generated diagrams look auto-generated.
 */
export async function layoutScene(full: Scene): Promise<Scene> {
  // Hand-drawn text, images, bare shapes and free lines stay where the user put them.
  const decor = full.nodes.filter(isDecoration);
  const scene: Scene = { ...full, nodes: full.nodes.filter((n) => !isDecoration(n)) };
  if (!scene.nodes.length) return full;
  await fontsReady(scene.title + scene.nodes.map((n) => n.label + (n.detail ?? '')).join('') + scene.edges.map((e) => e.label ?? '').join(''));
  resetMeasureCache();

  const ids = new Set(scene.nodes.map((n) => n.id));
  // Hand-sized shapes (no label) keep their size; everything else fits its text.
  const sized = scene.nodes.map((n) => (n.kind === 'group' ? { ...n, w: 0, h: 0 } : { ...n, ...autoSize(n) }));
  const children = new Map<string, SNode[]>();
  for (const n of sized) {
    const key = n.parent && ids.has(n.parent) ? n.parent : '';
    children.set(key, [...(children.get(key) ?? []), n]);
  }

  const toElk = (n: SNode): any => {
    const kids = children.get(n.id) ?? [];
    if (n.kind !== 'group') return { id: n.id, width: n.w, height: n.h };
    return {
      id: n.id,
      children: kids.map(toElk),
      // An empty group still needs a body.
      ...(kids.length ? {} : { width: 220, height: 120 }),
      layoutOptions: {
        'elk.padding': `[top=${GROUP_PAD.top},left=${GROUP_PAD.side},bottom=${GROUP_PAD.bottom},right=${GROUP_PAD.side}]`,
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': `(${Math.ceil(textWidth(n.label.toUpperCase(), FONT.group)) + 40},60)`,
      },
    };
  };

  const edges = scene.edges.filter((e) => e.from && e.to && ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
  const graph = {
    id: '__root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': scene.direction,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': '84',
      'elk.spacing.nodeNode': '36',
      'elk.layered.spacing.edgeNodeBetweenLayers': '28',
      'elk.spacing.edgeNode': '24',
      'elk.spacing.edgeEdge': '16',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '16',
      'elk.spacing.edgeLabel': '4',
      'elk.edgeLabels.inline': 'true',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.mergeEdges': 'false',
    },
    children: (children.get('') ?? []).map(toElk),
    edges: edges.map((e) => ({
      id: e.id,
      sources: [e.from!],
      targets: [e.to!],
      labels: e.label
        ? [{ id: `${e.id}__l`, text: e.label, width: Math.ceil(textWidth(e.label, FONT.edge)) + 12, height: 16, layoutOptions: { 'elk.edgeLabels.inline': 'true' } }]
        : [],
    })),
  };

  const out: any = await elk.layout(graph);

  const pos = new Map<string, { x: number; y: number; w: number; h: number }>();
  const walk = (node: any, ox: number, oy: number) => {
    for (const c of node.children ?? []) {
      const x = ox + (c.x ?? 0);
      const y = oy + (c.y ?? 0);
      pos.set(c.id, { x, y, w: c.width ?? 0, h: c.height ?? 0 });
      walk(c, x, y);
    }
  };
  walk(out, 0, 0);

  const routed = new Map<string, { points: Pt[]; labelAt?: Pt }>();
  const collect = (node: any) => {
    for (const e of node.edges ?? []) {
      const s = e.sections?.[0];
      if (!s) continue;
      // ELK reports an edge relative to its container: the lowest group that holds both ends.
      const o = pos.get(e.container) ?? { x: 0, y: 0 };
      const points: Pt[] = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((p: Pt) => ({ x: o.x + p.x, y: o.y + p.y }));
      const l = e.labels?.[0];
      routed.set(e.id, {
        points,
        labelAt: l && l.x != null ? { x: o.x + l.x + l.width / 2, y: o.y + l.y + l.height / 2 } : undefined,
      });
    }
    for (const c of node.children ?? []) collect(c);
  };
  collect(out);

  const nodes = sized.map((n) => {
    const p = pos.get(n.id);
    // Not rounded: the edge routes are in the same exact coordinates, and rounding only the boxes tilts straight lines.
    return p ? { ...n, x: p.x, y: p.y, w: p.w, h: p.h } : n;
  });
  const laidEdges: SEdge[] = scene.edges.map((e) => {
    const r = routed.get(e.id);
    return r ? { ...e, points: r.points, labelAt: r.labelAt } : { ...e, points: undefined, labelAt: undefined };
  });
  return { ...scene, nodes: [...nodes, ...decor], edges: laidEdges };
}
