import { IconButton, SearchInput, Tabs, toast } from '@xdev-asia/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { dropPresetAt } from '../editor/Canvas';
import { useLang, useT } from '../i18n';
import { CATEGORIES, categoryLabel, presetLabel, searchCategories, useLibrary, type Preset } from '../library';
import { addPreset, useStore } from '../store';
import { THEMES, type Theme } from '../themes';
import { LayersPanel } from './LayersPanel';
import { FilesPanel } from './FilesPanel';
import { PresetFace } from './PresetFace';

/** Drop a preset at the centre of the view; repeated adds are nudged so they do not stack exactly. */
export function addAtCenter(preset: Preset) {
  const st = useStore.getState();
  const at = { x: (st.viewport.w / 2 - st.view.x) / st.view.zoom, y: (st.viewport.h / 2 - st.view.y) / st.view.zoom };
  const taken = st.scene.nodes.filter((n) => Math.abs(n.x + n.w / 2 - at.x) < 40 && Math.abs(n.y + n.h / 2 - at.y) < 40).length;
  const r = addPreset(st.scene, preset, { x: at.x + taken * 24, y: at.y + taken * 24 });
  st.apply(() => r.scene);
  st.select([r.id]);
}

/** Left column, as in Figma: Layers (with pages) and Assets (the node library). */
export function LeftSidebar() {
  const tr = useT();
  const [tab, setTab] = useState<'files' | 'layers' | 'assets'>(() => (new URLSearchParams(location.search).get('embed') ? 'files' : 'assets'));
  // In a narrow window (a VS Code editor beside the side bar) the canvas needs the room more.
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 1100);
  // "Diagrams in the cloud" in the account menu opens this tab.
  useEffect(() => {
    const show = () => {
      setCollapsed(false);
      setTab('files');
    };
    window.addEventListener('xdraw:show-files', show);
    return () => window.removeEventListener('xdraw:show-files', show);
  }, []);

  if (collapsed) {
    return (
      <nav className="library collapsed" aria-label={tr('library.title')}>
        <IconButton icon="sidebar-expand" label={tr('library.expand')} onClick={() => setCollapsed(false)} />
      </nav>
    );
  }
  return (
    <nav className="library" aria-label={tr('library.title')}>
      <div className="library-tabs">
        <Tabs
          size="sm" label={tr('library.title')} idPrefix="left" value={tab} onChange={(v) => setTab(v as 'files' | 'layers' | 'assets')}
          items={[{ id: 'files', label: tr('left.files') }, { id: 'layers', label: tr('left.layers') }, { id: 'assets', label: tr('left.assets') }]}
        />
        <IconButton icon="sidebar-collapse" size="sm" label={tr('library.collapse')} onClick={() => setCollapsed(true)} />
      </div>
      <div role="tabpanel" id="left-panel-files" aria-labelledby="left-tab-files" hidden={tab !== 'files'} className="left-pane">
        <FilesPanel />
      </div>
      <div role="tabpanel" id="left-panel-layers" aria-labelledby="left-tab-layers" hidden={tab !== 'layers'} className="left-pane">
        <LayersPanel />
      </div>
      <div role="tabpanel" id="left-panel-assets" aria-labelledby="left-tab-assets" hidden={tab !== 'assets'} className="left-pane">
        <Library />
      </div>
    </nav>
  );
}

/**
 * The node library: built-in presets by category plus the user's own templates. Click a tile to add it
 * in the middle of the view, or drag it to where it should go (into a group, too).
 */
function Library() {
  const tr = useT();
  const lang = useLang((s) => s.lang);
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const mine = useLibrary((s) => s.mine);
  const theme = THEMES[useStore((s) => s.scene.theme)];

  const sections = useMemo(
    () => searchCategories([{ id: 'mine', label: tr('library.mine'), labelEn: tr('library.mine'), items: mine }, ...CATEGORIES].filter((c) => c.items.length), query),
    [mine, query, tr],
  );
  const count = sections.reduce((n, c) => n + c.items.length, 0);

  return (
    <>
      <div className="library-head">
        <SearchInput
          size="sm" placeholder={tr('library.search')} value={query}
          labels={{ search: tr('library.searchLabel'), clear: tr('library.clear'), count: (n) => tr('library.count', { n }) }}
          count={query ? count : undefined} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')}
        />
      </div>
      <div className="library-body">
        {sections.map((c) => {
          const open = query || !closed.has(c.id);
          return (
            <section key={c.id} className="library-section">
              <button
                type="button" className="library-cat" aria-expanded={!!open}
                onClick={() => setClosed((s) => { const n = new Set(s); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })}
              >
                <span>{categoryLabel(c, lang)}</span>
                <span className="library-count">{c.items.length}</span>
              </button>
              {open && (
                <div className="library-grid">
                  {c.items.map((p) => <Tile key={p.id} preset={p} theme={theme} removable={c.id === 'mine'} />)}
                </div>
              )}
            </section>
          );
        })}
        {!sections.length && <p className="hint library-empty">{tr('library.noMatch', { q: query })}</p>}
        {!mine.length && !query && <p className="hint library-empty">{tr('library.mineHint')}</p>}
      </div>
    </>
  );
}

function Tile({ preset, theme, removable }: { preset: Preset; theme: Theme; removable: boolean }) {
  const tr = useT();
  const lang = useLang((s) => s.lang);
  const remove = useLibrary((s) => s.remove);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  const label = presetLabel(preset, lang);
  const face = <PresetFace preset={preset} theme={theme} />;

  // Pointer-based drag: works the same with a mouse, a pen or a finger, in every browser.
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { x: e.clientX, y: e.clientY, dragging: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p) return;
    if (!p.dragging && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) p.dragging = true;
    if (p.dragging) setGhost({ x: e.clientX, y: e.clientY });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const p = press.current;
    press.current = null;
    setGhost(null);
    if (!p) return;
    if (!p.dragging) addAtCenter(preset);
    else dropPresetAt(preset, e.clientX, e.clientY);
  };

  return (
    <div className="library-tile-wrap">
      <button
        type="button" className="library-tile" title={tr('library.tileHint', { name: label })}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={() => { press.current = null; setGhost(null); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            addAtCenter(preset);
          }
        }}
      >
        {face}
      </button>
      {ghost && <div className="drag-ghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden>{face}</div>}
      {removable && (
        <IconButton
          className="library-remove" icon="close" size="sm" tone="danger" label={tr('library.removeTemplate', { name: label })}
          onClick={() => { remove(preset.id); toast(tr('toast.templateRemoved', { name: label })); }}
        />
      )}
    </div>
  );
}
