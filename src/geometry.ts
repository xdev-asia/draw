import { hasGlyph } from './icons';
import { FONT, TEXT_DEFAULT, blockWidth, resized, textWidth, wrapText, type FontSpec } from './measure';
import { shapeOf, type Direction, type Pt, type Rect, type SEdge, type SNode, type Scene, type Shape } from './model';
import { t, type Key } from './i18n';

export const PAD_X = 12;
export const ICON = 16;
export const ICON_GAP = 8;
export const DB_CAP = 6;
export const GROUP_PAD = { top: 38, side: 20, bottom: 20 };

const snapUp = (v: number, g = 4) => Math.ceil(v / g) * g;
export const snap = (v: number, g = 4) => Math.round(v / g) * g;

export const isCard = (n: SNode) => n.kind !== 'group' && n.kind !== 'note';

/** Glyph size when it sits above the text (circle nodes). */
export const ICON_STACK = 22;
const DOC_WAVE = 6;

/** Room the outline takes from each side, so text never touches a curve or a slanted edge. */
function insets(shape: Shape) {
  const i = { l: PAD_X, r: PAD_X, t: 11, b: 11 };
  if (shape === 'pill') { i.l += 4; i.r += 4; }
  if (shape === 'hexagon') { i.l += 14; i.r += 14; }
  if (shape === 'cylinder') i.t += 10;
  if (shape === 'document') i.b += DOC_WAVE + 2;
  return i;
}

/** The label face of a node: its own size if set, the default for its kind otherwise. */
export function labelFont(n: SNode): FontSpec {
  if (n.kind === 'text') return resized(FONT.label, n.fontSize ?? TEXT_DEFAULT, 500);
  if (n.kind === 'note') return n.fontSize ? resized(FONT.note, n.fontSize) : FONT.note;
  return n.fontSize ? resized(FONT.label, n.fontSize) : FONT.label;
}

const textHeight = (label: string[], detail: string[], f: FontSpec) =>
  label.length * f.line + (detail.length ? 3 + detail.length * FONT.detail.line : 0);

export interface TextLayout {
  label: string[];
  detail: string[];
  /** Top of the text block, relative to the node's y. */
  top: number;
  height: number;
  /** "middle": lines are centred on `textX`. */
  align: 'start' | 'middle';
  /** x of the text, relative to the node's x. */
  textX: number;
  /** Where the icon or logo goes, relative to the node. */
  glyph: { x: number; y: number; size: number } | null;
  font: FontSpec;
}

/** How the node's text and glyph sit inside its current box. */
export function textLayout(n: SNode): TextLayout {
  const f = labelFont(n);
  if (n.kind === 'note' || n.kind === 'text') {
    const pad = n.kind === 'note' ? 10 : 0;
    const label = wrapText(n.label, f, Math.max(24, n.w - pad - 2) + 0.5);
    const height = label.length * f.line;
    const middle = n.align === 'middle';
    return {
      label, detail: [], top: Math.max(0, (n.h - height) / 2), height, font: f,
      align: middle ? 'middle' : 'start', textX: middle ? n.w / 2 : pad, glyph: null,
    };
  }
  const shape = shapeOf(n);
  const glyph = hasGlyph(n);

  if (shape === 'circle') {
    // Text sits in the square inscribed in the circle, the glyph above it.
    const room = Math.max(40, n.w * 0.7) + 0.5;
    const label = wrapText(n.label, f, room);
    const detail = n.detail ? wrapText(n.detail, FONT.detail, room) : [];
    const height = textHeight(label, detail, f);
    const gh = glyph ? ICON_STACK + 6 : 0;
    const top = (n.h - height - gh) / 2;
    return {
      label, detail, height, align: 'middle', textX: n.w / 2, top: top + gh, font: f,
      glyph: glyph ? { x: n.w / 2 - ICON_STACK / 2, y: top, size: ICON_STACK } : null,
    };
  }

  const i = insets(shape);
  const gw = glyph ? ICON + ICON_GAP : 0;
  const room = Math.max(40, n.w - i.l - i.r - gw) + 0.5;
  const label = wrapText(n.label, f, room);
  const detail = n.detail ? wrapText(n.detail, FONT.detail, room) : [];
  const height = textHeight(label, detail, f);
  const top = i.t + (n.h - i.t - i.b - height) / 2;
  if (n.align === 'middle') {
    // Centred text: the glyph goes above the text, like a circle.
    const gh = glyph ? ICON + 6 : 0;
    const t2 = i.t + (n.h - i.t - i.b - height - gh) / 2;
    return {
      label: wrapText(n.label, f, Math.max(40, n.w - i.l - i.r) + 0.5), detail: n.detail ? wrapText(n.detail, FONT.detail, Math.max(40, n.w - i.l - i.r) + 0.5) : [],
      height, top: t2 + gh, align: 'middle', textX: n.w / 2, font: f,
      glyph: glyph ? { x: n.w / 2 - ICON / 2, y: t2, size: ICON } : null,
    };
  }
  return {
    label, detail, height, top, align: 'start', textX: i.l + gw, font: f,
    glyph: glyph ? { x: i.l, y: top + Math.max(0.5, (f.line - ICON) / 2), size: ICON } : null,
  };
}

