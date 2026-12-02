import type { ThemeId } from './themes';

export const NODE_KINDS = [
  'client', 'service', 'gateway', 'database', 'cache', 'queue', 'storage',
  'function', 'worker', 'external', 'group', 'note', 'text', 'image',
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];
export type Tone = 'accent' | 'warn' | 'muted';
export type Arrow = 'end' | 'both' | 'none';
export type Direction = 'RIGHT' | 'DOWN';

export interface Pt {
  x: number;
  y: number;
}
export interface Rect extends Pt {
  w: number;
  h: number;
}

export const SHAPES = ['rounded', 'rect', 'pill', 'cylinder', 'hexagon', 'document', 'circle'] as const;
export type Shape = (typeof SHAPES)[number];

/** Named colours resolve per diagram theme (src/themes.ts); a `#rrggbb` value is used as the hue. */
export const COLORS = ['gray', 'blue', 'teal', 'green', 'yellow', 'orange', 'red', 'purple'] as const;

export interface SNode extends Rect {
  id: string;
  kind: NodeKind;
  label: string;
  detail?: string;
  /** A Lucide icon name (kebab-case), or "none" for no icon. Unset: the kind's icon. */
  icon?: string;
  /** A logo as a data URL; drawn instead of the icon. For `image` nodes, the picture itself. */
  image?: string;
  /** An icon an AI drew for this node: sanitised 24-grid SVG shapes. Wins over `icon`. */
  glyph?: string;
  parent?: string;
  tone?: Tone;
  /** Unset: the kind's shape. */
  shape?: Shape;
  /** A name from COLORS or a `#rrggbb` hue. Unset: the theme's ink, or the tone. */
  color?: string;
  /** The icon's own colour, a name from COLORS or a `#rrggbb` hue. Unset: follows `color`, or the tone. */
  iconColor?: string;
  /** Unset: dashed for external systems, solid otherwise. */
  border?: 'solid' | 'dashed';
  /** Label size in px. Unset: 13 for boxes, 16 for text. */
  fontSize?: number;
  /** Unset: start, except circles which centre their text. */
  align?: 'start' | 'middle';
  /** 0..1. Unset: 1. */
  opacity?: number;
  /** Not drawn on the canvas or in exports; still listed in Layers. */
  hidden?: boolean;
  /** Cannot be selected or moved on the canvas; still selectable in Layers. */
  locked?: boolean;
}

export function shapeOf(n: SNode): Shape {
  if (n.shape) return n.shape;
  return n.kind === 'database' ? 'cylinder' : n.kind === 'queue' ? 'pill' : 'rounded';
}

export function borderOf(n: SNode): 'solid' | 'dashed' {
  return n.border ?? (n.kind === 'external' ? 'dashed' : 'solid');
}

/**
 * A connector between two nodes, or a free line: an end without a node id uses its point (`p1` for
 * the start, `p2` for the end). Only edges between two nodes are laid out and seen by the AI.
 */
export interface SEdge {
  id: string;
  from?: string;
  to?: string;
  p1?: Pt;
  p2?: Pt;
  /** A name from COLORS or a `#rrggbb` hue. Unset: the theme's line colour. */
  color?: string;
  /** Stroke width in px. Unset: 1.25. */
  width?: number;
  label?: string;
  dashed?: boolean;
  arrow?: Arrow;
  /** Route from the auto-layout. Dropped when an endpoint moves; the editor then routes it live. */
  points?: Pt[];
  labelAt?: Pt;
}

export interface Scene {
  title: string;
  direction: Direction;
  theme: ThemeId;
  showTitle: boolean;
  nodes: SNode[];
  edges: SEdge[];
  /** Named walks through the diagram, played step by step with Run flow. */
  flows?: Flow[];
  /** A line under the title: the kind of diagram and its scope ("Container view · Checkout"). */
  subtitle?: string;
  /** Draw a key of the notation this page uses under the diagram (and in exports). */
  legend?: boolean;
  /** The flow whose steps are numbered on the diagram and listed under it, as reference architectures are. */
  numbered?: string;
}

/** One step of a flow: travel along an edge, forwards or (for a response) backwards. */
export interface FlowStep {
  edge: string;
  reverse?: boolean;
  /** A short caption for this step ("checks the cart", "200 OK"). */
  note?: string;
  /** What the presenter says at this step: shown as a subtitle and read aloud. Unset: built from the step. */
  say?: string;
  /** The same line in other languages, by language code ("en", "vi", "fr"…), for narrating in that language. */
  says?: Record<string, string>;
}

export interface Flow {
  id: string;
  name: string;
  steps: FlowStep[];
}

/** A document holds several pages; each page is one scene. */
export interface Page {
  id: string;
  name: string;
  scene: Scene;
}

export const KIND_ICON: Record<NodeKind, string> = {
  text: 'type',
  image: 'image',
  client: 'monitor',
  service: 'box',
  gateway: 'waypoints',
  database: 'database',
  cache: 'layers',
  queue: 'list',
  storage: 'hard-drive',
  function: 'zap',
  worker: 'cpu',
  external: 'cloud',
  group: 'boxes',
  note: 'file-text',
};

export function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyScene(theme: ThemeId = 'paper', title = ''): Scene {
  return { title, direction: 'RIGHT', theme, showTitle: true, nodes: [], edges: [] };
}

/** Text and bare shapes the user drew by hand: drawn, laid out by hand, never sent to the AI. */
export function isDecoration(n: SNode): boolean {
  return n.kind === 'text' || n.kind === 'image' || (n.kind !== 'group' && n.kind !== 'note' && !n.label.trim());
}

export function visibleNodes(scene: Scene): SNode[] {
  return scene.nodes.filter((n) => !n.hidden);
}

export function nodeMap(scene: Scene): Map<string, SNode> {
  return new Map(scene.nodes.map((n) => [n.id, n]));
}

/** Ids of every node nested under the given ids, the given ids included. */
export function withDescendants(scene: Scene, ids: Iterable<string>): Set<string> {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of scene.nodes) {
      if (n.parent && out.has(n.parent) && !out.has(n.id)) {
        out.add(n.id);
        grew = true;
      }
    }
  }
  return out;
}

export function depthOf(byId: Map<string, SNode>, n: SNode): number {
  let d = 0;
  let cur = n;
  while (cur.parent && byId.has(cur.parent) && d < 8) {
    cur = byId.get(cur.parent)!;
    d++;
  }
  return d;
}
