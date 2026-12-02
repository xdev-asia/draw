import { MONO, SANS } from '../fonts';
import {
  DB_CAP, arrowHead, edgeGeometry, fmt, footerLayout, numberedSteps, outlinePath, roundedPath, textLayout, titlePosition, type KeyKind,
} from '../geometry';
import { t as t_ } from '../i18n';
import { iconFor } from '../icons';
import { FONT, textWidth } from '../measure';
import { borderOf, depthOf, nodeMap, shapeOf, type Pt, type SEdge, type SNode, type Scene } from '../model';
import { THEMES, inkOn, isDark, nodeColors, type Theme } from '../themes';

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
      {title?.sub && (
        <text x={title.sub.x} y={title.sub.y} fontFamily={MONO} fontSize={FONT.subtitle.size} fontWeight={FONT.subtitle.weight} fill={t.muted}>
          {scene.subtitle}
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
      {scene.numbered && <StepBadges scene={scene} byId={byId} t={t} />}
      {!hideTitle && <Footer scene={scene} t={t} />}
    </g>
  );
}

/** A small round marker with a number or a sign, haloed by the page colour so it reads over lines. */
function Badge({ x, y, r, fill, text, t, size }: { x: number; y: number; r: number; fill: string; text: string; t: Theme; size: number }) {
  return (
    <g pointerEvents="none">
      <circle cx={fmt(x)} cy={fmt(y)} r={r} fill={fill} stroke={t.bg} strokeWidth={2} />
      <text x={fmt(x)} y={fmt(y + size * 0.36)} textAnchor="middle" fontSize={size} fontWeight={700} fill={inkOn(fill)}>
        {text}
      </text>
    </g>
  );
}

/**
 * The numbered flow's steps as numbered circles on their connections, beside the label (as AWS, Azure and Google
 * reference architectures number their callouts). Two steps on one connection sit side by side.
 */
function StepBadges({ scene, byId, t }: { scene: Scene; byId: Map<string, SNode>; t: Theme }) {
  const steps = numberedSteps(scene);
  const seen = new Map<string, number>();
  return (
    <g data-step-badges="">
      {steps.map((s) => {
        const e = scene.edges.find((x) => x.id === s.edge)!;
        const g = edgeGeometry(e, byId, scene.direction);
        if (!g) return null;
        const k = seen.get(e.id) ?? 0;
        seen.set(e.id, k + 1);
        const lw = e.label ? textWidth(e.label, FONT.edge) + 10 : 0;
        const x = (e.label ? g.labelAt.x - lw / 2 - 12 : g.labelAt.x) - k * 21;
        return <Badge key={s.n} x={x} y={g.labelAt.y} r={9.5} fill={t.ink} text={String(s.n)} t={t} size={10.5} />;
      })}
    </g>
  );
}

/** Under the diagram: the numbered steps as a list, and the key of the notation the page uses. */
function Footer({ scene, t }: { scene: Scene; t: Theme }) {
  const f = footerLayout(scene);
  if (!f) return null;
  const head = (y: number, text: string) => (
    <text x={f.x} y={y + 12} fontFamily={MONO} fontSize={FONT.group.size} fontWeight={FONT.group.weight} letterSpacing={FONT.group.track} fill={t.muted}>
      {text.toUpperCase()}
    </text>
  );
  return (
    <g data-footer="" pointerEvents="none">
      {f.steps && (
        <>
          {head(f.steps.y, t_('legend.steps', { name: f.steps.name }))}
          {f.steps.lines.map((l) => (
            <g key={l.n}>
              <Badge x={f.x + 9.5} y={l.y} r={9.5} fill={t.ink} text={String(l.n)} t={t} size={10.5} />
              <text x={f.x + 28} y={l.y + 4.2} fontSize={FONT.key.size} fill={t.ink}>{l.text}</text>
            </g>
          ))}
        </>
      )}
      {f.key && (
        <>
          {head(f.key.y, t_('legend.title'))}
          {f.key.items.map((it) => (
            <g key={it.kind}>
              <KeySwatch kind={it.kind} x={it.x} y={it.y} t={t} />
              <text x={it.x + 34} y={it.y + 4.2} fontSize={FONT.key.size} fill={t.ink}>{it.label}</text>
            </g>
          ))}
        </>
      )}
    </g>
  );
}