/** The box a node wants for its text. Groups keep whatever size they have. */
export function autoSize(n: SNode): { w: number; h: number } {
  if (n.kind === 'group') return { w: n.w || 260, h: n.h || 160 };
  const f = labelFont(n);
  if (n.kind === 'note') {
    const lines = wrapText(n.label, f, 220);
    return { w: snapUp(blockWidth(lines, f) + 14), h: snapUp(lines.length * f.line + 6) };
  }
  if (n.kind === 'text') {
    const lines = wrapText(n.label || ' ', f, Math.max(n.w, 360));
    return { w: Math.max(24, Math.ceil(blockWidth(lines, f) + 4)), h: Math.ceil(lines.length * f.line + 4) };
  }
  const shape = shapeOf(n);
  const glyph = hasGlyph(n);

  if (shape === 'circle') {
    const label = wrapText(n.label, f, 140);
    const detail = n.detail ? wrapText(n.detail, FONT.detail, 150) : [];
    const w = Math.max(blockWidth(label, f), blockWidth(detail, FONT.detail));
    const h = textHeight(label, detail, f) + (glyph ? ICON_STACK + 6 : 0);
    const d = snapUp(Math.max(96, Math.hypot(w, h) + 20));
    return { w: d, h: d };
  }

  const i = insets(shape);
  const label = wrapText(n.label, f, 176);
  const detail = n.detail ? wrapText(n.detail, FONT.detail, 196) : [];
  const tw = Math.max(blockWidth(label, f), blockWidth(detail, FONT.detail));
  const stacked = n.align === 'middle';
  const w = Math.max(glyph ? 124 : 96, i.l + i.r + (glyph && !stacked ? ICON + ICON_GAP : 0) + tw);
  const h = i.t + i.b + textHeight(label, detail, f) + (glyph && stacked ? ICON + 6 : 0);
  return { w: snapUp(w), h: snapUp(Math.max(44, h)) };
}

/* ---------- outlines ---------- */

