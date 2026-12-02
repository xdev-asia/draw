import { toast, ZoomBar } from '@xdev-asia/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAttachments } from '../attachments';
import { drawioFromText, imageNode, readDropped } from '../files';
import { cloneInto } from '../store';
import type { Page } from '../model';
import { autoSize, edgeEnds, edgeGeometry, labelFont, rectContains, rectsIntersect, roundedPath, snap } from '../geometry';
import { t, useT } from '../i18n';
import type { Preset } from '../library';
import { depthOf, nodeMap, uid, withDescendants, type Pt, type Rect, type SNode, type Scene } from '../model';
import { boundsOf, topLevel } from '../ops';
import { SceneView } from '../render/SceneView';
import { addEdge, addPreset, dropRoutes, insertNode, patchEdge, patchNode, removeSelection, useStore, type Tool } from '../store';
import { THEMES } from '../themes';
import { actions, addText, viewCenter } from './actions';
import { ContextMenu } from './ContextMenu';
import { reveal as buildIn } from './reveal';
import { usePresent } from '../present';
import { snapToOthers, type Guide } from './guides';
import { FlowOverlay, FlowPlayer, useFlowSteps } from './FlowPlayer';
import { reached, usePlayer } from '../flow';

/** Editor chrome follows the app's tokens; none of it is part of an export. */
const UI = 'var(--accent)';
const GUIDE = 'var(--danger)';

type Corner = 'nw' | 'ne' | 'sw' | 'se';
type Drag =
  | { type: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { type: 'move'; start: Pt; ids: Set<string>; orig: Map<string, Pt>; box: Rect; moved: boolean; clicked: string; wasSelected: boolean; edges: Map<string, [Pt?, Pt?]> }
  | { type: 'resize'; id: string; corner: Corner; start: Pt; orig: Rect; moved: boolean; font: number }
  | { type: 'connect'; from: string }
  | { type: 'marquee'; start: Pt; additive: boolean }
  | { type: 'create'; tool: Tool; start: Pt }
  | { type: 'line'; arrow: boolean; start: Pt; from?: string }
  | { type: 'edgeEnd'; id: string; end: 1 | 2 }
  | { type: 'moveEdge'; id: string; start: Pt; p1: Pt; p2: Pt; moved: boolean };

const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const SHAPE_TOOLS: Tool[] = ['rect', 'ellipse', 'frame', 'note', 'text'];

/** Dark or light text, whichever reads on `hex` (relative luminance). */
function onColor(hex: string): string {
  const v = parseInt(hex.slice(1), 16);
  const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const l = 0.2126 * lin((v >> 16) & 255) + 0.7152 * lin((v >> 8) & 255) + 0.0722 * lin(v & 255);
  return l > 0.4 ? '#0b0d14' : '#ffffff';
}

/** Topmost visible, unlocked leaf under a point, optionally with a margin for the connection ports. */
function leafAt(scene: Scene, p: Pt, margin = 0, skip?: string): SNode | null {
  for (let i = scene.nodes.length - 1; i >= 0; i--) {
    const n = scene.nodes[i];
    if (n.kind === 'group' || n.hidden || n.locked || n.id === skip) continue;
    if (rectContains({ x: n.x - margin, y: n.y - margin, w: n.w + margin * 2, h: n.h + margin * 2 }, p)) return n;
  }
  return null;
}

/** Deepest visible group whose box contains the point, ignoring the given nodes. */
function groupAt(scene: Scene, p: Pt, exclude: Set<string>): SNode | null {
  const byId = nodeMap(scene);
  let best: SNode | null = null;
  let bestDepth = -1;
  for (const n of scene.nodes) {
    if (n.kind !== 'group' || n.hidden || exclude.has(n.id) || !rectContains(n, p)) continue;
    const d = depthOf(byId, n);
    if (d > bestDepth) {
      best = n;
      bestDepth = d;
    }
  }
  return best;
}

/** Snap a free line end to 45° steps around `from` (Shift). */
function angleSnap(from: Pt, to: Pt): Pt {
  const a = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * (Math.PI / 4);
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  return { x: Math.round(from.x + Math.cos(a) * d), y: Math.round(from.y + Math.sin(a) * d) };
}

/* ---------- things the rest of the app can do to the canvas ---------- */

let svgEl: SVGSVGElement | null = null;

function toWorld(clientX: number, clientY: number): Pt | null {
  if (!svgEl) return null;
  const r = svgEl.getBoundingClientRect();
  if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null;
  const v = useStore.getState().view;
  return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom };
}

/**
 * Play the build-in animation on the canvas once the current scene is on screen (after the AI drew it, when a
 * presentation opens). Resolves with how long it runs, in ms.
 */
export function revealCanvas(): Promise<number> {
  return new Promise((resolve) => {
    // Two frames: React has drawn the new scene and the view has settled.
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(buildIn(svgEl, useStore.getState().scene))));
  });
}

/** Drop a library preset at a screen point (the library's pointer drag). False when it is not over the canvas. */
export function dropPresetAt(preset: Preset, clientX: number, clientY: number): boolean {
  const at = toWorld(clientX, clientY);
  if (!at) return false;
  addPresetAt(preset, at);
  return true;
}

/** The group a new node centred on `at` joins: the deepest one there (groups nest at most two deep). */
function parentFor(scene: Scene, preset: Preset, at: Pt): string | undefined {
  const g = groupAt(scene, at, new Set());
  const depth = g ? depthOf(nodeMap(scene), g) : -1;
  return g && (preset.kind === 'group' ? depth < 1 : depth < 2) ? g.id : undefined;
}

/** Add a preset centred on a canvas point; `edit` opens its name for typing (the right-click menu). */
export function addPresetAt(preset: Preset, at: Pt, edit = false): string {
  const st = useStore.getState();
  const r = addPreset(st.scene, preset, at, parentFor(st.scene, preset, at));
  st.apply(() => r.scene);
  st.select([r.id]);
  if (edit) st.setEditing({ kind: 'node', id: r.id });
  return r.id;
}

/**
 * Add a preset after `fromId` in the page's reading direction, joined to it by an arrow. It goes in the first
 * free spot beside the earlier ones, so adding three in a row fans them out instead of stacking them.
 */
