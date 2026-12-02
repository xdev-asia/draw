import { Menu, type MenuEntry } from '@xdev-asia/ui';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { layoutScene } from '../layout';
import type { Pt } from '../model';
import { useStore } from '../store';
import { actions } from './actions';
import { addConnected, addPresetAt } from './Canvas';
import { NodePicker } from './NodePicker';

/** What the "Add node" panel adds to: a spot on the canvas (or in a group), or a node it connects from. */
type AddTarget = { at: Pt; title: string } | { from: string; title: string };

/** Right-click menu at a point in the canvas, acting on the selection (or on the canvas when empty). */
export function ContextMenu({ x, y, at, startAdding, onClose }: { x: number; y: number; at: Pt; startAdding?: boolean; onClose: () => void }) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  // Choosing "Add node…" swaps the menu for the picker instead of closing it.
  const stay = useRef(false);
  const st = useStore.getState();
  const nodes = st.scene.nodes.filter((n) => st.selNodes.includes(n.id));
  const any = nodes.length + st.selEdges.length > 0;
  const one = nodes.length === 1 && !st.selEdges.length ? nodes[0] : null;
  const connectTitle = (n: NonNullable<typeof one>) => tr('picker.titleConnected', { name: n.label.slice(0, 24) || tr(`kind.${n.kind}` as never) });
  // Tab on a node opens straight on the picker.
  const [adding, setAdding] = useState<AddTarget | null>(() => (startAdding && one ? { from: one.id, title: connectTitle(one) } : null));
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const k = (s: string) => (mac ? s.replace('Ctrl+', '⌘').replace('Shift+', '⇧').replace('Alt+', '⌥') : s);

  useEffect(() => {
    // The right-click's own mousedown hands focus back to the page after the menu has mounted and focused
    // its first item; take it back, or arrow keys would go to the canvas and nudge the selection.
    const id = requestAnimationFrame(() => {
      if (ref.current && !ref.current.contains(document.activeElement)) {
        ref.current.querySelector<HTMLElement>('.icon-search, [role^="menuitem"]:not([aria-disabled="true"])')?.focus();
      }
    });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [onClose]);

  const openPicker = (target: AddTarget) => () => {
    // The menu reports the choice twice (onAction, then onClose); both must be let through without closing.
    stay.current = true;
    setTimeout(() => (stay.current = false));
    setAdding(target);
  };
  const done = () => {
    if (!stay.current) onClose();
  };

  // One node: add the next one after it, joined by an arrow. One group: add inside it, where the click was.
  const addEntry: MenuEntry | null = !one
    ? null
    : one.kind === 'group'
      ? { label: tr('menu.addInGroup'), submenu: true, onSelect: openPicker({ at, title: tr('picker.title') }) }
      : one.kind !== 'text'
        ? { label: tr('menu.addConnected'), submenu: true, chord: 'Tab', onSelect: openPicker({ from: one.id, title: connectTitle(one) }) }
        : null;

  const items: MenuEntry[] = any
    ? [
        ...(addEntry ? [addEntry, { type: 'separator' } as MenuEntry] : []),
        { label: tr('menu.copy'), chord: k('Ctrl+C'), onSelect: actions.copy },
        { label: tr('menu.cut'), chord: k('Ctrl+X'), onSelect: actions.cut },
        { label: tr('menu.paste'), chord: k('Ctrl+V'), onSelect: () => actions.paste(at) },
        { label: tr('menu.duplicate'), chord: k('Ctrl+D'), onSelect: actions.duplicate },
        { type: 'separator' },
        { type: 'group', label: tr('menu.arrange') },
        { label: tr('menu.front'), chord: k('Ctrl+Shift+]'), disabled: !nodes.length, onSelect: () => actions.z('front') },
        { label: tr('menu.back'), chord: k('Ctrl+Shift+['), disabled: !nodes.length, onSelect: () => actions.z('back') },
        { label: tr('menu.group'), chord: k('Ctrl+G'), disabled: !nodes.length, onSelect: actions.group },
        { label: tr('menu.ungroup'), chord: k('Ctrl+Shift+G'), disabled: !nodes.some((n) => n.kind === 'group'), onSelect: actions.ungroup },
        { type: 'separator' },
        { label: nodes.every((n) => n.locked) && nodes.length ? tr('menu.unlock') : tr('menu.lock'), chord: k('Ctrl+Shift+L'), disabled: !nodes.length, onSelect: actions.toggleLock },
        { label: tr('menu.hide'), chord: k('Ctrl+Shift+H'), disabled: !nodes.length, onSelect: actions.toggleHide },
        { label: tr('menu.saveTemplate'), disabled: nodes.length !== 1, onSelect: actions.saveTemplate },
        { type: 'separator' },
        { label: tr('menu.delete'), chord: 'Del', danger: true, onSelect: actions.remove },
      ]
    : [
        { label: tr('menu.addNode'), submenu: true, onSelect: openPicker({ at, title: tr('picker.title') }) },
        { type: 'separator' },
        { label: tr('menu.paste'), chord: k('Ctrl+V'), onSelect: () => actions.paste(at) },
        { label: tr('menu.selectAll'), chord: k('Ctrl+A'), onSelect: actions.selectAll },
        { type: 'separator' },
        {
          label: tr('menu.autoLayout'),
          onSelect: async () => {
            const s = useStore.getState();
            s.replaceScene(await layoutScene(s.scene));
            useStore.getState().fit();
          },
        },
        { label: tr('menu.fit'), chord: 'Shift+1', onSelect: () => useStore.getState().fit() },
      ];

  // Keep the menu (or the taller picker) inside the canvas.
  const wrap = ref.current?.parentElement?.getBoundingClientRect();
  const width = adding ? 320 : 260;
  const height = adding ? 460 : any ? 460 : 200;
  const left = Math.min(x, (wrap?.width ?? 9999) - width - 8);
  const top = Math.min(y, (wrap?.height ?? 9999) - height - 8);

  return (
    <div
      ref={ref} className="context-menu" style={{ left: Math.max(8, left), top: Math.max(8, top) }} onContextMenu={(e) => e.preventDefault()}
      // Arrow keys walk the menu; without this the canvas would also nudge the selection.
      onKeyDown={(e) => e.stopPropagation()}
    >
      {adding ? (
        <NodePicker
          title={adding.title}
          onBack={() => setAdding(null)}
          onClose={onClose}
          onPick={(p) => {
            onClose();
            if ('from' in adding) addConnected(p, adding.from);
            else addPresetAt(p, adding.at, true);
          }}
        />
      ) : (
        <Menu items={items} label={tr('menu.label')} onClose={done} onAction={done} />
      )}
    </div>
  );
}