/** The outline of a node as an SVG path, offset by (dx, dy). Shared by the renderer and the shadow. */
export function outlinePath(n: SNode, dx = 0, dy = 0): string {
  const x = n.x + dx;
  const y = n.y + dy;
  const { w, h } = n;
  switch (shapeOf(n)) {
    case 'cylinder': {
      const r = DB_CAP;
      return `M${fmt(x)},${fmt(y + r)}A${fmt(w / 2)},${r} 0 0 1 ${fmt(x + w)},${fmt(y + r)}V${fmt(y + h - r)}A${fmt(w / 2)},${r} 0 0 1 ${fmt(x)},${fmt(y + h - r)}Z`;
    }
    case 'hexagon': {
      const k = Math.min(16, w / 4, h / 2);
      return `M${fmt(x + k)},${fmt(y)}H${fmt(x + w - k)}L${fmt(x + w)},${fmt(y + h / 2)}L${fmt(x + w - k)},${fmt(y + h)}H${fmt(x + k)}L${fmt(x)},${fmt(y + h / 2)}Z`;
    }
    case 'document': {
      const b = y + h - DOC_WAVE;
      return `M${fmt(x)},${fmt(y + 4)}Q${fmt(x)},${fmt(y)} ${fmt(x + 4)},${fmt(y)}H${fmt(x + w - 4)}Q${fmt(x + w)},${fmt(y)} ${fmt(x + w)},${fmt(y + 4)}` +
        `V${fmt(b)}Q${fmt(x + w * 0.75)},${fmt(b - DOC_WAVE)} ${fmt(x + w / 2)},${fmt(b)}T${fmt(x)},${fmt(b)}Z`;
    }
    case 'circle':
      return `M${fmt(x)},${fmt(y + h / 2)}A${fmt(w / 2)},${fmt(h / 2)} 0 1 0 ${fmt(x + w)},${fmt(y + h / 2)}A${fmt(w / 2)},${fmt(h / 2)} 0 1 0 ${fmt(x)},${fmt(y + h / 2)}Z`;
    default: {
      const s = shapeOf(n);
      const r = s === 'pill' ? Math.min(h / 2, 24) : s === 'rect' ? 1.5 : 6;
      return `M${fmt(x + r)},${fmt(y)}H${fmt(x + w - r)}A${r},${r} 0 0 1 ${fmt(x + w)},${fmt(y + r)}V${fmt(y + h - r)}A${r},${r} 0 0 1 ${fmt(x + w - r)},${fmt(y + h)}H${fmt(x + r)}A${r},${r} 0 0 1 ${fmt(x)},${fmt(y + h - r)}V${fmt(y + r)}A${r},${r} 0 0 1 ${fmt(x + r)},${fmt(y)}Z`;
    }
  }
}

/* ---------- edges ---------- */

const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Three-segment orthogonal route between two boxes. Used whenever there is no auto-layout route. */
export function simpleRoute(a: Rect, b: Rect, dir: Direction): Pt[] {
  const ac = center(a);
  const bc = center(b);
  const hGap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const vGap = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  const MIN = 20;
  const horizontal = hGap >= MIN && (vGap < MIN || dir === 'RIGHT');
  const vertical = !horizontal && vGap >= MIN;

  if (horizontal) {
    const ltr = bc.x > ac.x;
    const sx = ltr ? a.x + a.w : a.x;
    const ex = ltr ? b.x : b.x + b.w;
    if (Math.abs(ac.y - bc.y) < 1) return [{ x: sx, y: ac.y }, { x: ex, y: ac.y }];
    // When the boxes overlap vertically enough, a straight line reads better than a tiny jog.
    const lo = Math.max(a.y, b.y) + 10;
    const hi = Math.min(a.y + a.h, b.y + b.h) - 10;
    if (lo <= hi) {
      const y = Math.min(hi, Math.max(lo, (ac.y + bc.y) / 2));
      return [{ x: sx, y }, { x: ex, y }];
    }
    const mx = (sx + ex) / 2;
    return [{ x: sx, y: ac.y }, { x: mx, y: ac.y }, { x: mx, y: bc.y }, { x: ex, y: bc.y }];
  }
  if (vertical) {
    const ttb = bc.y > ac.y;
    const sy = ttb ? a.y + a.h : a.y;
    const ey = ttb ? b.y : b.y + b.h;
    const lo = Math.max(a.x, b.x) + 14;
    const hi = Math.min(a.x + a.w, b.x + b.w) - 14;
    if (lo <= hi) {
      const x = Math.min(hi, Math.max(lo, (ac.x + bc.x) / 2));
      return [{ x, y: sy }, { x, y: ey }];
    }
    const my = (sy + ey) / 2;
    return [{ x: ac.x, y: sy }, { x: ac.x, y: my }, { x: bc.x, y: my }, { x: bc.x, y: ey }];
  }
  return [clipToRect(a, bc), clipToRect(b, ac)];
}

