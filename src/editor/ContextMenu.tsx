import { Menu, type MenuEntry } from '@xdev-asia/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { layoutScene } from '../layout';
import type { Preset } from '../library';
import type { Pt } from '../model';
import { useStore } from '../store';
import { actions } from './actions';
import { addConnected, addPresetAt } from './Canvas';
import { NodePicker } from './NodePicker';

/** What the "Add node" panel adds to: a spot on the canvas (or in a group), or a node it connects from. */
type AddTarget = { at: Pt; title: string } | { from: string; title: string };

const PICKER_W = 320;
const GAP = 4;

/**
 * Right-click menu at a point in the canvas, acting on the selection (or on the canvas when empty). "Add node…" is a
 * submenu: hovering it (or →, or a click) opens the node picker beside the menu; Tab on a node opens the picker alone.
 */
export function ContextMenu({ x, y, at, startAdding, onClose }: { x: number; y: number; at: Pt; startAdding?: boolean; onClose: () => void }) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  // Choosing "Add node…" opens the picker instead of closing the menu.
  const stay = useRef(false);
  const st = useStore.getState();
  const nodes = st.scene.nodes.filter((n) => st.selNodes.includes(n.id));
  const any = nodes.length + st.selEdges.length > 0;
  const one = nodes.length === 1 && !st.selEdges.length ? nodes[0] : null;
  const connectTitle = (n: NonNullable<typeof one>) => tr('picker.titleConnected', { name: n.label.slice(0, 24) || tr(`kind.${n.kind}` as never) });
  // Tab on a node opens straight on the picker, with no menu (standalone); from the menu it is a flyout.
  const [adding, setAdding] = useState<AddTarget | null>(() => (startAdding && one ? { from: one.id, title: connectTitle(one) } : null));
  const [flyout, setFlyout] = useState(false);
  const [anchor, setAnchor] = useState(0);
  const [flyTop, setFlyTop] = useState(0);
  const [focusPicker, setFocusPicker] = useState(!!startAdding);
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
    return () => {
      window.removeEventListener('pointerdown', close, true);
      clearTimeout(hoverTimer.current);
    };
  }, [onClose]);

  // One node: add the next one after it, joined by an arrow. One group: add inside it, where the click was.
  const target: AddTarget | null = !any
    ? { at, title: tr('picker.title') }
    : !one
      ? null
      : one.kind === 'group'
        ? { at, title: tr('picker.title') }
        : one.kind !== 'text'
          ? { from: one.id, title: connectTitle(one) }
          : null;
  const addLabel = !any ? tr('menu.addNode') : one?.kind === 'group' ? tr('menu.addInGroup') : tr('menu.addConnected');

  const addItem = () =>
    [...(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])].find((el) => el.querySelector('.x-menu-label')?.textContent === addLabel) ?? null;

  /** Open the picker beside the "Add node" item; `focus` puts the keyboard in its search (a click, →). */
  const openFlyout = (focus: boolean) => {
    if (!target) return;
    const item = addItem();
    const menu = menuRef.current?.getBoundingClientRect();
    setAnchor(item && menu ? item.getBoundingClientRect().top - menu.top : 0);
    setFlyout(true);
    setFocusPicker(focus);
    setAdding(target);
  };
  const closeFlyout = (refocus: boolean) => {
    setAdding(null);
    setFlyout(false);
    if (refocus) requestAnimationFrame(() => addItem()?.focus());
  };

  const fromMenu = () => {
    // The menu reports the choice twice (onAction, then onClose); both must be let through without closing.
    stay.current = true;
    setTimeout(() => (stay.current = false));
    openFlyout(true);
  };
  const done = () => {
    if (!stay.current) onClose();
  };

  const addEntry: MenuEntry | null = target
    ? { label: addLabel, submenu: true, chord: any && one?.kind !== 'group' ? 'Tab' : undefined, onSelect: fromMenu }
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
        addEntry!,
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

  // Keep the menu (or the standalone picker) inside the canvas.
  const wrap = ref.current?.parentElement?.getBoundingClientRect();
  const standalone = !!adding && !flyout;
  const width = standalone ? PICKER_W : 260;
  const height = standalone ? 460 : any ? 460 : 200;
  const left = Math.max(8, Math.min(x, (wrap?.width ?? 9999) - width - 8));
  const top = Math.max(8, Math.min(y, (wrap?.height ?? 9999) - height - 8));
  // The flyout opens to the right, or to the left when the canvas has no room there.
  const menuW = menuRef.current?.offsetWidth ?? 260;
  const flyLeft = !!wrap && left + menuW + GAP + PICKER_W > wrap.width - 8 && left - GAP - PICKER_W >= 8;

  // Lined up with the item, then moved up as far as needed to stay inside the canvas.
  useLayoutEffect(() => {
    if (!flyout || !adding) return;
    const h = flyRef.current?.offsetHeight ?? 460;
    const room = (wrap?.height ?? 9999) - 8 - top;
    const next = Math.max(8 - top, Math.min(anchor - 8, room - h));
    if (next !== flyTop) setFlyTop(next);
  });

  const onPick = (p: Preset) => {
    if (!adding) return;
    onClose();
    if ('from' in adding) addConnected(p, adding.from);
    else addPresetAt(p, adding.at, true);
  };

  return (
    <div
      ref={ref} className="context-menu" style={{ left, top }} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        // Arrow keys walk the menu; without this the canvas would also nudge the selection.
        e.stopPropagation();
        // → on "Add node…" opens its submenu, as in any menu.
        if (e.key === 'ArrowRight' && !adding && document.activeElement === addItem()) {
          e.preventDefault();
          openFlyout(true);
        }
      }}
      // Hover intent: the submenu opens after a short rest on its item and closes after a rest on another one;
      // passing over other items on the way to it does not close it.
      onPointerOver={(e) => {
        if (!target || standalone) return;
        const item = (e.target as Element).closest('[role^="menuitem"]');
        if (!item || !menuRef.current?.contains(item)) return;
        const onAdd = item.querySelector('.x-menu-label')?.textContent === addLabel;
        clearTimeout(hoverTimer.current);
        if (onAdd && !adding) hoverTimer.current = window.setTimeout(() => openFlyout(false), 120);
        else if (!onAdd && adding) hoverTimer.current = window.setTimeout(() => closeFlyout(false), 280);
      }}
    >
      {!standalone && (
        <div ref={menuRef}>
          <Menu items={items} label={tr('menu.label')} onClose={done} onAction={done} />
        </div>
      )}
      {adding && (
        <div
          ref={flyRef} className={flyout ? `context-flyout${flyLeft ? ' left' : ''}` : undefined} style={flyout ? { top: flyTop } : undefined}
          onPointerEnter={() => {
            clearTimeout(hoverTimer.current);
            // Reaching the panel with the mouse puts the keyboard in its search, ready to type.
            if (flyout && !flyRef.current?.contains(document.activeElement)) flyRef.current?.querySelector<HTMLInputElement>('.icon-search')?.focus();
          }}
        >
          <NodePicker
            key={flyout ? 'fly' : 'alone'}
            title={adding.title}
            autoFocus={focusPicker}
            showBack={!flyout}
            onBack={() => setAdding(null)}
            onClose={flyout ? () => closeFlyout(true) : onClose}
            onPick={onPick}
          />
        </div>
      )}
    </div>
  );
}
