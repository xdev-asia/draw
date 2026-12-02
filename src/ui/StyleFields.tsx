import { Button, Icon, Segmented, Select, toast } from '@xdev-asia/ui';
import { useMemo, useRef, useState } from 'react';
import { drawIcon } from '../api';
import { STATIC } from '../env';
import { readImage } from '../files';
import { sanitizeSvg } from '../glyph';
import { useT, type Key } from '../i18n';
import { ALL_ICON_NAMES, XICON_NAMES, iconFor, kindIcon, resolveIcon } from '../icons';
import { COLORS, SHAPES, borderOf, shapeOf, type SNode, type Shape } from '../model';
import { useStore } from '../store';
import { HUES, THEMES, hueOf, nodeColors } from '../themes';

type Patch = Partial<SNode>;

/** Theme colour swatches plus a custom colour; shared by nodes, their icons and lines. */
export function ColorSwatches({ value, onChange, label, id = 'color-label' }: {
  value: string | undefined; onChange: (c: string | undefined) => void; label?: string; id?: string;
}) {
  const tr = useT();
  const theme = THEMES[useStore((s) => s.scene.theme)];
  const customHex = value && !HUES[value] ? value : '';
  return (
    <div className="field-block">
      <span className="field-label" id={id}>{label ?? tr('style.color')}</span>
      <div className="swatches" role="radiogroup" aria-labelledby={id}>
        <button type="button" role="radio" aria-checked={!value} title={tr('style.colorDefault')} aria-label={tr('style.colorDefault')} className="swatch swatch-none" onClick={() => onChange(undefined)}>
          <Icon name="close" size={12} />
        </button>
        {COLORS.map((name) => {
          const c = nodeColors(theme, name)!;
          const label = tr(`color.${name}` as Key);
          return (
            <button
              key={name} type="button" role="radio" aria-checked={value === name} title={label} aria-label={label}
              className="swatch" style={{ background: c.fill, borderColor: c.stroke }} onClick={() => onChange(name)}
            />
          );
        })}
        <label className={`swatch swatch-custom${customHex ? ' on' : ''}`} title={tr('style.colorCustom')} style={customHex ? { background: customHex } : undefined}>
          <input type="color" aria-label={tr('style.colorCustom')} value={customHex || hueOf(value) || '#2563eb'} onChange={(e) => onChange(e.target.value.toLowerCase())} />
          {!customHex && <Icon name="plus" size={12} />}
        </label>
      </div>
    </div>
  );
}

/**
 * Look of one node, or of several at once: shape, colour, border and icon.
 * `nodes` are the nodes being edited; `onPatch` applies one change to all of them.
 */
export function StyleFields({ nodes, onPatch }: { nodes: SNode[]; onPatch: (p: Patch, refit: boolean) => void }) {
  const tr = useT();
  const first = nodes[0];
  const same = <K extends keyof SNode>(k: K) => (nodes.every((n) => n[k] === first[k]) ? first[k] : undefined);
  const cards = nodes.filter((n) => !['group', 'note', 'text', 'image'].includes(n.kind));
  // Groups may carry an icon beside their label too; notes, text and pictures never do.
  const withIcon = nodes.filter((n) => !['note', 'text', 'image'].includes(n.kind));
  const color = same('color') as string | undefined;

  return (
    <>
      {cards.length > 0 && (
        <Select
          label={tr('style.shape')} value={(same('shape') as string | undefined) ?? ''}
          options={[
            { value: '', label: nodes.length > 1 ? tr('style.byKind') : `${tr('style.byKind')} (${tr(`shape.${shapeOf(first)}` as Key)})` },
            ...SHAPES.map((s) => ({ value: s, label: tr(`shape.${s}` as Key) })),
          ]}
          onChange={(e) => onPatch({ shape: (e.target.value || undefined) as Shape | undefined }, true)}
        />
      )}
      <ColorSwatches value={color} onChange={(c) => onPatch({ color: c }, false)} />
      {!nodes.some((n) => n.kind === 'note' || n.kind === 'text' || n.kind === 'image') && (
        <div className="field-block">
          <span className="field-label">{tr('style.border')}</span>
          <Segmented
            label={tr('style.border')}
            value={nodes.every((n) => borderOf(n) === borderOf(first)) ? borderOf(first) : ''}
            options={[{ value: 'solid', label: tr('style.solid') }, { value: 'dashed', label: tr('style.dashed') }]}
            onChange={(v) => onPatch({ border: v as 'solid' | 'dashed' }, false)}
          />
        </div>
      )}
      {withIcon.length > 0 && <IconField nodes={withIcon} onPatch={onPatch} />}
    </>
  );
}

const MAX_RESULTS = 84;