/** Point where the segment from the box center towards `to` leaves the box. */
function clipToRect(r: Rect, to: Pt): Pt {
  const c = center(r);
  const dx = to.x - c.x;
  const dy = to.y - c.y;
  if (!dx && !dy) return c;
  const t = Math.min(dx ? r.w / 2 / Math.abs(dx) : Infinity, dy ? r.h / 2 / Math.abs(dy) : Infinity, 1);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

export interface EdgeGeometry {
  points: Pt[];
  labelAt: Pt;
}

export function edgeGeometry(e: SEdge, byId: Map<string, SNode>, dir: Direction): EdgeGeometry | null {
  const a = e.from ? byId.get(e.from) : undefined;
  const b = e.to ? byId.get(e.to) : undefined;
  // A bound end whose node is gone, or a free end without a point: nothing to draw.
  if ((e.from && !a) || (e.to && !b) || (!a && !e.p1) || (!b && !e.p2)) return null;
  if (a?.hidden || b?.hidden) return null;
  if (a && b) {
    const points = e.points && e.points.length >= 2 ? e.points : simpleRoute(a, b, dir);
    return { points, labelAt: e.points && e.labelAt ? e.labelAt : midOfLongest(points) };
  }
  // A free line, or a connector with one free end: straight, clipped to the box it is bound to.
  const pa = a ? center(a) : e.p1!;
  const pb = b ? center(b) : e.p2!;
  const points = [a ? clipToRect(a, pb) : pa, b ? clipToRect(b, pa) : pb];
  return { points, labelAt: midOfLongest(points) };
}

/** The end points of an edge in world space, for handles and hit tests. */
export function edgeEnds(e: SEdge, byId: Map<string, SNode>, dir: Direction): [Pt, Pt] | null {
  const g = edgeGeometry(e, byId, dir);
  return g ? [g.points[0], g.points[g.points.length - 1]] : null;
}

function midOfLongest(points: Pt[]): Pt {
  let best = 0;
  let at = points[0];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len > best) {
      best = len;
      at = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    }
  }
  return at;
}

