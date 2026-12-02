import { Button, Checkbox, Field, IconButton, Segmented, Select, Textarea } from '@xdev-asia/ui';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter,
} from 'lucide-react';
import { actions } from '../editor/actions';
import { autoSize, labelFont } from '../geometry';
import { useT, type Key } from '../i18n';
import { NODE_KINDS, type Arrow, type Direction, type NodeKind, type SEdge, type SNode, type Tone } from '../model';
import { dropRoutes, patchEdge, patchNode, useStore } from '../store';
import { ColorSwatches, StyleFields } from './StyleFields';
import { FlowsSection, saveSelectionAsFlow } from './FlowsSection';
import { usePlayer } from '../flow';
import { toast } from '@xdev-asia/ui';

/** Starts one undo step per editing session instead of one per keystroke. */
const snapshotOnFocus = { onFocus: () => useStore.getState().snapshot() };
const FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64];

export function Inspector() {
  const tr = useT();
  const scene = useStore((s) => s.scene);
  const selNodes = useStore((s) => s.selNodes);
  const selEdges = useStore((s) => s.selEdges);
  const apply = useStore((s) => s.apply);

  if (selNodes.length + selEdges.length > 1) {
    const many = scene.nodes.filter((n) => selNodes.includes(n.id));
    return (
      <div className="panel-body">
        <h2 className="panel-title">{tr('inspector.many', { n: selNodes.length + selEdges.length })}</h2>
        {many.length > 1 && <AlignBar count={many.length} />}
        <p className="hint">{tr('inspector.manyHint')}</p>
        {many.length > 0 && (
          <StyleFields nodes={many} onPatch={(patch, refit) => apply((s) => many.reduce((acc, n) => patchNode(acc, n.id, patch, refit), s))} />
        )}
        {selEdges.length > 1 && (
          <Button
            icon="play" title={tr('flow.fromSelectionHint')}
            onClick={() => {
              const id = saveSelectionAsFlow(tr('flow.newName', { n: (scene.flows?.length ?? 0) + 1 }));
              if (id) { toast(tr('flow.saved'), { tone: 'ok' }); usePlayer.getState().start(id); }
            }}
          >
            {tr('flow.fromSelection', { n: selEdges.length })}
          </Button>
        )}
        <div className="actions">
          <Button icon="layers" onClick={actions.group}>{tr('menu.group')}</Button>
          <Button icon="trash" onClick={actions.remove}>{tr('menu.delete')}</Button>
        </div>
      </div>
    );
  }

  const node = selNodes.length === 1 ? scene.nodes.find((n) => n.id === selNodes[0]) : undefined;
  if (node) return <NodeForm key={node.id} node={node} />;

  const edge = selEdges.length === 1 ? scene.edges.find((e) => e.id === selEdges[0]) : undefined;
  if (edge) return <EdgeForm key={edge.id} edge={edge} />;

  return (
    <div className="panel-body">
      <h2 className="panel-title">{tr('inspector.page')}</h2>
      <Field label={tr('inspector.title')} value={scene.title} {...snapshotOnFocus} onChange={(e) => apply((s) => ({ ...s, title: e.target.value }), false)} />
      <Field
        label={tr('inspector.subtitle')} hint={tr('inspector.subtitleHint')} value={scene.subtitle ?? ''} {...snapshotOnFocus}
        onChange={(e) => apply((s) => ({ ...s, subtitle: e.target.value || undefined }), false)}
      />
      <Checkbox label={tr('inspector.showTitle')} checked={scene.showTitle} onChange={(e) => apply((s) => ({ ...s, showTitle: e.target.checked }))} />
      <Checkbox label={tr('inspector.legend')} checked={!!scene.legend} onChange={(e) => apply((s) => ({ ...s, legend: e.target.checked || undefined }))} />
      <Select
        label={tr('inspector.direction')} hint={tr('inspector.directionHint')} value={scene.direction}
        options={[{ value: 'RIGHT', label: tr('inspector.dirRight') }, { value: 'DOWN', label: tr('inspector.dirDown') }]}
        onChange={(e) => apply((s) => ({ ...s, direction: e.target.value as Direction }))}
      />
      <FlowsSection />
      <p className="hint">{tr('inspector.emptyHint')}</p>
    </div>
  );
}

/** Align and distribute, as in Figma's design panel. */
function AlignBar({ count }: { count: number }) {
  const tr = useT();
  const items: [typeof AlignStartVertical, Key, () => void, boolean?][] = [
    [AlignStartVertical, 'align.left', () => actions.align('left')],
    [AlignCenterVertical, 'align.hcenter', () => actions.align('hcenter')],
    [AlignEndVertical, 'align.right', () => actions.align('right')],
    [AlignStartHorizontal, 'align.top', () => actions.align('top')],
    [AlignCenterHorizontal, 'align.vcenter', () => actions.align('vcenter')],
    [AlignEndHorizontal, 'align.bottom', () => actions.align('bottom')],
    [AlignHorizontalDistributeCenter, 'align.distH', () => actions.distribute('h'), count < 3],
    [AlignVerticalDistributeCenter, 'align.distV', () => actions.distribute('v'), count < 3],
  ];
  return (
    <div className="align-bar" role="toolbar" aria-label={tr('align.group')}>
      {items.map(([Icon, key, run, disabled], i) => (
        <button key={key} type="button" className={`tool-btn${i === 6 ? ' gap-before' : ''}`} title={tr(key)} aria-label={tr(key)} disabled={disabled} onClick={run}>
          <Icon size={16} strokeWidth={1.75} aria-hidden />
        </button>
      ))}
    </div>
  );
}