/** A 26 × 14 sample of one notation, drawn the way the diagram draws it. */
function KeySwatch({ kind, x, y, t }: { kind: KeyKind; x: number; y: number; t: Theme }) {
  const box = (fill: string, stroke: string, dash?: string, w = 1.25) => (
    <rect x={x + 1} y={y - 7} width={24} height={14} rx={4} fill={fill} stroke={stroke} strokeWidth={w} strokeDasharray={dash} />
  );
  switch (kind) {
    case 'sync':
    case 'async':
      return (
        <g>
          <line x1={x} y1={y} x2={x + 20} y2={y} stroke={t.edge} strokeWidth={1.25} strokeDasharray={kind === 'async' ? '5 4' : undefined} />
          <polygon points={arrowHead({ x: x + 26, y }, { x, y }, 7.6, 3.2)} fill={t.edge} />
        </g>
      );
    case 'external':
      return box(t.bg, t.stroke, '4 3');
    case 'boundary':
      return box('none', t.group, '5 4', 1);
    case 'accent':
      return box(t.accentSoft, t.accent);
    case 'warn':
      return (
        <g>
          {box(t.warnSoft, t.warn, undefined, 1.75)}
          <Badge x={x + 24} y={y - 7} r={5.5} fill={t.warn} text="!" t={t} size={8} />
        </g>
      );
    case 'muted':
      return box(t.surface, t.group);
    case 'note':
      return (
        <g>
          <rect x={x + 2} y={y - 7} width={2} height={14} fill={t.accent} />
          <line x1={x + 8} y1={y - 3} x2={x + 25} y2={y - 3} stroke={t.muted} strokeWidth={1.5} />
          <line x1={x + 8} y1={y + 3} x2={x + 20} y2={y + 3} stroke={t.muted} strokeWidth={1.5} />
        </g>
      );
  }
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
  const dashed = n.border === 'dashed';
  // An outermost area gets a faint wash of its border colour, so the regions of the page read at a glance; a dashed
  // one (a trust boundary, planned work) stays a line.
  const wash = !c && !n.parent && !dashed;
  return (
    <g data-node-id={n.id} data-locked={n.locked || undefined} opacity={n.opacity}>
      {/* Drawn only: clicks and marquee pass through the body (the rects below take the border and the label). */}
      <rect
        pointerEvents="none"
        x={n.x} y={n.y} width={n.w} height={n.h} rx={10} fill={c ? c.fill : wash ? stroke : 'none'}
        fillOpacity={c ? 0.45 : wash ? (isDark(t) ? 0.09 : 0.06) : undefined}
        stroke={stroke} strokeWidth={n.tone === 'warn' ? 1.75 : 1} strokeDasharray={dashed ? '5 4' : undefined}
      />
      {n.tone === 'warn' && <Badge x={n.x + n.w - 4} y={n.y + 4} r={7.5} fill={t.warn} text="!" t={t} size={10.5} />}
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
  const warn = n.tone === 'warn';

  return (
    <g data-node-id={n.id} data-locked={n.locked || undefined} opacity={n.opacity}>
      {t.shadow && !dashed && <path d={outlinePath(n, 2.5, 3)} fill={t.shadow} />}
      {t.glow && !dashed && (
        <path d={outlinePath(n)} fill="none" stroke={c?.stroke ?? (n.tone === 'accent' ? t.accent : t.glow)} strokeWidth={5} filter="url(#xdraw-glow)" opacity={c || n.tone === 'accent' ? 0.55 : 1} />
      )}
      {/* A risk is told by more than its colour: a heavier border and a "!" marker (WCAG 1.4.1). */}
      <path d={outlinePath(n)} fill={fill} stroke={stroke} strokeWidth={warn ? 1.75 : 1.25} strokeLinejoin="round" strokeDasharray={dashed ? '4 3' : undefined} />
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
      {warn && <Badge x={n.x + n.w - 3} y={n.y + 3} r={7.5} fill={t.warn} text="!" t={t} size={10.5} />}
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