/** Polyline with rounded corners, as an SVG path. */
export function roundedPath(points: Pt[], radius = 7): string {
  if (points.length < 2) return '';
  let d = `M${fmt(points[0].x)},${fmt(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i - 1];
    const c = points[i];
    const n = points[i + 1];
    const l1 = Math.hypot(c.x - p.x, c.y - p.y);
    const l2 = Math.hypot(n.x - c.x, n.y - c.y);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    if (r < 0.5) {
      d += `L${fmt(c.x)},${fmt(c.y)}`;
      continue;
    }
    const a = { x: c.x - ((c.x - p.x) / l1) * r, y: c.y - ((c.y - p.y) / l1) * r };
    const b = { x: c.x + ((n.x - c.x) / l2) * r, y: c.y + ((n.y - c.y) / l2) * r };
    d += `L${fmt(a.x)},${fmt(a.y)}Q${fmt(c.x)},${fmt(c.y)} ${fmt(b.x)},${fmt(b.y)}`;
  }
  const last = points[points.length - 1];
  return d + `L${fmt(last.x)},${fmt(last.y)}`;
}

/** Triangle for an arrowhead whose tip is at `tip`, pointing away from `from`. */
export function arrowHead(tip: Pt, from: Pt, len = 8, half = 3.4): string {
  const d = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const ux = (tip.x - from.x) / d;
  const uy = (tip.y - from.y) / d;
  const bx = tip.x - ux * len;
  const by = tip.y - uy * len;
  return `${fmt(tip.x)},${fmt(tip.y)} ${fmt(bx - uy * half)},${fmt(by + ux * half)} ${fmt(bx + uy * half)},${fmt(by - ux * half)}`;
}

export const fmt = (v: number) => String(Math.round(v * 100) / 100);

/* ---------- bounds ---------- */

/** The title's baseline above the content, and the subtitle's under it when there is one. */
export function titlePosition(scene: Scene): (Pt & { sub: Pt | null }) | null {
  if (!scene.showTitle || !scene.title.trim() || !scene.nodes.some((n) => !n.hidden)) return null;
  const b = contentBounds(scene);
  const sub = scene.subtitle?.trim() ? { x: b.x, y: b.y - 26 } : null;
  return { x: b.x, y: sub ? b.y - 50 : b.y - 30, sub };
}

export function contentBounds(scene: Scene): Rect {
  const nodes = scene.nodes.filter((n) => !n.hidden);
  const free = scene.edges.flatMap((e) => [e.from ? null : e.p1, e.to ? null : e.p2]).filter((p): p is Pt => !!p);
  if (!nodes.length && !free.length) return { x: 0, y: 0, w: 640, h: 360 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x: number, y: number) => {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  };
  for (const n of nodes) {
    grow(n.x, n.y);
    grow(n.x + n.w, n.y + n.h);
  }
  for (const p of free) grow(p.x, p.y);
  for (const e of scene.edges) {
    for (const p of e.points ?? []) grow(p.x, p.y);
    if (e.points && e.labelAt && e.label) {
      const half = textWidth(e.label, FONT.edge) / 2 + 5;
      grow(e.labelAt.x - half, e.labelAt.y - 9);
      grow(e.labelAt.x + half, e.labelAt.y + 9);
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Everything that is drawn: the title block above, the numbered steps and the key below. */
export function sceneBounds(scene: Scene): Rect {
  const b = contentBounds(scene);
  const t = titlePosition(scene);
  const f = footerLayout(scene);
  let top = b.y;
  let right = b.x + b.w;
  let bottom = b.y + b.h;
  if (t) {
    top = t.y - FONT.title.size;
    right = Math.max(right, t.x + textWidth(scene.title, FONT.title));
    if (t.sub) right = Math.max(right, t.sub.x + textWidth(scene.subtitle!, FONT.subtitle));
  }
  if (f) {
    right = Math.max(right, f.x + f.w);
    bottom = f.y + f.h;
  }
  return { x: b.x, y: top, w: right - b.x, h: bottom - top };
}

/* ---------- under the diagram: the numbered steps and the key ---------- */

/** What the key can explain; only what the page actually uses is listed. */
export type KeyKind = 'sync' | 'async' | 'external' | 'boundary' | 'accent' | 'warn' | 'muted' | 'note';

export interface FooterLayout {
  x: number;
  y: number;
  w: number;
  h: number;
  /** `y` is the top of the heading row; each line's `y` is its middle. */
  steps: { y: number; name: string; lines: { n: number; text: string; y: number }[] } | null;
  key: { y: number; items: { kind: KeyKind; label: string; x: number; y: number }[] } | null;
}

const KEY_LABEL: Record<KeyKind, Key> = {
  sync: 'legend.sync', async: 'legend.async', external: 'legend.external', boundary: 'legend.boundary',
  accent: 'legend.accent', warn: 'legend.warn', muted: 'legend.muted', note: 'legend.note',
};

const FOOT_GAP = 44;
const FOOT_ROW = 22;
const FOOT_HEAD = 22;

/** The numbered flow's steps as lines ("Web → Kong · validates the token"), numbered from 1. */
export function numberedSteps(scene: Scene): { n: number; edge: string; text: string }[] {
  const flow = scene.numbered ? scene.flows?.find((f) => f.id === scene.numbered) : undefined;
  if (!flow) return [];
  const byId = new Map(scene.nodes.map((n) => [n.id, n]));
  const out: { n: number; edge: string; text: string }[] = [];
  for (const s of flow.steps) {
    const e = scene.edges.find((x) => x.id === s.edge);
    if (!e?.from || !e.to) continue;
    const a = byId.get(e.from)?.label ?? '';
    const b = byId.get(e.to)?.label ?? '';
    const what = s.note || e.label;
    const text = `${s.reverse ? `${b} → ${a}` : `${a} → ${b}`}${what ? ` · ${what}` : ''}`;
    out.push({ n: out.length + 1, edge: e.id, text: text.length > 110 ? `${text.slice(0, 109)}…` : text });
  }
  return out;
}

/** The notation the page uses, in a fixed order. */
function keyKinds(scene: Scene): KeyKind[] {
  const shown = scene.nodes.filter((n) => !n.hidden);
  const byId = new Map(shown.map((n) => [n.id, n]));
  const lines = scene.edges.filter((e) => e.from && e.to && byId.has(e.from) && byId.has(e.to) && byId.get(e.from)!.kind !== 'note' && byId.get(e.to)!.kind !== 'note');
  const has = (k: KeyKind): boolean => {
    switch (k) {
      case 'sync': return lines.some((e) => !e.dashed);
      case 'async': return lines.some((e) => e.dashed);
      case 'external': return shown.some((n) => n.kind === 'external');
      case 'boundary': return shown.some((n) => n.kind === 'group' && n.border === 'dashed');
      case 'note': return shown.some((n) => n.kind === 'note');
      default: return shown.some((n) => n.tone === k && n.kind !== 'note' && n.kind !== 'text');
    }
  };
  return (['sync', 'async', 'external', 'boundary', 'accent', 'warn', 'muted', 'note'] as KeyKind[]).filter(has);
}

/**
 * Below the content: the numbered flow as a list (as reference architectures pair numbered callouts with a numbered
 * list), then the key of the notation in use. Null when the page shows neither.
 */
export function footerLayout(scene: Scene): FooterLayout | null {
  const steps = numberedSteps(scene);
  const kinds = scene.legend ? keyKinds(scene) : [];
  if (!steps.length && !kinds.length) return null;
  const b = contentBounds(scene);
  const x = b.x;
  const top = b.y + b.h + FOOT_GAP;
  const wrapAt = Math.max(b.w, 460);
  let y = top;
  let w = 0;
  let stepsBlock: FooterLayout['steps'] = null;
  if (steps.length) {
    const name = scene.flows?.find((f) => f.id === scene.numbered)?.name ?? '';
    const head = y;
    w = Math.max(w, textWidth(t('legend.steps', { name }).toUpperCase(), FONT.group) + 8);
    y += FOOT_HEAD;
    const lines = steps.map((s) => {
      const line = { n: s.n, text: s.text, y: y + FOOT_ROW / 2 };
      w = Math.max(w, 28 + textWidth(s.text, FONT.key));
      y += FOOT_ROW;
      return line;
    });
    stepsBlock = { y: head, name, lines };
    if (kinds.length) y += 16;
  }
  let keyBlock: FooterLayout['key'] = null;
  if (kinds.length) {
    const head = y;
    y += FOOT_HEAD;
    let cx = x;
    let row = y + FOOT_ROW / 2;
    const items = kinds.map((kind) => {
      const label = t(KEY_LABEL[kind]);
      const iw = 34 + textWidth(label, FONT.key);
      if (cx > x && cx + iw > x + wrapAt) {
        cx = x;
        row += FOOT_ROW;
      }
      const item = { kind, label, x: cx, y: row };
      cx += iw + 24;
      w = Math.max(w, cx - 24 - x);
      return item;
    });
    y = row + FOOT_ROW / 2;
    keyBlock = { y: head, items };
  }
  return { x, y: top, w, h: y - top, steps: stepsBlock, key: keyBlock };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function rectContains(outer: Rect, p: Pt): boolean {
  return p.x >= outer.x && p.x <= outer.x + outer.w && p.y >= outer.y && p.y <= outer.y + outer.h;
}