/** Pick from the drawn set or all Lucide icons, ask Codex to draw a new one, or upload a logo. */
function IconField({ nodes, onPatch }: { nodes: SNode[]; onPatch: (p: Patch, refit: boolean) => void }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [drawing, setDrawing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const first = nodes[0];
  const Current = first.image ? null : iconFor(first);
  const theme = THEMES[useStore((s) => s.scene.theme)];
  const iconColor = nodes.every((n) => n.iconColor === first.iconColor) ? first.iconColor : undefined;
  const previewColor = (nodeColors(theme, first.iconColor) ?? nodeColors(theme, first.color))?.icon;

  const results = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/\s+/g, '-');
    const list = s ? ALL_ICON_NAMES.filter((n) => n.includes(s)) : XICON_NAMES;
    return list.slice(0, MAX_RESULTS);
  }, [q]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const img = await readImage(file, 128);
      onPatch({ image: img.dataUrl, icon: undefined, glyph: undefined }, true);
      setOpen(false);
    } catch (err) {
      toast(tr('err.imageUnreadable'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    }
  };

  /** Codex draws one icon in the house style; the result is cleaned to plain shapes before it is kept. */
  const draw = async () => {
    const what = (q.trim() || first.label || first.kind).slice(0, 120);
    const ctl = new AbortController();
    abort.current = ctl;
    setDrawing(true);
    try {
      const svg = sanitizeSvg(await drawIcon(what, ctl.signal));
      if (!svg) throw new Error(tr('err.iconEmpty'));
      onPatch({ glyph: svg, icon: undefined, image: undefined }, true);
      toast(tr('toast.iconDrawn', { what }), { tone: 'ok' });
    } catch (err) {
      if (!ctl.signal.aborted) toast(tr('err.iconFailed'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setDrawing(false);
    }
  };

  const currentName = first.image
    ? tr('style.iconLogo')
    : first.glyph
      ? tr('style.iconAi')
      : first.icon === 'none' || (first.kind === 'group' && !first.icon)
        ? tr('style.iconNone')
        : first.icon ?? `${kindIcon(first.kind)} (${tr('style.byKind').toLowerCase()})`;

  return (
    <div className="field-block">
      <span className="field-label">{tr('style.icon')}</span>
      <div className="icon-current">
        <span className="icon-preview" style={previewColor ? { color: previewColor } : undefined}>
          {first.image ? <img src={first.image} alt="" /> : Current ? <Current size={18} strokeWidth={1.6} aria-hidden /> : <span className="hint">—</span>}
        </span>
        <span className="icon-name">{currentName}</span>
        <Button size="sm" icon={open ? 'chevron-up' : 'chevron'} onClick={() => setOpen((v) => !v)}>{tr('style.change')}</Button>
      </div>
      {Current && (
        <ColorSwatches id="icon-color-label" label={tr('style.iconColor')} value={iconColor} onChange={(c) => onPatch({ iconColor: c }, false)} />
      )}
      {open && (
        <div className="icon-picker">
          <input
            className="icon-search" placeholder={tr('style.iconSearch')} value={q} autoFocus aria-label={tr('style.iconSearchLabel')}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !results.length && q.trim()) draw();
            }}
          />
          {!q && <span className="icon-group-label">{tr('style.iconSet')}</span>}
          <div className="icon-grid" role="listbox" aria-label={tr('style.icon')}>
            {results.map((name) => {
              const G = resolveIcon(name)!;
              const on = !first.image && !first.glyph && first.icon === name;
              return (
                <button
                  key={name} type="button" role="option" aria-selected={on} title={name.replace(/^x-/, '')} className={`icon-cell${on ? ' on' : ''}`}
                  onClick={() => onPatch({ icon: name, image: undefined, glyph: undefined }, true)}
                >
                  <G size={18} strokeWidth={1.6} aria-hidden />
                </button>
              );
            })}
            {!results.length && <p className="hint">{tr('style.iconNoMatch', { q })}</p>}
          </div>
          {!STATIC && (
            <div className="icon-ai">
              <Button size="sm" variant="primary" icon="sparkle" busy={drawing} onClick={draw}>
                {tr('style.iconDraw')}
              </Button>
              {drawing && <Button size="sm" icon="stop" onClick={() => abort.current?.abort()}>{tr('ai.stop')}</Button>}
              <span className="hint">{tr('style.iconDrawHint', { what: (q.trim() || first.label || first.kind).slice(0, 40) })}</span>
            </div>
          )}
          <div className="icon-actions">
            {first.kind !== 'group' && <Button size="sm" onClick={() => onPatch({ icon: undefined, image: undefined, glyph: undefined }, true)}>{tr('style.byKind')}</Button>}
            <Button size="sm" onClick={() => onPatch({ icon: 'none', image: undefined, glyph: undefined }, true)}>{tr('style.iconNone')}</Button>
            {first.kind !== 'group' && <Button size="sm" icon="upload" onClick={() => fileRef.current?.click()}>{tr('style.iconUpload')}</Button>}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          {first.kind !== 'group' && <p className="hint">{tr('style.iconUploadHint')}</p>}
        </div>
      )}
    </div>
  );
}
