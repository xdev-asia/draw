import { IconButton } from '@xdev-asia/ui';
import { useMemo, useRef, useState } from 'react';
import { useLang, useT } from '../i18n';
import { CATEGORIES, categoryLabel, noteRecent, presetLabel, recentPresets, searchCategories, useLibrary, type Preset } from '../library';
import { useStore } from '../store';
import { THEMES } from '../themes';
import { PresetFace } from '../ui/PresetFace';

/**
 * The right-click menu's "Add node" panel: the whole library, searchable, with the last few used on top.
 * Typing filters at once and Enter adds the first match, so adding a node never needs the mouse.
 */
export function NodePicker({ title, onPick, onBack, onClose, autoFocus = true, showBack = true }: {
  title: string; onPick: (p: Preset) => void; onBack: () => void; onClose: () => void;
  /** Off when it opened on hover: the keyboard stays in the menu until you reach the panel. */
  autoFocus?: boolean;
  /** Only when it stands alone (Tab); as the menu's submenu the menu is right there. */
  showBack?: boolean;
}) {
  const tr = useT();
  const lang = useLang((s) => s.lang);
  const mine = useLibrary((s) => s.mine);
  const theme = THEMES[useStore((s) => s.scene.theme)];
  const [q, setQ] = useState('');
  const body = useRef<HTMLDivElement>(null);

  const cats = useMemo(
    () => searchCategories([{ id: 'mine', label: tr('library.mine'), labelEn: tr('library.mine'), items: mine }, ...CATEGORIES].filter((c) => c.items.length), q),
    [mine, q, tr],
  );
  const recent = useMemo(() => (q.trim() ? [] : recentPresets(mine)), [q, mine]);
  const first = q.trim() ? cats[0]?.items[0] : undefined;
  const pick = (p: Preset) => {
    noteRecent(p.id);
    onPick(p);
  };

  /** Arrow keys walk the tiles in reading order; the grid is three across. */
  const move = (e: React.KeyboardEvent) => {
    const tiles = Array.from(body.current?.querySelectorAll<HTMLButtonElement>('.picker-tile') ?? []);
    const i = tiles.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? 3 : e.key === 'ArrowUp' ? -3 : 0;
    if (!step) return;
    e.preventDefault();
    if (i < 0) return tiles[0]?.focus();
    const next = i + step;
    if (next < 0) return (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus();
    tiles[Math.min(tiles.length - 1, next)]?.focus();
  };

  const tile = (p: Preset, key: string) => (
    <button key={key} type="button" className="library-tile picker-tile" title={presetLabel(p, lang)} onClick={() => pick(p)}>
      <PresetFace preset={p} theme={theme} />
    </button>
  );

  return (
    <div
      className="node-picker" role="dialog" aria-label={title}
      onKeyDown={(e) => {
        // Keys here belong to the picker: the canvas must not nudge or delete the selection meanwhile.
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        } else if ((e.target as HTMLElement).tagName !== 'INPUT' || e.key === 'ArrowDown') move(e);
      }}
    >
      <div className="node-picker-head">
        {showBack && <IconButton size="sm" icon="arrow-left" label={tr('picker.back')} onClick={onBack} />}
        <span className="node-picker-title">{title}</span>
      </div>
      <input
        className="icon-search" autoFocus={autoFocus} placeholder={tr('picker.search')} aria-label={tr('picker.search')} value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && first) {
            e.preventDefault();
            pick(first);
          }
        }}
      />
      <div className="node-picker-body" ref={body}>
        {recent.length > 0 && (
          <section>
            <h4 className="node-picker-cat">{tr('picker.recent')}</h4>
            <div className="library-grid">{recent.map((p) => tile(p, `recent-${p.id}`))}</div>
          </section>
        )}
        {cats.map((c) => (
          <section key={c.id}>
            <h4 className="node-picker-cat">{categoryLabel(c, lang)}</h4>
            <div className="library-grid">{c.items.map((p) => tile(p, p.id))}</div>
          </section>
        ))}
        {!cats.length && <p className="hint">{tr('library.noMatch', { q })}</p>}
      </div>
      <p className="hint node-picker-hint">{tr('picker.hint')}</p>
    </div>
  );
}