export function addConnected(preset: Preset, fromId: string): string | null {
  const st = useStore.getState();
  const src = st.scene.nodes.find((n) => n.id === fromId);
  if (!src) return null;
  const probe = addPreset(st.scene, preset, { x: 0, y: 0 });
  const size = probe.scene.nodes.find((n) => n.id === probe.id)!;
  const down = st.scene.direction === 'DOWN';
  const GAP = 96;
  const M = 20;
  const others = st.scene.nodes.filter((m) => m.kind !== 'group' && !m.hidden);
  const free = (c: Pt) =>
    others.every((m) => c.x + size.w / 2 + M <= m.x || c.x - size.w / 2 - M >= m.x + m.w || c.y + size.h / 2 + M <= m.y || c.y - size.h / 2 - M >= m.y + m.h);
  const start: Pt = down
    ? { x: src.x + src.w / 2, y: src.y + src.h + GAP + size.h / 2 }
    : { x: src.x + src.w + GAP + size.w / 2, y: src.y + src.h / 2 };
  let at = start;
  // Look along the cross axis, alternating sides and moving out a step at a time.
  for (let i = 1; i < 120 && !free(at); i++) {
    const d = Math.ceil(i / 2) * 16 * (i % 2 ? 1 : -1);
    at = down ? { x: start.x + d, y: start.y } : { x: start.x, y: start.y + d };
  }
  const r = addPreset(st.scene, preset, at, parentFor(st.scene, preset, at));
  const e = addEdge(r.scene, fromId, r.id);
  st.apply(() => e.scene);
  st.select([r.id]);
  reveal(e.scene.nodes.find((n) => n.id === r.id)!);
  st.setEditing({ kind: 'node', id: r.id });
  return r.id;
}

/** Pan just enough to bring a box into view. */
function reveal(b: Rect) {
  const st = useStore.getState();
  const { view: v, viewport: vp } = st;
  const M = 48;
  const x0 = b.x * v.zoom + v.x;
  const y0 = b.y * v.zoom + v.y;
  const x1 = (b.x + b.w) * v.zoom + v.x;
  const y1 = (b.y + b.h) * v.zoom + v.y;
  const dx = x1 > vp.w - M ? vp.w - M - x1 : x0 < M ? M - x0 : 0;
  const dy = y1 > vp.h - M ? vp.h - M - y1 : y0 < M ? M - y0 : 0;
  if (dx || dy) st.setView({ ...v, x: v.x + dx, y: v.y + dy });
}

/** Bring files into the document: diagrams become pages, images become image nodes, PDFs go to the AI. */
export async function importFiles(files: File[], at: Pt = viewCenter()) {
  for (const file of files) {
    try {
      const d = await readDropped(file);
      const st = useStore.getState();
      if (d.type === 'pages') {
        const synced = st.doc().pages;
        useStore.setState({ pages: [...synced, ...d.pages] });
        useStore.getState().switchPage(d.pages[0].id);
        toast(t('toast.importedPages', { n: d.pages.length, name: file.name }), { tone: 'ok' });
      } else if (d.type === 'image') {
        const r = insertNode(st.scene, imageNode(d.image, at, d.name));
        st.apply(() => r.scene);
        st.select([r.id]);
        const url = d.image.dataUrl;
        toast(t('toast.imageAdded'), {
          description: t('toast.imageAddedHint'),
          action: { label: t('ai.reviewImage'), onClick: () => useAttachments.getState().add([{ name: d.name, dataUrl: url }], true) },
          duration: 8000,
        });
      } else {
        useAttachments.getState().add(d.pages.map((dataUrl, i) => ({ name: `${d.name} · ${i + 1}`, dataUrl })), true);
        toast(t('toast.pdfAttached', { n: d.pages.length }), { tone: 'ok' });
      }
    } catch (err) {
      toast(t('toast.importFailed', { name: file.name }), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    }
  }
}

/** Put the first page of an imported diagram onto the current page, centred on `at` (a paste from draw.io). */
export function insertPage(page: Page, at: Pt) {
  const st = useStore.getState();
  const nodes = page.scene.nodes;
  if (!nodes.length) return;
  const x0 = Math.min(...nodes.map((n) => n.x));
  const y0 = Math.min(...nodes.map((n) => n.y));
  const x1 = Math.max(...nodes.map((n) => n.x + n.w));
  const y1 = Math.max(...nodes.map((n) => n.y + n.h));
  const r = cloneInto(st.scene, { nodes, edges: page.scene.edges }, Math.round(at.x - (x0 + x1) / 2), Math.round(at.y - (y0 + y1) / 2));
  st.apply(() => r.scene);
  st.select(r.ids, r.edgeIds);
}

/** Paste text: our own copy, a diagram copied in draw.io, or plain words as a text box. */
export async function pasteText(text: string, at: Pt) {
  const pages = text && /mxGraphModel|mxfile|^%3C|^[A-Za-z0-9+/=\s]{60,}$/.test(text.trim()) ? await drawioFromText(text).catch(() => null) : null;
  if (pages?.length) {
    insertPage(pages[0], at);
    toast(t('toast.drawioPasted', { n: pages[0].scene.nodes.length }), { tone: 'ok' });
    return;
  }
  actions.paste(at, text);
}

export function zoomAround(factor: number) {
  const st = useStore.getState();
  const v = st.view;
  const zoom = Math.min(8, Math.max(0.05, v.zoom * factor));
  const cx = st.viewport.w / 2;
  const cy = st.viewport.h / 2;
  const k = zoom / v.zoom;
  st.setView({ zoom, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k });
}

const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'hand', f: 'frame', r: 'rect', o: 'ellipse', l: 'line', t: 'text', n: 'note' };

