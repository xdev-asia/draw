/**
 * Everything that comes from outside the editor (a .xdraw.json file, the clipboard, localStorage) goes through
 * here before it is drawn: unknown fields are dropped, numbers are numbers, pictures are embedded pictures only,
 * and AI-drawn icons are cut down to plain shapes. A file someone else made cannot run script in the app.
 */
import { sanitizeSvg } from './glyph';
import { COLORS, NODE_KINDS, SHAPES, uid, type Flow, type FlowStep, type NodeKind, type Pt, type Scene, type SEdge, type SNode } from './model';
import { THEMES } from './themes';

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const optStr = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(+v) ? +v : d);
const optNum = (v: unknown, min: number, max: number): number | undefined => {
  const n = num(v, NaN);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
};
const bool = (v: unknown): true | undefined => (v === true ? true : undefined);
const pt = (v: any): Pt | undefined => (v && Number.isFinite(num(v.x, NaN)) && Number.isFinite(num(v.y, NaN)) ? { x: num(v.x), y: num(v.y) } : undefined);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list.includes(v as T) ? (v as T) : undefined);
const colour = (v: unknown): string | undefined =>
  typeof v === 'string' && ((COLORS as readonly string[]).includes(v) || /^#[0-9a-f]{6}$/i.test(v)) ? v : undefined;

/** An embedded picture only: a linked one would load from the web (and break offline exports). */
export function cleanImage(v: unknown): string | undefined {
  return typeof v === 'string' && /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(v) ? v : undefined;
}

const glyphs = new Map<string, string>();
/** An AI-drawn icon reduced to plain shapes; undefined when nothing usable is left. */
export function cleanGlyph(v: unknown): string | undefined {
  if (typeof v !== 'string' || !v) return undefined;
  let out = glyphs.get(v);
  if (out === undefined) {
    out = sanitizeSvg(v);
    if (glyphs.size > 500) glyphs.clear();
    glyphs.set(v, out);
  }
  return out || undefined;
}

export function cleanNode(n: any): SNode | null {
  if (!n || typeof n !== 'object' || typeof n.id !== 'string' || !n.id) return null;
  const kind: NodeKind = oneOf(n.kind, NODE_KINDS) ?? 'service';
  const out: SNode = {
    id: n.id, kind, label: str(n.label),
    x: num(n.x), y: num(n.y), w: Math.max(0, num(n.w)), h: Math.max(0, num(n.h)),
    detail: optStr(n.detail), icon: optStr(n.icon), image: cleanImage(n.image), glyph: cleanGlyph(n.glyph),
    parent: optStr(n.parent), tone: oneOf(n.tone, ['accent', 'warn', 'muted'] as const), shape: oneOf(n.shape, SHAPES),
    color: colour(n.color), iconColor: colour(n.iconColor), border: oneOf(n.border, ['solid', 'dashed'] as const), fontSize: optNum(n.fontSize, 6, 400),
    align: oneOf(n.align, ['start', 'middle'] as const), opacity: optNum(n.opacity, 0, 1), hidden: bool(n.hidden), locked: bool(n.locked),
  };
  return dropUndefined(out);
}

export function cleanEdge(e: any): SEdge | null {
  if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !e.id) return null;
  const out: SEdge = {
    id: e.id, from: optStr(e.from), to: optStr(e.to), p1: pt(e.p1), p2: pt(e.p2),
    color: colour(e.color), width: optNum(e.width, 0.25, 24), label: optStr(e.label), dashed: bool(e.dashed),
    arrow: oneOf(e.arrow, ['end', 'both', 'none'] as const),
    points: Array.isArray(e.points) && e.points.length && e.points.every((p: any) => pt(p)) ? e.points.map((p: any) => pt(p)!) : undefined,
    labelAt: pt(e.labelAt),
  };
  if (!(out.from || out.p1) || !(out.to || out.p2)) return null;
  return dropUndefined(out);
}

/** Translations of a spoken line: language code -> text. */
function cleanSays(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, text] of Object.entries(v as Record<string, unknown>)) {
    if (/^[a-z]{2,3}$/.test(k) && typeof text === 'string' && text.trim()) out[k] = text.slice(0, 400);
  }
  return Object.keys(out).length ? out : undefined;
}

function cleanFlows(v: unknown, edgeIds: Set<string>): Flow[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const flows = v
    .filter((f) => f && typeof f === 'object' && Array.isArray(f.steps))
    .map((f): Flow => ({
      id: optStr(f.id) ?? uid('flow'),
      name: str(f.name),
      steps: f.steps
        .filter((s: any) => s && typeof s.edge === 'string' && edgeIds.has(s.edge))
        .map((s: any): FlowStep => dropUndefined({ edge: s.edge, reverse: bool(s.reverse), note: optStr(s.note), say: optStr(s.say), says: cleanSays(s.says) })),
    }))
    .filter((f) => f.steps.length);
  return flows.length ? flows : undefined;
}

/** Nodes and edges cleaned, duplicates and dangling references dropped. */
export function cleanParts(rawNodes: unknown, rawEdges: unknown): { nodes: SNode[]; edges: SEdge[] } {
  const seen = new Set<string>();
  const nodes = (Array.isArray(rawNodes) ? rawNodes : []).map(cleanNode).filter((n): n is SNode => !!n && !seen.has(n.id) && !!seen.add(n.id));
  for (const n of nodes) if (n.parent && (n.parent === n.id || !seen.has(n.parent))) delete n.parent;
  const edgeIds = new Set<string>();
  const edges = (Array.isArray(rawEdges) ? rawEdges : [])
    .map(cleanEdge)
    .filter((e): e is SEdge => !!e && !edgeIds.has(e.id) && (!e.from || seen.has(e.from)) && (!e.to || seen.has(e.to)) && !!edgeIds.add(e.id));
  return { nodes, edges };
}

export function cleanScene(s: any): Scene {
  const { nodes, edges } = cleanParts(s?.nodes, s?.edges);
  const flows = cleanFlows(s?.flows, new Set(edges.map((e) => e.id)));
  const numbered = optStr(s?.numbered);
  return dropUndefined({
    title: str(s?.title),
    direction: s?.direction === 'DOWN' ? 'DOWN' : 'RIGHT',
    theme: s?.theme && s.theme in THEMES ? s.theme : 'paper',
    showTitle: s?.showTitle !== false,
    nodes, edges, flows,
    subtitle: optStr(s?.subtitle)?.slice(0, 120),
    legend: bool(s?.legend),
    numbered: numbered && flows?.some((f) => f.id === numbered) ? numbered : undefined,
  } as Scene);
}

function dropUndefined<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}