/** X, Y, W, H as number fields; typing a value moves or resizes at once. */
function Geometry({ node, set }: { node: SNode; set: (p: Partial<SNode>, refit?: boolean, record?: boolean) => void }) {
  const tr = useT();
  const num = (k: 'x' | 'y' | 'w' | 'h', label: string) => (
    <label className="num">
      <span>{label}</span>
      <input
        type="number" step={1} value={Math.round(node[k])} aria-label={tr(`geom.${k}` as Key)} {...snapshotOnFocus}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (!Number.isFinite(v)) return;
          if (k === 'x' || k === 'y') {
            // Moving a group moves what it holds.
            const d = v - node[k];
            useStore.getState().apply((s) => {
              const ids = new Set([node.id, ...s.nodes.filter((n) => n.parent === node.id).map((n) => n.id)]);
              const all = new Set(ids);
              for (const n of s.nodes) if (n.parent && all.has(n.parent)) all.add(n.id);
              return { ...s, nodes: s.nodes.map((n) => (all.has(n.id) ? { ...n, [k]: n[k] + d } : n)), edges: dropRoutes(s, all) };
            }, false);
          } else if (v >= 8) {
            set({ [k]: v }, false, false);
          }
        }}
      />
    </label>
  );
  return (
    <div className="geom">
      {num('x', 'X')}
      {num('y', 'Y')}
      {num('w', 'W')}
      {num('h', 'H')}
    </div>
  );
}

function NodeForm({ node }: { node: SNode }) {
  const tr = useT();
  const apply = useStore((s) => s.apply);
  const set = (patch: Partial<SNode>, refit = false, record = true) => apply((s) => patchNode(s, node.id, patch, refit), record);
  const isGroup = node.kind === 'group';
  const isNote = node.kind === 'note';
  const isText = node.kind === 'text';
  const isImage = node.kind === 'image';
  const hasDetail = !isGroup && !isNote && !isText && !isImage;
  const kinds = NODE_KINDS.filter((k) => k !== 'image' || isImage);

  const changeKind = (kind: NodeKind) => {
    apply((s) => {
      const next = { ...node, kind, detail: kind === 'group' || kind === 'note' || kind === 'text' ? undefined : node.detail };
      const size = kind === 'group' ? { w: Math.max(node.w, 260), h: Math.max(node.h, 160) } : autoSize(next);
      // A node that stops being a group releases its members.
      const nodes = s.nodes.map((n) => (n.id === node.id ? { ...next, ...size } : n.parent === node.id && kind !== 'group' ? { ...n, parent: undefined } : n));
      return { ...s, nodes, edges: dropRoutes(s, new Set([node.id])) };
    });
  };

  return (
    <div className="panel-body">
      <div className="panel-title-row">
        <h2 className="panel-title">{tr(`kind.${node.kind}` as Key)}</h2>
        <span className="title-actions">
          <IconButton size="sm" icon={node.locked ? 'lock' : 'unlock'} label={node.locked ? tr('menu.unlock') : tr('menu.lock')} onClick={() => set({ locked: !node.locked || undefined })} />
          <IconButton size="sm" icon={node.hidden ? 'eye-off' : 'eye'} label={node.hidden ? tr('menu.show') : tr('menu.hide')} onClick={() => set({ hidden: !node.hidden || undefined })} />
        </span>
      </div>
      <Geometry node={node} set={set} />

      {isNote || isText ? (
        <Textarea label={tr('inspector.content')} rows={3} value={node.label} {...snapshotOnFocus} onChange={(e) => set({ label: e.target.value }, true, false)} />
      ) : (
        <Field label={isImage ? tr('inspector.imageName') : tr('inspector.name')} value={node.label} {...snapshotOnFocus} onChange={(e) => set({ label: e.target.value }, true, false)} />
      )}
      {hasDetail && (
        <Field
          label={tr('inspector.detail')} hint={tr('inspector.detailHint')} value={node.detail ?? ''} {...snapshotOnFocus}
          onChange={(e) => set({ detail: e.target.value || undefined }, true, false)}
        />
      )}
      {!isImage && (
        <Select
          label={tr('inspector.kind')} hint={tr('inspector.kindHint')} value={node.kind}
          options={kinds.map((k) => ({ value: k, label: tr(`kind.${k}` as Key) }))}
          onChange={(e) => changeKind(e.target.value as NodeKind)}
        />
      )}
      {!isImage && !isGroup && (
        <div className="field-block">
          <span className="field-label">{tr('inspector.emphasis')}</span>
          <Segmented
            label={tr('inspector.emphasis')} value={node.tone ?? ''}
            options={[
              { value: '', label: tr('tone.none') }, { value: 'accent', label: tr('tone.accent') },
              { value: 'warn', label: tr('tone.warn') }, { value: 'muted', label: tr('tone.muted') },
            ]}
            onChange={(v) => set({ tone: (v || undefined) as Tone | undefined })}
          />
        </div>
      )}

      {!isGroup && !isImage && (
        <>
          <h3 className="panel-subtitle">{tr('inspector.text')}</h3>
          <div className="row-2">
            <Select
              size="sm" label={tr('inspector.fontSize')} value={String(node.fontSize ?? labelFont(node).size)}
              options={[...new Set([...FONT_SIZES, node.fontSize ?? labelFont(node).size])].sort((a, b) => a - b).map((s) => ({ value: String(s), label: `${s} px` }))}
              onChange={(e) => set({ fontSize: Number(e.target.value) }, true)}
            />
            <div className="field-block">
              <span className="field-label">{tr('inspector.align')}</span>
              <Segmented
                label={tr('inspector.align')} value={node.align ?? 'start'}
                options={[{ value: 'start', label: tr('inspector.alignLeft') }, { value: 'middle', label: tr('inspector.alignCenter') }]}
                onChange={(v) => set({ align: v as 'start' | 'middle' }, true)}
              />
            </div>
          </div>
        </>
      )}

      <h3 className="panel-subtitle">{tr('inspector.style')}</h3>
      <label className="field-block">
        <span className="field-label">{tr('inspector.opacity')} · {Math.round((node.opacity ?? 1) * 100)}%</span>
        <input
          type="range" min={10} max={100} step={5} value={Math.round((node.opacity ?? 1) * 100)} {...snapshotOnFocus}
          onChange={(e) => set({ opacity: Number(e.target.value) >= 100 ? undefined : Number(e.target.value) / 100 }, false, false)}
        />
      </label>
      {!isImage && <StyleFields nodes={[node]} onPatch={(patch, refit) => set(patch, refit)} />}

      <div className="actions">
        {!isGroup && !isImage && <Button icon="minimize" onClick={() => set(autoSize(node))}>{tr('inspector.fit')}</Button>}
        {!isImage && <Button icon="bookmark" onClick={actions.saveTemplate}>{tr('menu.saveTemplate')}</Button>}
      </div>
      <p className="hint">{isGroup ? tr('inspector.groupHint') : isImage ? tr('inspector.imageHint') : tr('inspector.emphasisHint')}</p>
    </div>
  );
}

