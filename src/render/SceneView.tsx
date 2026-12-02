import { MONO, SANS } from '../fonts';
import {
  DB_CAP, arrowHead, edgeGeometry, fmt, outlinePath, roundedPath, textLayout, titlePosition,
} from '../geometry';
import { iconFor } from '../icons';
import { FONT, textWidth } from '../measure';
import { borderOf, depthOf, nodeMap, shapeOf, type Pt, type SEdge, type SNode, type Scene } from '../model';
import { THEMES, nodeColors, type Theme } from '../themes';

/**
 * The diagram itself, with no editor chrome. The canvas mounts it inside a pan/zoom group and the
 * exporter renders it to a string, so what is exported is exactly what is on screen.
 */
type Marked = { nodes: Set<string>; edges: Set<string> };

/**
 * While a flow plays, what it has reached stays lit and the rest steps back. With `focus` (a presentation) it is a
 * spotlight: the current step full, what came before half, the rest nearly gone. Opacity eases between steps.
 */
function stepBack(lit: Marked | undefined, focus: Marked | undefined, kind: 'nodes' | 'edges', id: string, rest: number) {
  if (!lit) return undefined;
  const o = focus ? (focus[kind].has(id) ? 1 : lit[kind].has(id) ? 0.5 : 0.1) : lit[kind].has(id) ? 1 : rest;
  return { opacity: o, transition: 'opacity 0.45s ease' };
}

export function SceneView({ scene, lit, focus, hideTitle }: { scene: Scene; lit?: Marked; focus?: Marked; hideTitle?: boolean }) {
  const t = THEMES[scene.theme];
  const byId = nodeMap(scene);
  const shown = scene.nodes.filter((n) => !n.hidden && !(n.parent && byId.get(n.parent)?.hidden));
  const groups = shown.filter((n) => n.kind === 'group').sort((a, b) => depthOf(byId, a) - depthOf(byId, b));
  const leaves = shown.filter((n) => n.kind !== 'group');
  // A presentation shows the title on its own title card instead.
  const title = hideTitle ? null : titlePosition(scene);

  return (
    <g fontFamily={SANS}>
      {t.glow && (
        <defs>
          {/* The soft light behind boxes (Midnight); defined here so an exported SVG or PNG carries it too. */}
          <filter id="xdraw-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="7" />
          </filter>
        </defs>
      )}
      {title && (
        <text x={title.x} y={title.y} fontSize={FONT.title.size} fontWeight={FONT.title.weight} fill={t.ink}>
          {scene.title}
        </text>
      )}
      {groups.map((n) => (
        <g key={n.id} style={lit ? { opacity: focus ? 0.4 : 0.55, transition: 'opacity 0.45s ease' } : undefined}>
          <GroupShape n={n} t={t} />
        </g>
      ))}
      {scene.edges.map((e) => (
        <g key={e.id} style={stepBack(lit, focus, 'edges', e.id, 0.15)}>
          <EdgeShape e={e} scene={scene} byId={byId} t={t} />
        </g>
      ))}
      {leaves.map((n) => (
        // While a flow plays, what it has not reached yet steps back.
        <g key={n.id} style={stepBack(lit, focus, 'nodes', n.id, 0.25)}>
          {n.kind === 'note' ? <NoteShape n={n} t={t} />
            : n.kind === 'text' ? <TextShape n={n} t={t} />
            : n.kind === 'image' ? <ImageShape n={n} t={t} />
            : <CardShape n={n} t={t} />}
        </g>
      ))}
    </g>
  );
}

function toneStroke(n: SNode, t: Theme, base: string): string {
  return n.tone === 'accent' ? t.accent : n.tone === 'warn' ? t.warn : n.tone === 'muted' ? t.group : base;
}

function GroupShape({ n, t }: { n: SNode; t: Theme }) {
  const c = nodeColors(t, n.color);
  const stroke = c?.stroke ?? toneStroke(n, t, t.group);
  const labelFill = c ? c.icon : n.tone === 'accent' || n.tone === 'warn' ? stroke : t.muted;
  // A group with a picked icon (a VPC, a region) shows it before its label, as cloud diagrams do.
  const Icon = n.image ? null : iconFor(n);
  return (
    <g data-node-id={n.id} data-locked={n.locked || undefined} opacity={n.opacity}>
      <rect
        x={n.x} y={n.y} width={n.w} height={n.h} rx={10} fill={c ? c.fill : 'none'} fillOpacity={c ? 0.45 : undefined}
        stroke={stroke} strokeWidth={1} strokeDasharray={n.border === 'dashed' ? '5 4' : undefined}
      />
      {/* Only the border and the label strip are clickable, so the body stays free for marquee selection. */}
      <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={10} fill="none" stroke="transparent" strokeWidth={10} pointerEvents="stroke" />
      <rect x={n.x} y={n.y} width={n.w} height={30} fill="transparent" pointerEvents="all" />
      {Icon && <Icon x={n.x + 12} y={n.y + 9} size={16} color={nodeColors(t, n.iconColor)?.icon ?? labelFill} strokeWidth={1.6} />}
      <text
        x={n.x + (Icon ? 34 : 14)} y={n.y + 22} fontFamily={MONO} fontSize={FONT.group.size} fontWeight={FONT.group.weight}
        letterSpacing={FONT.group.track} fill={labelFill}
      >
        {n.label.toUpperCase()}
      </text>
    </g>
  );
}