export function Canvas() {
  const tr = useT();
  const scene = useStore((s) => s.scene);
  const view = useStore((s) => s.view);
  const selNodes = useStore((s) => s.selNodes);
  const selEdges = useStore((s) => s.selEdges);
  const editing = useStore((s) => s.editing);
  const tool = useStore((s) => s.tool);
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const space = useRef(false);
  const lastPointer = useRef<Pt | null>(null);
  const [panning, setPanning] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [ghost, setGhost] = useState<{ line?: [Pt, Pt]; target?: string; box?: Rect; ellipse?: boolean; guides?: Guide[] } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; at: Pt; add?: boolean } | null>(null);
  const [fileOver, setFileOver] = useState(false);

  const theme = THEMES[scene.theme];
  const byId = nodeMap(scene);
  const z = view.zoom;
  // While a flow plays, the part it has reached stays lit and the rest steps back.
  const playerOpen = usePlayer((s) => s.open);
  const playerStep = usePlayer((s) => s.step);
  const { steps: flowSteps } = useFlowSteps(scene);
  const lit = playerOpen ? reached(scene, flowSteps, playerStep) : undefined;
  // Presenting: a spotlight on the current step, and the canvas is for looking (pan and zoom), not editing.
  const presenting = usePresent((s) => s.on);
  const curEdge = presenting && playerOpen ? scene.edges.find((e) => e.id === flowSteps[playerStep]?.edge) : undefined;
  const focus = curEdge ? { nodes: new Set([curEdge.from, curEdge.to].filter(Boolean) as string[]), edges: new Set([curEdge.id]) } : undefined;

  const world = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = useStore.getState().view;
    return { x: (e.clientX - r.left - v.x) / v.zoom, y: (e.clientY - r.top - v.y) / v.zoom };
  };

  /* ---------- viewport size, first fit, wheel ---------- */

  useLayoutEffect(() => {
    svgEl = svgRef.current;
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => useStore.getState().setViewport(el.clientWidth, el.clientHeight));
    ro.observe(el);
    useStore.getState().setViewport(el.clientWidth, el.clientHeight);
    useStore.getState().fit();
    return () => {
      ro.disconnect();
      svgEl = null;
    };
  }, []);

  useEffect(() => {
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const st = useStore.getState();
      const v = st.view;
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const px = e.clientX - r.left;
        const py = e.clientY - r.top;
        const zoom = Math.min(8, Math.max(0.05, v.zoom * Math.exp(-e.deltaY * 0.0022)));
        const k = zoom / v.zoom;
        st.setView({ zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
      } else {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        st.setView({ ...v, x: v.x - dx, y: v.y - dy });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  /* ---------- keyboard and clipboard ---------- */

  useEffect(() => {
    // Keys typed into a field, or pressed inside a dialog or a menu, are not editor shortcuts.
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable ||
        !!target.closest('[role="dialog"], [role="alertdialog"], dialog, .context-menu'));

    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const st = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      // Shift+P: present (or stop presenting). While presenting, the editor's shortcuts are off.
      if (e.shiftKey && !mod && !e.altKey && key === 'p') {
        e.preventDefault();
        const pr = usePresent.getState();
        return pr.on ? pr.exit() : pr.enter(usePlayer.getState().flowId);
      }
      if (usePresent.getState().on) return;
      if (e.code === 'Space') {
        space.current = true;
        setPanning(true);
        e.preventDefault();
        return;
      }
      if (mod) {
        const run = (fn: () => void) => {
          e.preventDefault();
          fn();
        };
        if (key === 's') return run(() => (e.shiftKey ? actions.saveAs() : actions.save()));
        if (key === 'z') return run(() => (e.shiftKey ? st.redo() : st.undo()));
        if (key === 'y') return run(st.redo);
        if (key === 'a') return run(actions.selectAll);
        if (key === 'c') return run(actions.copy);
        if (key === 'x') return run(actions.cut);
        if (key === 'd') return run(actions.duplicate);
        if (key === 'g') return run(e.shiftKey ? actions.ungroup : actions.group);
        if (key === '0') return run(() => st.setView({ ...st.view, zoom: 1 }));
        if (e.shiftKey && key === 'h') return run(actions.toggleHide);
        if (e.shiftKey && key === 'l') return run(actions.toggleLock);
        if (key === ']') return run(() => actions.z(e.shiftKey ? 'front' : 'forward'));
        if (key === '[') return run(() => actions.z(e.shiftKey ? 'back' : 'backward'));
        return; // Ctrl+V comes through the paste event below.
      }
      if (e.altKey) {
        const map: Record<string, Parameters<typeof actions.align>[0]> = { a: 'left', d: 'right', w: 'top', s: 'bottom', h: 'hcenter', v: 'vcenter' };
        if (map[key]) {
          e.preventDefault();
          return actions.align(map[key]);
        }
      }
      if (e.shiftKey && e.code === 'Digit1') return st.fit();
      if (e.shiftKey && key === 'l') return st.setTool('arrow');
      if (!e.shiftKey && key === 'p') {
        const pl = usePlayer.getState();
        return pl.open ? pl.stop() : pl.start();
      }
      if (!e.shiftKey && TOOL_KEYS[key]) return st.setTool(TOOL_KEYS[key]);
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        return actions.remove();
      }
      if (e.key === 'Escape') {
        if (st.tool !== 'select') return st.setTool('select');
        return st.select([]);
      }
      // Tab on one node: pick the next node, added after it with an arrow (as in a mind map).
      // Only while the canvas has the keyboard, so Tab still moves through the panels and fields.
      if (e.key === 'Tab' && !e.shiftKey && st.selNodes.length === 1 && !st.selEdges.length) {
        const n = st.scene.nodes.find((x) => x.id === st.selNodes[0]);
        const active = document.activeElement;
        if (n && n.kind !== 'group' && n.kind !== 'text' && (!active || active === document.body || wrapRef.current?.contains(active))) {
          e.preventDefault();
          const v = st.view;
          setMenu({ x: (n.x + n.w) * v.zoom + v.x + 12, y: n.y * v.zoom + v.y, at: { x: n.x + n.w, y: n.y }, add: true });
          return;
        }
      }
      if ((e.key === 'Enter' || e.key === 'F2') && st.selNodes.length + st.selEdges.length === 1) {
        e.preventDefault();
        return st.setEditing(st.selNodes.length ? { kind: 'node', id: st.selNodes[0] } : { kind: 'edge', id: st.selEdges[0] });
      }
      if (e.key.startsWith('Arrow') && (st.selNodes.length || st.selEdges.length)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const ids = withDescendants(st.scene, st.selNodes);
        const free = new Set(st.selEdges);
        st.apply((s) => ({
          ...s,
          nodes: s.nodes.map((n) => (ids.has(n.id) && !n.locked ? { ...n, x: n.x + dx, y: n.y + dy } : n)),
          edges: dropRoutes(s, ids).map((ed) =>
            free.has(ed.id) ? { ...ed, p1: ed.p1 && { x: ed.p1.x + dx, y: ed.p1.y + dy }, p2: ed.p2 && { x: ed.p2.x + dx, y: ed.p2.y + dy } } : ed,
          ),
        }));
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        space.current = false;
        setPanning(false);
      }
    };
    // Paste: our own copies, images (a screenshot) and plain text, wherever they come from.
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e.target)) return;
      const files = [...(e.clipboardData?.files ?? [])];
      const at = lastPointer.current ?? viewCenter();
      e.preventDefault();
      if (files.length) {
        importFiles(files, at);
        return;
      }
      pasteText(e.clipboardData?.getData('text/plain') ?? '', at);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('paste', onPaste);
    };
  }, []);

  /* ---------- pointer ---------- */

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = useStore.getState();
    const target = e.target as Element;
    (document.activeElement as HTMLElement | null)?.blur?.();
    setMenu(null);
    const w = world(e);

    // A presentation is for looking: any drag pans, nothing is selected, moved or opened by a click.
    if (usePresent.getState().on) {
      if (e.button === 0 || e.button === 1) {
        svgRef.current!.setPointerCapture(e.pointerId);
        drag.current = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: st.view.x, vy: st.view.y };
        setPanning(true);
      }
      return;
    }

    if (e.button === 1 || (e.button === 0 && (space.current || st.tool === 'hand'))) {
      svgRef.current!.setPointerCapture(e.pointerId);
      drag.current = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: st.view.x, vy: st.view.y };
      setPanning(true);
      return;
    }
    if (e.button === 2) {
      // Right click selects what is under the pointer (keeping a selection it belongs to), then the menu opens.
      const nodeEl = target.closest('[data-node-id]');
      const nodeId = nodeEl && !nodeEl.hasAttribute('data-locked') ? nodeEl.getAttribute('data-node-id') : null;
      const edgeId = target.closest('[data-edge-id]')?.getAttribute('data-edge-id');
      if (nodeId && !st.selNodes.includes(nodeId)) st.select([nodeId]);
      else if (!nodeId && edgeId && !st.selEdges.includes(edgeId)) st.select([], [edgeId]);
      else if (!nodeId && !edgeId) st.select([]);
      const r = wrapRef.current!.getBoundingClientRect();
      setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, at: w });
      return;
    }
    if (e.button !== 0) return;
    svgRef.current!.setPointerCapture(e.pointerId);

    if (SHAPE_TOOLS.includes(st.tool)) {
      drag.current = { type: 'create', tool: st.tool, start: w };
      return;
    }
    if (st.tool === 'line' || st.tool === 'arrow') {
      const from = leafAt(st.scene, w);
      drag.current = { type: 'line', arrow: st.tool === 'arrow', start: from ? center(from) : w, from: from?.id };
      return;
    }

    const handle = target.closest('[data-handle]');
    if (handle && st.selNodes.length === 1) {
      const n = st.scene.nodes.find((x) => x.id === st.selNodes[0]);
      if (n) {
        drag.current = {
          type: 'resize', id: n.id, corner: handle.getAttribute('data-handle') as Corner, start: w,
          orig: { x: n.x, y: n.y, w: n.w, h: n.h }, moved: false, font: n.fontSize ?? labelFont(n).size,
        };
      }
      return;
    }
    const end = target.closest('[data-edge-end]');
    if (end && st.selEdges.length === 1) {
      drag.current = { type: 'edgeEnd', id: st.selEdges[0], end: Number(end.getAttribute('data-edge-end')) as 1 | 2 };
      return;
    }
    const port = target.closest('[data-port]');
    if (port) {
      drag.current = { type: 'connect', from: port.getAttribute('data-port')! };
      return;
    }
    const nodeEl = target.closest('[data-node-id]');
    const nodeId = nodeEl && !nodeEl.hasAttribute('data-locked') ? nodeEl.getAttribute('data-node-id') : null;
    if (nodeId) {
      const wasSelected = st.selNodes.includes(nodeId);
      if (e.shiftKey) {
        st.select(wasSelected ? st.selNodes.filter((id) => id !== nodeId) : [...st.selNodes, nodeId], st.selEdges);
        if (wasSelected) return;
      } else if (!wasSelected) {
        st.select([nodeId]);
      }
      const now = useStore.getState();
      const units = topLevel(now.scene, now.selNodes).filter((n) => !n.locked);
      const ids = withDescendants(now.scene, units.map((n) => n.id));
      const orig = new Map<string, Pt>();
      for (const n of now.scene.nodes) if (ids.has(n.id)) orig.set(n.id, { x: n.x, y: n.y });
      // Selected free lines travel with the nodes.
      const edges = new Map<string, [Pt?, Pt?]>();
      for (const ed of now.scene.edges) if (now.selEdges.includes(ed.id)) edges.set(ed.id, [ed.from ? undefined : ed.p1, ed.to ? undefined : ed.p2]);
      drag.current = { type: 'move', start: w, ids, orig, box: units.length ? boundsOf(units) : { x: w.x, y: w.y, w: 0, h: 0 }, moved: false, clicked: nodeId, wasSelected, edges };
      return;
    }
    const edgeId = target.closest('[data-edge-id]')?.getAttribute('data-edge-id');
    if (edgeId) {
      const ed = st.scene.edges.find((x) => x.id === edgeId)!;
      st.select(e.shiftKey ? st.selNodes : [], e.shiftKey ? [...new Set([...st.selEdges, edgeId])] : [edgeId]);
      if (!ed.from && !ed.to && ed.p1 && ed.p2) drag.current = { type: 'moveEdge', id: edgeId, start: w, p1: ed.p1, p2: ed.p2, moved: false };
      return;
    }
    if (!e.shiftKey) st.select([]);
    drag.current = { type: 'marquee', start: w, additive: e.shiftKey };
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = useStore.getState();
    const d = drag.current;
    const w = world(e);
    lastPointer.current = w;

    if (!d) {
      const n = st.tool === 'select' ? leafAt(st.scene, w, 16 / st.view.zoom) : null;
      if ((n?.id ?? null) !== hover) setHover(n?.id ?? null);
      return;
    }
    if (d.type === 'pan') {
      st.setView({ ...st.view, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy });
      return;
    }
    if (d.type === 'move') {
      const rawX = w.x - d.start.x;
      const rawY = w.y - d.start.y;
      if (!d.moved) {
        if (Math.hypot(rawX, rawY) * st.view.zoom < 3) return;
        d.moved = true;
        st.snapshot();
      }
      // Smart guides against everything that is not moving; hold Ctrl to place freely.
      let dx = snap(rawX);
      let dy = snap(rawY);
      let guides: Guide[] = [];
      if (!e.ctrlKey && !e.metaKey) {
        const others = st.scene.nodes.filter((n) => !d.ids.has(n.id) && !n.hidden);
        const g = snapToOthers(d.box, rawX, rawY, others, 6 / st.view.zoom);
        if (g.guides.some((x) => x.axis === 'x')) dx = Math.round(g.dx);
        if (g.guides.some((x) => x.axis === 'y')) dy = Math.round(g.dy);
        guides = g.guides;
      }
      setGhost(guides.length ? { guides } : null);
      st.apply(
        (s) => ({
          ...s,
          nodes: s.nodes.map((n) => {
            const o = d.orig.get(n.id);
            return o ? { ...n, x: o.x + dx, y: o.y + dy } : n;
          }),
          edges: dropRoutes(s, d.ids).map((ed) => {
            const o = d.edges.get(ed.id);
            if (!o) return ed;
            return { ...ed, p1: o[0] ? { x: o[0].x + dx, y: o[0].y + dy } : ed.p1, p2: o[1] ? { x: o[1].x + dx, y: o[1].y + dy } : ed.p2 };
          }),
        }),
        false,
      );
      return;
    }
    if (d.type === 'resize') {
      const dx = w.x - d.start.x;
      const dy = w.y - d.start.y;
      if (!d.moved) {
        if (!dx && !dy) return;
        d.moved = true;
        st.snapshot();
      }
      const o = d.orig;
      const node = st.scene.nodes.find((n) => n.id === d.id)!;
      let nw = d.corner.includes('e') ? o.w + dx : o.w - dx;
      let nh = d.corner.includes('s') ? o.h + dy : o.h - dy;
      // Images keep their proportions (Shift frees them); Shift keeps them for everything else.
      if ((node.kind === 'image') !== e.shiftKey) {
        const k = Math.max(nw / o.w, nh / o.h);
        nw = o.w * k;
        nh = o.h * k;
      }
      nw = Math.max(node.kind === 'text' ? 16 : 32, snap(nw));
      nh = Math.max(16, snap(nh));
      if (node.kind === 'text') {
        // Text scales: the corner sets the font size, the box follows the words.
        const fontSize = Math.max(8, Math.min(200, Math.round((d.font * nh) / o.h)));
        const sized = autoSize({ ...node, fontSize, w: 0 });
        nw = sized.w;
        nh = sized.h;
        st.apply((s) => ({ ...s, nodes: s.nodes.map((n) => (n.id === d.id ? { ...n, fontSize, w: nw, h: nh, x: d.corner.includes('w') ? o.x + o.w - nw : o.x, y: d.corner.includes('n') ? o.y + o.h - nh : o.y } : n)) }), false);
        return;
      }
      const x = d.corner.includes('w') ? o.x + o.w - nw : o.x;
      const y = d.corner.includes('n') ? o.y + o.h - nh : o.y;
      st.apply((s) => ({ ...s, nodes: s.nodes.map((n) => (n.id === d.id ? { ...n, x, y, w: nw, h: nh } : n)), edges: dropRoutes(s, new Set([d.id])) }), false);
      return;
    }
    if (d.type === 'connect') {
      const from = st.scene.nodes.find((n) => n.id === d.from);
      if (!from) return;
      const over = leafAt(st.scene, w, 0, d.from);
      setGhost({ line: [center(from), w], target: over?.id });
      return;
    }
    if (d.type === 'line') {
      const over = leafAt(st.scene, w, 0, d.from);
      const end = over ? center(over) : e.shiftKey ? angleSnap(d.start, w) : w;
      setGhost({ line: [d.start, end], target: over?.id });
      return;
    }
    if (d.type === 'edgeEnd') {
      const ed = st.scene.edges.find((x) => x.id === d.id);
      if (!ed) return;
      const ends = edgeEnds(ed, nodeMap(st.scene), st.scene.direction);
      if (!ends) return;
      const other = d.end === 1 ? ends[1] : ends[0];
      const over = leafAt(st.scene, w, 0, d.end === 1 ? ed.to : ed.from);
      setGhost({ line: [other, over ? center(over) : w], target: over?.id });
      return;
    }
    if (d.type === 'moveEdge') {
      const dx = snap(w.x - d.start.x);
      const dy = snap(w.y - d.start.y);
      if (!d.moved) {
        if (!dx && !dy) return;
        d.moved = true;
        st.snapshot();
      }
      st.apply((s) => patchEdge(s, d.id, { p1: { x: d.p1.x + dx, y: d.p1.y + dy }, p2: { x: d.p2.x + dx, y: d.p2.y + dy } }), false);
      return;
    }
    if (d.type === 'create') {
      setGhost({ box: dragBox(d.start, w, e.shiftKey), ellipse: d.tool === 'ellipse' });
      return;
    }
    if (d.type === 'marquee') {
      setGhost({ box: { x: Math.min(d.start.x, w.x), y: Math.min(d.start.y, w.y), w: Math.abs(w.x - d.start.x), h: Math.abs(w.y - d.start.y) } });
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = useStore.getState();
    const d = drag.current;
    drag.current = null;
    setGhost(null);
    if (svgRef.current!.hasPointerCapture(e.pointerId)) svgRef.current!.releasePointerCapture(e.pointerId);
    if (!d) return;
    const w = world(e);

    if (d.type === 'pan') {
      setPanning(space.current);
      return;
    }
    if (d.type === 'move') {
      if (!d.moved) {
        // A plain click on one of several selected nodes narrows the selection to it.
        if (d.wasSelected && !e.shiftKey && st.selNodes.length > 1) st.select([d.clicked]);
        return;
      }
      // Dropping a node inside a group makes it a member; dragging it out removes it.
      st.apply((s) => {
        const byNow = nodeMap(s);
        return {
          ...s,
          nodes: s.nodes.map((n) => {
            if (!d.ids.has(n.id) || (n.parent && d.ids.has(n.parent))) return n;
            const grp = groupAt(s, center(n), withDescendants(s, [n.id]));
            const parent = grp && depthOf(byNow, grp) < (n.kind === 'group' ? 1 : 2) ? grp.id : undefined;
            return parent === n.parent ? n : { ...n, parent };
          }),
        };
      }, false);
      return;
    }
    if (d.type === 'connect') {
      const over = leafAt(st.scene, w, 0, d.from);
      if (!over) return;
      const r = addEdge(st.scene, d.from, over.id);
      if (r.scene !== st.scene) st.apply(() => r.scene);
      if (r.id) st.select([], [r.id]);
      return;
    }
    if (d.type === 'line') {
      const over = leafAt(st.scene, w, 0, d.from);
      const endPt = over ? undefined : e.shiftKey ? angleSnap(d.start, w) : w;
      if (!over && Math.hypot(w.x - d.start.x, w.y - d.start.y) * st.view.zoom < 6) {
        st.setTool('select');
        return;
      }
      const id = uid('e');
      st.apply((s) => ({
        ...s,
        edges: [...s.edges, {
          id, from: d.from, to: over?.id, p1: d.from ? undefined : d.start, p2: endPt,
          arrow: d.arrow ? undefined : 'none',
        }],
      }));
      st.select([], [id]);
      st.setTool('select');
      return;
    }
    if (d.type === 'edgeEnd') {
      const ed = st.scene.edges.find((x) => x.id === d.id);
      if (!ed) return;
      const keep = d.end === 1 ? ed.to : ed.from;
      const over = leafAt(st.scene, w, 0, keep);
      const patch = d.end === 1 ? { from: over?.id, p1: over ? undefined : w } : { to: over?.id, p2: over ? undefined : w };
      st.apply((s) => patchEdge(s, d.id, { ...patch, points: undefined, labelAt: undefined }));
      return;
    }
    if (d.type === 'moveEdge') return;
    if (d.type === 'create') {
      // From where the pointer was let go, not the last preview: a quick drag ends before React draws it.
      const box = dragBox(d.start, w, e.shiftKey);
      createWithTool(d.tool, box.w * st.view.zoom > 4 && box.h * st.view.zoom > 4 ? box : null, d.start);
      return;
    }
    if (d.type === 'marquee') {
      const box: Rect = { x: Math.min(d.start.x, w.x), y: Math.min(d.start.y, w.y), w: Math.abs(w.x - d.start.x), h: Math.abs(w.y - d.start.y) };
      if (box.w < 3 && box.h < 3) return;
      const hit = st.scene.nodes
        .filter((n) => !n.locked && !n.hidden)
        .filter((n) =>
          n.kind === 'group'
            ? n.x >= box.x && n.y >= box.y && n.x + n.w <= box.x + box.w && n.y + n.h <= box.y + box.h
            : rectsIntersect(n, box),
        )
        .map((n) => n.id);
      const byNow = nodeMap(st.scene);
      const lines = st.scene.edges
        .filter((ed) => !ed.from && !ed.to)
        .filter((ed) => {
          const ends = edgeEnds(ed, byNow, st.scene.direction);
          return ends && ends.every((p) => rectContains(box, p));
        })
        .map((ed) => ed.id);
      st.select(d.additive ? [...new Set([...st.selNodes, ...hit])] : hit, d.additive ? [...new Set([...st.selEdges, ...lines])] : lines);
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const st = useStore.getState();
    if (st.tool !== 'select' || usePresent.getState().on) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const nodeEl = el?.closest('[data-node-id]');
    const nodeId = nodeEl && !nodeEl.hasAttribute('data-locked') ? nodeEl.getAttribute('data-node-id') : null;
    const edgeId = el?.closest('[data-edge-id]')?.getAttribute('data-edge-id');
    if (nodeId) {
      if (byId.get(nodeId)?.kind === 'image') return;
      st.select([nodeId]);
      st.setEditing({ kind: 'node', id: nodeId });
    } else if (edgeId) {
      st.select([], [edgeId]);
      st.setEditing({ kind: 'edge', id: edgeId });
    } else {
      // Double-click on empty canvas writes text there, as in Figma's text tool.
      addText('', world(e), true);
    }
  };

  /* ---------- files from the desktop ---------- */

  const onDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!fileOver) setFileOver(true);
  };
  const onDrop = (e: React.DragEvent) => {
    setFileOver(false);
    const files = [...e.dataTransfer.files];
    if (!files.length) return;
    e.preventDefault();
    importFiles(files, world(e));
  };

  /* ---------- overlays ---------- */

  const single = selNodes.length === 1 && !selEdges.length ? byId.get(selNodes[0]) : undefined;
  const oneEdge = selEdges.length === 1 && !selNodes.length ? scene.edges.find((x) => x.id === selEdges[0]) : undefined;
  const edgeHandles = oneEdge ? edgeEnds(oneEdge, byId, scene.direction) : null;
  const dragType = drag.current?.type;
  const portNode = tool === 'select' && !editing && !presenting && hover && (!drag.current || dragType === 'connect') ? byId.get(hover) : undefined;
  const hs = 8 / z;
  const dot = 16;
  const cursor =
    panning || tool === 'hand' ? (dragType === 'pan' ? 'grabbing' : 'grab') : tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';

  return (
    <div
      ref={wrapRef} className={`canvas-wrap${fileOver ? ' file-over' : ''}`}
      // The presentation's progress, title and buttons take the diagram's accent, so they belong to its theme.
      style={{ background: theme.bg, ['--present-accent' as string]: theme.accent, ['--present-on-accent' as string]: onColor(theme.accent) }}
      onDragOver={onDragOver} onDragLeave={() => setFileOver(false)} onDrop={onDrop}
    >
      <svg
        ref={svgRef}
        className="canvas"
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => !drag.current && setHover(null)}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        role="application"
        aria-label={tr('canvas.label')}
      >
        {z >= 0.45 && !presenting && (
          <>
            <defs>
              <pattern id="dots" width={dot} height={dot} patternUnits="userSpaceOnUse" patternTransform={`translate(${view.x} ${view.y}) scale(${z})`}>
                <circle cx={0.75} cy={0.75} r={0.75} fill={theme.grid} />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#dots)" pointerEvents="none" />
          </>
        )}
        <g transform={`translate(${view.x} ${view.y}) scale(${z})`}>
          <SceneView scene={scene} lit={lit} focus={focus} hideTitle={presenting} />
          <FlowOverlay zoom={z} />

          <g pointerEvents="none">
            {selEdges.map((id) => {
              const ed = scene.edges.find((x) => x.id === id);
              const geo = ed && edgeGeometry(ed, byId, scene.direction);
              return geo ? <path key={id} d={roundedPath(geo.points)} fill="none" stroke={UI} strokeWidth={2.25 / z} strokeLinecap="round" opacity={0.85} /> : null;
            })}
            {selNodes.map((id) => {
              const n = byId.get(id);
              const pad = 3 / z;
              return n && !n.hidden ? (
                <rect key={id} x={n.x - pad} y={n.y - pad} width={n.w + pad * 2} height={n.h + pad * 2} rx={(n.kind === 'group' ? 12 : n.kind === 'text' ? 2 : 8) / z} fill="none" stroke={UI} strokeWidth={1.5 / z} />
              ) : null;
            })}
            {hover && tool === 'select' && !presenting && !selNodes.includes(hover) && !drag.current && byId.get(hover) && (
              <rect
                x={byId.get(hover)!.x} y={byId.get(hover)!.y} width={byId.get(hover)!.w} height={byId.get(hover)!.h}
                fill="none" stroke={UI} strokeWidth={1 / z} opacity={0.6} rx={4 / z}
              />
            )}
            {ghost?.target && byId.get(ghost.target) && (
              <rect
                x={byId.get(ghost.target)!.x - 4 / z} y={byId.get(ghost.target)!.y - 4 / z}
                width={byId.get(ghost.target)!.w + 8 / z} height={byId.get(ghost.target)!.h + 8 / z}
                rx={8} fill="none" stroke={UI} strokeWidth={2 / z}
              />
            )}
            {ghost?.line && (
              <line x1={ghost.line[0].x} y1={ghost.line[0].y} x2={ghost.line[1].x} y2={ghost.line[1].y} stroke={UI} strokeWidth={1.5 / z} strokeDasharray={`${5 / z} ${4 / z}`} />
            )}
            {ghost?.box && (ghost.ellipse ? (
              <ellipse cx={ghost.box.x + ghost.box.w / 2} cy={ghost.box.y + ghost.box.h / 2} rx={ghost.box.w / 2} ry={ghost.box.h / 2} fill={UI} fillOpacity={0.08} stroke={UI} strokeWidth={1 / z} />
            ) : (
              <rect x={ghost.box.x} y={ghost.box.y} width={ghost.box.w} height={ghost.box.h} fill={UI} fillOpacity={0.08} stroke={UI} strokeWidth={1 / z} />
            ))}
            {ghost?.guides?.map((gd, i) =>
              gd.axis === 'x'
                ? <line key={i} x1={gd.at} x2={gd.at} y1={gd.from} y2={gd.to} stroke={GUIDE} strokeWidth={1 / z} />
                : <line key={i} y1={gd.at} y2={gd.at} x1={gd.from} x2={gd.to} stroke={GUIDE} strokeWidth={1 / z} />,
            )}
          </g>

          {portNode &&
            ([
              [portNode.x + portNode.w / 2, portNode.y - 12 / z],
              [portNode.x + portNode.w + 12 / z, portNode.y + portNode.h / 2],
              [portNode.x + portNode.w / 2, portNode.y + portNode.h + 12 / z],
              [portNode.x - 12 / z, portNode.y + portNode.h / 2],
            ] as const).map(([cx, cy], i) => (
              <g key={i} data-port={portNode.id} style={{ cursor: 'crosshair' }}>
                <circle cx={cx} cy={cy} r={11 / z} fill="transparent" />
                <circle cx={cx} cy={cy} r={4.5 / z} fill="var(--bg-2)" stroke={UI} strokeWidth={1.5 / z} />
              </g>
            ))}

          {single && !editing && !single.locked &&
            (['nw', 'ne', 'sw', 'se'] as const).map((c) => (
              <rect
                key={c} data-handle={c}
                x={(c.includes('w') ? single.x : single.x + single.w) - hs / 2}
                y={(c.includes('n') ? single.y : single.y + single.h) - hs / 2}
                width={hs} height={hs} rx={1.5 / z} fill="var(--bg-2)" stroke={UI} strokeWidth={1.5 / z}
                style={{ cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize' }}
              />
            ))}

          {edgeHandles && !editing &&
            edgeHandles.map((p, i) => (
              <g key={i} data-edge-end={i + 1} style={{ cursor: 'move' }}>
                <circle cx={p.x} cy={p.y} r={10 / z} fill="transparent" />
                <circle cx={p.x} cy={p.y} r={5 / z} fill="var(--bg-2)" stroke={UI} strokeWidth={1.75 / z} />
              </g>
            ))}
        </g>
      </svg>

      {editing && <InlineEditor />}
      <FlowPlayer />
      {menu && <ContextMenu key={`${menu.x},${menu.y},${menu.add}`} x={menu.x} y={menu.y} at={menu.at} startAdding={menu.add} onClose={() => setMenu(null)} />}
      {fileOver && <div className="drop-hint">{tr('canvas.dropHint')}</div>}
      {!scene.nodes.length && !scene.edges.length && (
        <div className="empty" style={{ color: theme.muted }}>
          <strong style={{ color: theme.ink }}>{tr('canvas.emptyTitle')}</strong>
          <span>{tr('canvas.emptyHint')}</span>
        </div>
      )}
      <div className="zoom-dock">
        <ZoomBar
          zoom={Math.round(z * 100)}
          labels={{ zoomOut: tr('zoom.out'), zoomIn: tr('zoom.in'), fit: tr('zoom.fit'), actual: tr('zoom.actual'), group: tr('zoom.group') }}
          onZoomOut={() => zoomAround(1 / 1.2)} onZoomIn={() => zoomAround(1.2)}
          onFit={() => useStore.getState().fit()} onActual={() => zoomAround(1 / z)}
        />
      </div>
    </div>
  );
}

