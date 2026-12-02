import { useLang } from '../i18n';
import { kindIcon, resolveIcon } from '../icons';
import { presetLabel, type Preset } from '../library';
import { shapeOf, type SNode } from '../model';
import { nodeColors, type Theme } from '../themes';
import { cleanGlyph } from '../clean';
import { markupGlyph } from '../glyph';

/** A preset's tile face, shared by the left library and the right-click picker: its glyph in its shape, and its name. */
export function PresetFace({ preset, theme }: { preset: Preset; theme: Theme }) {
  const lang = useLang((s) => s.lang);
  const label = presetLabel(preset, lang);
  const bare = preset.icon === 'none' || preset.kind === 'note' || preset.kind === 'text' || (preset.kind === 'group' && !preset.icon && !preset.glyph);
  const safe = cleanGlyph(preset.glyph);
  const Glyph = safe ? markupGlyph(safe) : bare ? null : resolveIcon(preset.icon) ?? resolveIcon(kindIcon(preset.kind));
  const c = nodeColors(theme, preset.iconColor) ?? nodeColors(theme, preset.color);
  const shape = bare && preset.icon !== 'none' ? null : preset.kind === 'group' ? 'group' : shapeOf({ kind: preset.kind, shape: preset.shape } as SNode);
  return (
    <>
      <span className={`library-glyph${shape ? ` shape-${shape}` : ''}`} style={c ? { color: c.icon } : undefined}>
        {preset.image ? <img src={preset.image} alt="" /> : Glyph ? <Glyph size={18} strokeWidth={1.6} aria-hidden /> : <ShapeMark shape={shape} kind={preset.kind} />}
      </span>
      <span className="library-label">{label}</span>
    </>
  );
}

/** A small outline for presets without an icon: shapes, groups, notes and text. */
function ShapeMark({ shape, kind }: { shape: string | null; kind: string }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 } as const;
  return (
    <svg width={22} height={18} viewBox="0 0 22 18" aria-hidden>
      {kind === 'group' && <rect x={1.5} y={1.5} width={19} height={15} rx={3} {...s} strokeDasharray="3 2" />}
      {kind === 'note' && <><path d="M3 3v12" {...s} /><path d="M7 6h12M7 10h9M7 14h6" {...s} /></>}
      {kind === 'text' && <path d="M5 4h12M11 4v11M8.5 15h5" {...s} />}
      {kind !== 'group' && kind !== 'note' && kind !== 'text' && (
        <>
          {shape === 'rect' && <rect x={1.5} y={3.5} width={19} height={11} rx={0.5} {...s} />}
          {shape === 'rounded' && <rect x={1.5} y={3.5} width={19} height={11} rx={3} {...s} />}
          {shape === 'pill' && <rect x={1.5} y={3.5} width={19} height={11} rx={5.5} {...s} />}
          {shape === 'circle' && <circle cx={11} cy={9} r={7.5} {...s} />}
          {shape === 'hexagon' && <path d="M5.5 2.5h11l4 6.5-4 6.5h-11l-4-6.5z" {...s} />}
          {shape === 'cylinder' && <><ellipse cx={11} cy={4} rx={8} ry={2.5} {...s} /><path d="M3 4v10c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5V4" {...s} /></>}
          {shape === 'document' && <path d="M2.5 2.5h17v11c-4.5-3-8.5 3-17 0z" {...s} />}
        </>
      )}
    </svg>
  );
}
