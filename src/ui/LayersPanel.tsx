import { IconButton, MenuButton } from '@xdev-asia/ui';
import { useState } from 'react';
import { useT } from '../i18n';
import { iconFor, kindIcon, resolveIcon } from '../icons';
import { nodeMap, type SNode } from '../model';
import { setFlag } from '../ops';
import { patchNode, useStore } from '../store';

/** Pages, then the layers of the current page: top of the drawing order first, groups open. */
export function LayersPanel() {
  const tr = useT();
  return (
    <div className="layers">
      <Pages />
      <div className="layers-head">
        <span className="field-label">{tr('layers.title')}</span>
      </div>
      <LayerTree />
      <p className="hint layers-hint">{tr('layers.hint')}</p>
    </div>
  );
}

function Pages() {
  const tr = useT();
  const pages = useStore((s) => s.pages);
  const pageId = useStore((s) => s.pageId);
  const [renaming, setRenaming] = useState<string | null>(null);
  const st = useStore.getState();

  return (
    <section className="pages" aria-label={tr('pages.title')}>
      <div className="layers-head">
        <span className="field-label">{tr('pages.title')}</span>
        <IconButton icon="plus" size="sm" label={tr('pages.add')} onClick={() => st.addPage()} />
      </div>
      <ul className="page-list">
        {pages.map((p) => (
          <li key={p.id} className={`page-row${p.id === pageId ? ' on' : ''}`}>
            {renaming === p.id ? (
              <input
                className="row-input" autoFocus defaultValue={p.name} aria-label={tr('pages.rename')}
                onBlur={(e) => { st.renamePage(p.id, e.target.value.trim() || p.name); setRenaming(null); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <button
                type="button" className="page-name" aria-current={p.id === pageId ? 'page' : undefined}
                onClick={() => useStore.getState().switchPage(p.id)} onDoubleClick={() => setRenaming(p.id)}
              >
                {p.name}
              </button>
            )}
            <MenuButton
              variant="icon" label={tr('pages.actions', { name: p.name })} align="end"
              items={[
                { label: tr('pages.rename'), onSelect: () => setRenaming(p.id) },
                { label: tr('pages.duplicate'), onSelect: () => useStore.getState().duplicatePage(p.id) },
                { type: 'separator' },
                { label: tr('pages.delete'), danger: true, disabled: pages.length < 2, onSelect: () => useStore.getState().deletePage(p.id) },
              ]}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function LayerTree() {
  const tr = useT();
  const scene = useStore((s) => s.scene);
  const sel = useStore((s) => s.selNodes);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const byId = nodeMap(scene);
  const children = new Map<string, SNode[]>();
  for (const n of scene.nodes) {
    const key = n.parent && byId.has(n.parent) ? n.parent : '';
    children.set(key, [...(children.get(key) ?? []), n]);
  }

  // Unnamed hand-drawn shapes are listed by their shape, as Figma lists "Rectangle" and "Ellipse".
  const name = (n: SNode) => n.label.trim() || (n.shape && n.icon === 'none' ? tr(`shape.${n.shape}` as never) : tr(`kind.${n.kind}` as never));

  const rows: { n: SNode; depth: number }[] = [];
  const walk = (parent: string, depth: number) => {
    // Top of the drawing order first, as in Figma.
    for (const n of [...(children.get(parent) ?? [])].reverse()) {
      rows.push({ n, depth });
      if (n.kind === 'group' && !closed.has(n.id)) walk(n.id, depth + 1);
    }
  };
  walk('', 0);

  if (!rows.length) return <p className="hint layers-empty">{tr('layers.empty')}</p>;

  const click = (e: React.MouseEvent, id: string) => {
    const st = useStore.getState();
    if (e.shiftKey || e.ctrlKey || e.metaKey) st.select(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id], st.selEdges);
    else st.select([id]);
  };

  return (
    <ul className="layer-list" role="tree" aria-label={tr('layers.title')}>
      {rows.map(({ n, depth }) => {
        const G = n.kind === 'group' ? iconFor(n) ?? resolveIcon('x-group') ?? resolveIcon('boxes') : iconFor(n) ?? resolveIcon(kindIcon(n.kind));
        const isGroup = n.kind === 'group';
        return (
          <li
            key={n.id} role="treeitem" aria-selected={sel.includes(n.id)} aria-expanded={isGroup ? !closed.has(n.id) : undefined}
            className={`layer-row${sel.includes(n.id) ? ' on' : ''}${n.hidden ? ' is-hidden' : ''}`}
            style={{ paddingLeft: 6 + depth * 14 }}
          >
            {isGroup ? (
              <button
                type="button" className="layer-twisty" aria-label={closed.has(n.id) ? tr('layers.expand') : tr('layers.collapse')}
                onClick={() => setClosed((s) => { const x = new Set(s); x.has(n.id) ? x.delete(n.id) : x.add(n.id); return x; })}
              >
                {closed.has(n.id) ? '▸' : '▾'}
              </button>
            ) : (
              <span className="layer-twisty" aria-hidden />
            )}
            <span className="layer-icon" aria-hidden>{G ? <G size={14} strokeWidth={1.75} /> : null}</span>
            {renaming === n.id ? (
              <input
                className="row-input" autoFocus defaultValue={n.label} aria-label={tr('layers.rename')}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v !== n.label) useStore.getState().apply((s) => patchNode(s, n.id, { label: v }, true));
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <button type="button" className="layer-name" onClick={(e) => click(e, n.id)} onDoubleClick={() => setRenaming(n.id)}>
                {name(n)}
              </button>
            )}
            <span className="layer-flags">
              <IconButton
                size="sm" icon={n.locked ? 'lock' : 'unlock'} label={n.locked ? tr('menu.unlock') : tr('menu.lock')}
                className={n.locked ? 'flag-on' : 'flag-off'}
                onClick={() => useStore.getState().apply((s) => setFlag(s, [n.id], 'locked', !n.locked))}
              />
              <IconButton
                size="sm" icon={n.hidden ? 'eye-off' : 'eye'} label={n.hidden ? tr('menu.show') : tr('menu.hide')}
                className={n.hidden ? 'flag-on' : 'flag-off'}
                onClick={() => useStore.getState().apply((s) => setFlag(s, [n.id], 'hidden', !n.hidden))}
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