/** The box a shape tool drag spans; Shift makes it square. */
function dragBox(start: Pt, to: Pt, square: boolean): Rect {
  const box = { x: Math.min(start.x, to.x), y: Math.min(start.y, to.y), w: Math.abs(to.x - start.x), h: Math.abs(to.y - start.y) };
  if (!square) return box;
  const s = Math.max(box.w, box.h);
  return { x: to.x < start.x ? start.x - s : start.x, y: to.y < start.y ? start.y - s : start.y, w: s, h: s };
}

/** What a shape tool makes: drawn to the dragged box, or a default size where it was clicked. */
function createWithTool(tool: Tool, box: Rect | null, at: Pt) {
  const st = useStore.getState();
  if (tool === 'text') {
    // Back to Move first: switching tools ends any text editing, and the new box must stay open.
    st.setTool('select');
    addText('', box ? center(box) : at, true);
    return;
  }
  let node: SNode;
  if (tool === 'frame') {
    const b = box ?? { x: at.x - 160, y: at.y - 100, w: 320, h: 200 };
    node = { id: uid('group'), kind: 'group', label: t('frame.new'), x: snap(b.x), y: snap(b.y), w: snap(b.w), h: snap(b.h) };
  } else if (tool === 'note') {
    const draft: SNode = { id: uid('note'), kind: 'note', label: t('note.new'), x: 0, y: 0, w: 0, h: 0 };
    const s = autoSize(draft);
    node = { ...draft, ...s, x: snap(at.x - s.w / 2), y: snap(at.y - s.h / 2) };
  } else {
    const ellipse = tool === 'ellipse';
    const b = box ?? (ellipse ? { x: at.x - 50, y: at.y - 50, w: 100, h: 100 } : { x: at.x - 80, y: at.y - 40, w: 160, h: 80 });
    node = {
      id: uid('shape'), kind: 'service', label: '', icon: 'none', shape: ellipse ? 'circle' : 'rect', align: 'middle',
      x: snap(b.x), y: snap(b.y), w: Math.max(16, snap(b.w)), h: Math.max(16, snap(b.h)),
    };
  }
  let r = insertNode(st.scene, node);
  if (tool === 'frame') {
    // A frame drawn around things takes them in, as in Figma.
    const inside = r.scene.nodes.filter((n) => n.id !== node.id && !n.parent && n.x >= node.x && n.y >= node.y && n.x + n.w <= node.x + node.w && n.y + n.h <= node.y + node.h);
    const ids = new Set(inside.map((n) => n.id));
    r = { ...r, scene: { ...r.scene, nodes: r.scene.nodes.map((n) => (ids.has(n.id) ? { ...n, parent: node.id } : n)) } };
  }
  st.apply(() => r.scene);
  st.select([node.id]);
  st.setTool('select');
  if (tool === 'note') st.setEditing({ kind: 'node', id: node.id });
}

