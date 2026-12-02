import { toast } from '@xdev-asia/ui';
import { autoSize } from '../geometry';
import { t } from '../i18n';
import { useLibrary } from '../library';
import { uid, type SNode } from '../model';
import {
  align, copySelection, distribute, groupSelection, parseClip, pasteClip, setFlag, ungroup, zOrder,
  type AlignMode, type ZMove,
} from '../ops';
import { duplicateNodes, insertNode, removeSelection, useStore } from '../store';
import { useSaveDialog, useWorkspace, ws } from '../workspace';
import { saveDocFile } from '../export';
import { cloud, useCloud } from '../cloud';

/**
 * Editor commands shared by the keyboard, the context menu, the toolbar and the inspector,
 * so each one behaves the same wherever it is started from.
 */
const st = () => useStore.getState();
const hasSel = () => st().selNodes.length + st().selEdges.length > 0;

export function viewCenter() {
  const s = st();
  return { x: (s.viewport.w / 2 - s.view.x) / s.view.zoom, y: (s.viewport.h / 2 - s.view.y) / s.view.zoom };
}

export const actions = {
  /**
   * Ctrl+S: into the file the diagram belongs to. Not saved anywhere yet (or a draw.io copy), with the app on this
   * machine: ask where. Without a disk (the public site, the shared server): download the file.
   */
  async save() {
    const c = useCloud.getState();
    // A diagram from the cloud saves there (it also saves itself a moment after each change).
    if (c.current) {
      if (!c.user || c.reauth) return cloud.signIn();
      await cloud.save();
      if (useCloud.getState().status === 'saved') toast(t('cloud.savedNow', { name: useCloud.getState().current?.name ?? '' }), { tone: 'ok' });
      return;
    }
    const w = useWorkspace.getState();
    // The public site, signed in: the first save puts the diagram in the cloud.
    if (!w.available && c.user) return actions.saveToCloud();
    if (w.available && (!w.root || !w.file || w.fresh)) return useSaveDialog.getState().open('save');
    if (w.root) {
      try {
        const path = await ws.save();
        if (path) toast(t('ws.savedTo', { path }), { tone: 'ok' });
      } catch (err) {
        toast(t('ws.saveFailed'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
      }
    } else {
      saveDocFile();
    }
  },
  /** Ctrl+Shift+S: pick a folder and a name, even for a diagram that already has a file. */
  saveAs() {
    if (useWorkspace.getState().available) useSaveDialog.getState().open('save');
    else saveDocFile();
  },
  /** Put the open diagram in the cloud under its title; it then saves there by itself. */
  async saveToCloud() {
    const c = useCloud.getState();
    if (!c.user || c.reauth) return cloud.signIn();
    try {
      const made = await cloud.saveAs(st().scene.title || t('scene.untitled'));
      toast(t('cloud.savedAs', { name: made.name }), { tone: 'ok', description: t('cloud.savedAsHint') });
    } catch (err) {
      toast(t('cloud.saveFailed'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    }
  },
  /** A new, empty diagram saved where you choose. */
  newDiagram() {
    if (useWorkspace.getState().available) useSaveDialog.getState().open('new');
  },
  copy() {
    const s = st();
    if (copySelection(s.scene, s.selNodes, s.selEdges)) toast(t('toast.copied'));
  },
  cut() {
    const s = st();
    if (!copySelection(s.scene, s.selNodes, s.selEdges)) return;
    s.apply((sc) => removeSelection(sc, s.selNodes, s.selEdges));
    s.select([]);
  },
  /** Paste our own copy; from outside, paste text as a text box. Images are handled by the paste event. */
  async paste(at?: { x: number; y: number }, text?: string) {
    const s = st();
    let clip = text !== undefined ? parseClip(text) : null;
    if (!clip && text === undefined) {
      const sys = await navigator.clipboard?.readText?.().catch(() => '');
      clip = sys ? parseClip(sys) : null;
      if (!clip && sys && sys.trim()) text = sys;
    }
    const r = pasteClip(s.scene, clip ?? undefined, at);
    if (r) {
      s.apply(() => r.scene);
      s.select(r.ids, r.edgeIds);
      return;
    }
    if (text && text.trim()) addText(text.trim().slice(0, 2000), at ?? viewCenter());
  },
  duplicate() {
    const s = st();
    if (!hasSel()) return;
    const r = duplicateNodes(s.scene, s.selNodes, s.selEdges);
    s.apply(() => r.scene);
    s.select(r.ids, r.edgeIds);
  },
  remove() {
    const s = st();
    if (!hasSel()) return;
    s.apply((sc) => removeSelection(sc, s.selNodes, s.selEdges));
    s.select([]);
  },
  selectAll() {
    const s = st();
    s.select(s.scene.nodes.filter((n) => !n.locked && !n.hidden && !n.parent).map((n) => n.id), s.scene.edges.filter((e) => !e.from && !e.to).map((e) => e.id));
  },
  group() {
    const s = st();
    const r = groupSelection(s.scene, s.selNodes);
    if (!r.id) return;
    s.apply(() => r.scene);
    s.select([r.id]);
  },
  ungroup() {
    const s = st();
    const r = ungroup(s.scene, s.selNodes);
    if (r.scene === s.scene) return;
    s.apply(() => r.scene);
    s.select(r.ids);
  },
  z(move: ZMove) {
    const s = st();
    if (s.selNodes.length) s.apply((sc) => zOrder(sc, s.selNodes, move));
  },
  align(mode: AlignMode) {
    const s = st();
    if (s.selNodes.length) s.apply((sc) => align(sc, s.selNodes, mode));
  },
  distribute(axis: 'h' | 'v') {
    const s = st();
    if (s.selNodes.length > 2) s.apply((sc) => distribute(sc, s.selNodes, axis));
  },
  toggleLock() {
    const s = st();
    if (!s.selNodes.length) return;
    const on = !s.scene.nodes.filter((n) => s.selNodes.includes(n.id)).every((n) => n.locked);
    s.apply((sc) => setFlag(sc, s.selNodes, 'locked', on));
    if (on) s.select([]);
  },
  toggleHide() {
    const s = st();
    if (!s.selNodes.length) return;
    const on = !s.scene.nodes.filter((n) => s.selNodes.includes(n.id)).every((n) => n.hidden);
    s.apply((sc) => setFlag(sc, s.selNodes, 'hidden', on));
  },
  saveTemplate() {
    const s = st();
    const n = s.scene.nodes.find((x) => x.id === s.selNodes[0]);
    if (!n) return;
    useLibrary.getState().save(n);
    toast(t('toast.templateSaved', { name: n.label || t(`kind.${n.kind}` as never) }), { tone: 'ok', description: t('toast.templateWhere') });
  },
};

/** A free text box at `at`, sized to its words. */
export function addText(text: string, at: { x: number; y: number }, edit = false): string {
  const s = st();
  const draft: SNode = { id: uid('text'), kind: 'text', label: text, x: 0, y: 0, w: 0, h: 0 };
  const size = autoSize(draft);
  const r = insertNode(s.scene, { ...draft, ...size, x: Math.round(at.x - size.w / 2), y: Math.round(at.y - size.h / 2) });
  s.apply(() => r.scene);
  s.select([r.id]);
  if (edit) s.setEditing({ kind: 'node', id: r.id });
  return r.id;
}