function CardShape({ n, t }: { n: SNode; t: Theme }) {
  const L = textLayout(n);
  const Icon = n.image ? null : iconFor(n);
  const c = nodeColors(t, n.color);
  const dashed = borderOf(n) === 'dashed';
  const stroke = c?.stroke ?? toneStroke(n, t, t.stroke);
  const fill =
    c?.fill ?? (n.tone === 'accent' ? t.accentSoft : n.tone === 'warn' ? t.warnSoft : n.kind === 'external' ? t.bg : t.surface);
  const tx = n.x + L.textX;
  const top = n.y + L.top;
  const anchor = L.align === 'middle' ? 'middle' : undefined;
  const ink = n.tone === 'muted' ? t.muted : t.ink;
  const iconColor = nodeColors(t, n.iconColor)?.icon ?? c?.icon ?? (n.tone === 'accent' ? t.accent : n.tone === 'warn' ? t.warn : t.muted);
  const g = L.glyph;
  const f = L.font;

  return (
    <g data-node-id={n.id} data-locked={n.locked || undefined} opacity={n.opacity}>
      {t.shadow && !dashed && <path d={outlinePath(n, 2.5, 3)} fill={t.shadow} />}
      {t.glow && !dashed && (
        <path d={outlinePath(n)} fill="none" stroke={c?.stroke ?? (n.tone === 'accent' ? t.accent : t.glow)} strokeWidth={5} filter="url(#xdraw-glow)" opacity={c || n.tone === 'accent' ? 0.55 : 1} />
      )}
      <path d={outlinePath(n)} fill={fill} stroke={stroke} strokeWidth={1.25} strokeLinejoin="round" strokeDasharray={dashed ? '4 3' : undefined} />
      {shapeOf(n) === 'cylinder' && (
        <path d={`M${n.x},${n.y + DB_CAP}A${n.w / 2},${DB_CAP} 0 0 0 ${n.x + n.w},${n.y + DB_CAP}`} fill="none" stroke={stroke} strokeWidth={1.25} />
      )}
      {g && n.image && (
        <image href={n.image} x={n.x + g.x} y={n.y + g.y} width={g.size} height={g.size} preserveAspectRatio="xMidYMid meet" />
      )}
      {g && Icon && <Icon x={n.x + g.x} y={n.y + g.y} size={g.size} color={iconColor} strokeWidth={g.size > 18 ? 1.5 : 1.6} />}
      {L.label.map((line, i) => (
        <text
          key={i} x={tx} y={top + i * f.line + baseline(f)} textAnchor={anchor}
          fontSize={f.size} fontWeight={f.weight} fill={ink}
        >
          {line}
        </text>
      ))}
      {L.detail.map((line, i) => (
        <text
          key={`d${i}`} x={tx} y={top + L.label.length * f.line + 3 + i * FONT.detail.line + 10} textAnchor={anchor}
          fontFamily={MONO} fontSize={FONT.detail.size} fill={t.muted}
        >
          {line}
        </text>
      ))}
    </g>
  );
}

/** Baseline offset of the first line inside its line box. */
const baseline = (f: { size: number; line: number }) => (f.line - f.size) / 2 + f.size * 0.8;

function NoteShape({ n, t }: { n: SNode; t: Theme }) {
  const L = textLayout(n);
  const f = L.font;
  const bar = nodeColors(t, n.color)?.stroke ?? (n.tone === 'warn' ? t.warn : t.accent);
  return (
    <g data-node-id={n.id} data-locked={n.locked || undefined} opacity={n.opacity}>
      <rect x={n.x} y={n.y} width={n.w} height={n.h} fill="transparent" />
      <rect x={n.x} y={n.y + 2} width={2} height={Math.max(4, n.h - 4)} fill={bar} />
      {L.label.map((line, i) => (
        <text key={i} x={n.x + 10} y={n.y + L.top + i * f.line + baseline(f)} fontSize={f.size} fill={t.muted}>
          {line}
        </text>
      ))}
    </g>
  );
}