/** Text box laid over the node or edge label being renamed. */
function InlineEditor() {
  const tr = useT();
  const editing = useStore((s) => s.editing)!;
  const scene = useStore((s) => s.scene);
  const view = useStore((s) => s.view);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const byId = nodeMap(scene);
  const node = editing.kind === 'node' ? byId.get(editing.id) : undefined;
  const edge = editing.kind === 'edge' ? scene.edges.find((e) => e.id === editing.id) : undefined;
  const geo = edge ? edgeGeometry(edge, byId, scene.direction) : null;

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  if (!node && !geo) return null;
  const z = view.zoom;
  const isText = node?.kind === 'text';
  const fontPx = node ? labelFont(node).size : 11;
  const box = node
    ? { left: node.x * z + view.x, top: node.y * z + view.y, width: Math.max(node.w * z, isText ? 160 : 120), height: Math.max(node.h * z, 30) }
    : { left: geo!.labelAt.x * z + view.x - 80, top: geo!.labelAt.y * z + view.y - 14, width: 160, height: 28 };

  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const st = useStore.getState();
    const value = ref.current?.value.trim() ?? '';
    if (node && isText && !value && !node.label) {
      // An empty new text box is not kept.
      st.apply((s) => removeSelection(s, [node.id], []), false);
      st.select([]);
    } else if (save) {
      if (node && value !== node.label && (value || isText || node.kind === 'service')) st.apply((s) => patchNode(s, node.id, { label: value }, true));
      if (edge && value !== (edge.label ?? '')) st.apply((s) => patchEdge(s, edge.id, { label: value || undefined }));
    }
    st.setEditing(null);
  };

  return (
    <textarea
      ref={ref}
      className={`inline-editor${isText ? ' is-text' : ''}`}
      defaultValue={node ? node.label : edge?.label ?? ''}
      placeholder={edge ? tr('canvas.edgeLabel') : isText ? tr('canvas.typeText') : ''}
      style={{ ...box, fontSize: Math.max(11, Math.min(fontPx * z, 64)), textAlign: isText && node?.align !== 'middle' ? 'left' : 'center' }}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') finish(false);
        if (e.key === 'Enter' && !e.shiftKey && !(isText || node?.kind === 'note')) {
          e.preventDefault();
          finish(true);
        }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          finish(true);
        }
      }}
    />
  );
}