function EdgeForm({ edge }: { edge: SEdge }) {
  const tr = useT();
  const apply = useStore((s) => s.apply);
  const set = (patch: Partial<SEdge>, record = true) => apply((s) => patchEdge(s, edge.id, patch), record);
  const free = !edge.from || !edge.to;
  return (
    <div className="panel-body">
      <h2 className="panel-title">{free ? tr('edge.line') : tr('edge.title')}</h2>
      <Field
        label={tr('edge.label')} hint={tr('edge.labelHint')} value={edge.label ?? ''} {...snapshotOnFocus}
        onChange={(e) => set({ label: e.target.value || undefined }, false)}
      />
      <div className="field-block">
        <span className="field-label">{tr('edge.stroke')}</span>
        <Segmented
          label={tr('edge.stroke')} value={edge.dashed ? 'dashed' : 'solid'}
          options={[{ value: 'solid', label: tr('edge.solid') }, { value: 'dashed', label: tr('edge.dashed') }]}
          onChange={(v) => set({ dashed: v === 'dashed' || undefined })}
        />
      </div>
      <div className="row-2">
        <Select
          size="sm" label={tr('edge.arrow')} value={edge.arrow ?? 'end'}
          options={[{ value: 'end', label: tr('edge.arrowEnd') }, { value: 'both', label: tr('edge.arrowBoth') }, { value: 'none', label: tr('edge.arrowNone') }]}
          onChange={(e) => set({ arrow: e.target.value as Arrow })}
        />
        <Select
          size="sm" label={tr('edge.width')} value={String(edge.width ?? 1.25)}
          options={[1, 1.25, 1.5, 2, 3, 4].map((w) => ({ value: String(w), label: `${w} px` }))}
          onChange={(e) => set({ width: Number(e.target.value) === 1.25 ? undefined : Number(e.target.value) })}
        />
      </div>
      <ColorSwatches value={edge.color} onChange={(color) => set({ color })} />
      <Button icon="swap" onClick={() => set({ from: edge.to, to: edge.from, p1: edge.p2, p2: edge.p1, points: undefined, labelAt: undefined })}>{tr('edge.reverse')}</Button>
      {free && <p className="hint">{tr('edge.freeHint')}</p>}
    </div>
  );
}