/** A picture placed on the canvas (dropped, pasted or imported). A colour, if set, draws a frame. */
function ImageShape({ n, t }: { n: SNode; t: Theme }) {
  const c = nodeColors(t, n.color);
  return (
    <g data-node-id={n.id} data-locked={n.locked || undefined} opacity={n.opacity}>
      <rect x={n.x} y={n.y} width={n.w} height={n.h} fill="transparent" />
      {n.image && <image href={n.image} x={n.x} y={n.y} width={n.w} height={n.h} preserveAspectRatio="xMidYMid meet" />}
      {(c || n.border) && (
        <rect
          x={n.x} y={n.y} width={n.w} height={n.h} rx={4} fill="none" stroke={c?.stroke ?? t.group} strokeWidth={1.25}
          strokeDasharray={n.border === 'dashed' ? '4 3' : undefined}
        />
      )}
    </g>
  );
}

/** Free text from the Text tool: no box, just the words. */
function TextShape({ n, t }: { n: SNode; t: Theme }) {
  const L = textLayout(n);
  const f = L.font;
  const fill = nodeColors(t, n.color)?.stroke ?? (n.tone === 'muted' ? t.muted : n.tone === 'accent' ? t.accent : n.tone === 'warn' ? t.warn : t.ink);
  return (
    <g data-node-id={n.id} data-locked={n.locked || undefined} opacity={n.opacity}>
      <rect x={n.x} y={n.y} width={n.w} height={n.h} fill="transparent" />
      {L.label.map((line, i) => (
        <text
          key={i} x={n.x + L.textX} y={n.y + L.top + i * f.line + baseline(f)} textAnchor={L.align === 'middle' ? 'middle' : undefined}
          fontSize={f.size} fontWeight={f.weight} fill={fill}
        >
          {line}
        </text>
      ))}
    </g>
  );
}

/** Pull an end of the polyline back so the line stops inside the arrowhead instead of poking through it. */
function trimmed(points: Pt[], atEnd: boolean, by: number): Pt[] {
  const out = points.slice();
  const i = atEnd ? out.length - 1 : 0;
  const j = atEnd ? out.length - 2 : 1;
  const d = Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y);
  if (d <= by + 1) return out;
  out[i] = { x: out[i].x - ((out[i].x - out[j].x) / d) * by, y: out[i].y - ((out[i].y - out[j].y) / d) * by };
  return out;
}

function EdgeShape({ e, scene, byId, t }: { e: SEdge; scene: Scene; byId: Map<string, SNode>; t: Theme }) {
  const g = edgeGeometry(e, byId, scene.direction);
  if (!g) return null;
  const toNote = (e.from && byId.get(e.from)?.kind === 'note') || (e.to && byId.get(e.to)?.kind === 'note');
  const arrow = toNote ? 'none' : e.arrow ?? 'end';
  const pts = g.points;
  let line = pts;
  if (arrow !== 'none') line = trimmed(line, true, 5);
  if (arrow === 'both') line = trimmed(line, false, 5);
  const d = roundedPath(line);
  const lw = e.label ? textWidth(e.label, FONT.edge) + 10 : 0;
  const ink = nodeColors(t, e.color)?.stroke ?? t.edge;
  const sw = e.width ?? 1.25;

  return (
    <g data-edge-id={e.id}>
      <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
      <path
        d={d} fill="none" stroke={ink} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"
        strokeDasharray={toNote ? '1.5 4' : e.dashed ? `${4 * sw} ${3.2 * sw}` : undefined}
      />
      {arrow !== 'none' && <polygon points={arrowHead(pts[pts.length - 1], pts[pts.length - 2], 6 + 1.6 * sw, 2.4 + 0.8 * sw)} fill={ink} />}
      {arrow === 'both' && <polygon points={arrowHead(pts[0], pts[1], 6 + 1.6 * sw, 2.4 + 0.8 * sw)} fill={ink} />}
      {e.label && (
        <>
          <rect x={fmt(g.labelAt.x - lw / 2)} y={fmt(g.labelAt.y - 8)} width={fmt(lw)} height={16} rx={3} fill={t.bg} />
          <text x={fmt(g.labelAt.x)} y={fmt(g.labelAt.y + 3.6)} textAnchor="middle" fontFamily={MONO} fontSize={FONT.edge.size} fill={t.muted}>
            {e.label}
          </text>
        </>
      )}
    </g>
  );
}
