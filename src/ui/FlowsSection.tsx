import { Button, IconButton, toast } from '@xdev-asia/ui';
import { useRef, useState } from 'react';
import { preferredProvider, suggestFlows } from '../api';
import { STATIC } from '../env';
import { AUTO_FLOW, autoFlow, liveSteps, usePlayer } from '../flow';
import { useT } from '../i18n';
import { nodeMap, uid, type Flow, type FlowStep } from '../model';
import { stepLine } from '../editor/FlowPlayer';
import { sceneToSpec } from '../spec';
import { useStore } from '../store';
import { enabledSkills } from './AiPanel';

const setFlows = (fn: (flows: Flow[]) => Flow[]) => useStore.getState().apply((s) => ({ ...s, flows: fn(s.flows ?? []) }));

/** Save the selected connections, in the order they were picked, as a new flow. */
export function saveSelectionAsFlow(name: string): string | null {
  const st = useStore.getState();
  const steps: FlowStep[] = st.selEdges.filter((id) => st.scene.edges.some((e) => e.id === id)).map((edge) => ({ edge }));
  if (!steps.length) return null;
  const id = uid('flow');
  setFlows((f) => [...f, { id, name, steps }]);
  return id;
}

/**
 * Steps read from edge labels that start with their number ("1 · POST /orders", "3a · …", "2, 5 · reserve, commit"),
 * as the interaction-flow skill writes them, in number order. Null with fewer than two.
 */
export function stepsFromLabels(edges: { id: string; label?: string; from?: string; to?: string }[]): FlowStep[] | null {
  const lead = /^\s*((?:\d{1,2}[a-z]?\s*[,&+]\s*)*\d{1,2}[a-z]?)\s*[·.:)\-–]\s*/i;
  const found: { n: number; sub: string; edge: string }[] = [];
  for (const e of edges) {
    if (!e.from || !e.to || !e.label) continue;
    const m = lead.exec(e.label);
    if (!m) continue;
    for (const tok of m[1].split(/[,&+]/)) {
      const p = /^\s*(\d{1,2})([a-z]?)\s*$/i.exec(tok);
      if (p) found.push({ n: Number(p[1]), sub: p[2].toLowerCase(), edge: e.id });
    }
  }
  found.sort((a, b) => a.n - b.n || a.sub.localeCompare(b.sub));
  return found.length >= 2 ? found.map((f) => ({ edge: f.edge })) : null;
}

/** Flows on this page: play one, rename it, delete it, or let the AI propose a few. */
export function FlowsSection() {
  const tr = useT();
  const scene = useStore((s) => s.scene);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const flows = scene.flows ?? [];
  const auto = autoFlow(scene);
  // Offered while no flow already walks exactly those numbered connections.
  const numberedLabels = stepsFromLabels(scene.edges);
  const sig = (steps: FlowStep[]) => steps.map((s) => s.edge).join(' ');
  const fromLabels = numberedLabels && !flows.some((f) => sig(f.steps) === sig(numberedLabels)) ? numberedLabels : null;

  const suggest = async () => {
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    try {
      // The diagram's kind (an interaction flow, a threat model…) shapes which walkthroughs make sense.
      const res = await suggestFlows({ ...preferredProvider(), prompt: '', skills: enabledSkills(), current: sceneToSpec(scene) }, ctl.signal);
      const edges = useStore.getState().scene.edges;
      const made: Flow[] = [];
      for (const f of res.flows) {
        const steps: FlowStep[] = [];
        for (const s of Array.isArray(f.steps) ? f.steps : []) {
          const fwd = edges.find((e) => e.from === s.from && e.to === s.to);
          const back = !fwd && edges.find((e) => e.from === s.to && e.to === s.from);
          const e = fwd || back;
          if (e) steps.push({
            edge: e.id, reverse: back ? true : undefined,
            note: typeof s.note === 'string' ? s.note.slice(0, 80) : undefined,
            say: typeof (s as any).say === 'string' ? String((s as any).say).slice(0, 300) : undefined,
          });
        }
        if (steps.length >= 2) made.push({ id: uid('flow'), name: String(f.name || tr('flow.untitled')).slice(0, 60), steps });
      }
      if (!made.length) throw new Error(tr('flow.aiNone'));
      setFlows((cur) => [...cur, ...made]);
      toast(tr('flow.aiDone', { n: made.length }), { tone: 'ok' });
    } catch (err) {
      if (!ctl.signal.aborted) toast(tr('flow.aiFailed'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const row = (f: Flow, isAuto = false) => (
    <li key={f.id} className="flow-item">
      <IconButton size="sm" icon="play" label={tr('flow.playName', { name: isAuto ? tr('flow.auto') : f.name })} onClick={() => usePlayer.getState().start(f.id)} />
      {renaming === f.id ? (
        <input
          className="row-input" autoFocus defaultValue={f.name} aria-label={tr('flow.rename')}
          onBlur={(e) => { const v = e.target.value.trim(); if (v) setFlows((all) => all.map((x) => (x.id === f.id ? { ...x, name: v } : x))); setRenaming(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
        />
      ) : (
        <button type="button" className="flow-name" onDoubleClick={() => !isAuto && setRenaming(f.id)} onClick={() => usePlayer.getState().start(f.id)}>
          {isAuto ? tr('flow.auto') : f.name}
        </button>
      )}
      <span className="flow-steps">{tr('flow.steps', { n: liveSteps(scene, f).length })}</span>
      {/* Numbered on the diagram and listed under it, in exports too. The automatic flow is saved first. */}
      <IconButton
        size="sm" icon="hash" className={!isAuto && scene.numbered === f.id ? 'is-on' : undefined} aria-pressed={!isAuto && scene.numbered === f.id}
        label={tr(!isAuto && scene.numbered === f.id ? 'flow.numberOff' : 'flow.number', { name: isAuto ? tr('flow.auto') : f.name })}
        onClick={() => {
          if (isAuto) {
            const id = uid('flow');
            useStore.getState().apply((s) => ({ ...s, flows: [...(s.flows ?? []), { id, name: tr('flow.auto'), steps: autoFlow(s).steps }], numbered: id }));
          } else {
            useStore.getState().apply((s) => ({ ...s, numbered: s.numbered === f.id ? undefined : f.id }));
          }
        }}
      />
      {!isAuto && <IconButton size="sm" icon={editing === f.id ? 'chevron-up' : 'edit'} label={tr('flow.editSteps', { name: f.name })} onClick={() => setEditing(editing === f.id ? null : f.id)} />}
      {!isAuto && (
        <IconButton
          size="sm" icon="trash" tone="danger" label={tr('flow.delete', { name: f.name })}
          onClick={() => useStore.getState().apply((s) => ({ ...s, flows: (s.flows ?? []).filter((x) => x.id !== f.id), numbered: s.numbered === f.id ? undefined : s.numbered }))}
        />
      )}
    </li>
  );

  const editor = (f: Flow) => {
    const byId = nodeMap(scene);
    const patch = (i: number, p: Partial<FlowStep> | null) =>
      setFlows((all) => all.map((x) => (x.id !== f.id ? x : { ...x, steps: p === null ? x.steps.filter((_, j) => j !== i) : x.steps.map((st, j) => (j === i ? { ...st, ...p } : st)) })));
    return (
      <ol className="flow-editor" key={`ed-${f.id}`}>
        {f.steps.map((st, i) => {
          const e = scene.edges.find((x) => x.id === st.edge);
          const a = e?.from ? byId.get(e.from)?.label : '';
          const b = e?.to ? byId.get(e.to)?.label : '';
          return (
            <li key={i}>
              <div className="flow-editor-head">
                <span>{i + 1}. {st.reverse ? `${b} → ${a}` : `${a} → ${b}`}</span>
                <IconButton size="sm" icon="close" label={tr('flow.removeStep', { n: i + 1 })} onClick={() => patch(i, null)} />
              </div>
              <textarea
                className="flow-say" rows={2} value={st.say ?? ''} aria-label={tr('flow.sayLabel', { n: i + 1 })}
                placeholder={stepLine(tr, { ...st, say: undefined }, e, byId)}
                onFocus={() => useStore.getState().snapshot()}
                onChange={(ev) => useStore.getState().apply((s) => ({ ...s, flows: (s.flows ?? []).map((x) => (x.id !== f.id ? x : { ...x, steps: x.steps.map((y, j) => (j === i ? { ...y, say: ev.target.value || undefined, says: undefined } : y)) })) }), false)}
              />
            </li>
          );
        })}
      </ol>
    );
  };

  return (
    <div className="field-block">
      <h3 className="panel-subtitle">{tr('flow.title')}</h3>
      <ul className="flow-list">
        {row({ ...auto, id: AUTO_FLOW }, true)}
        {flows.map((f) => (
          <li key={f.id} className="flow-group">
            <ul className="flow-list">{row(f)}</ul>
            {editing === f.id && editor(f)}
          </li>
        ))}
      </ul>
      <div className="actions">
        {fromLabels && (
          <Button
            icon="hash"
            onClick={() => {
              setFlows((cur) => [...cur, { id: uid('flow'), name: tr('flow.fromLabelsName'), steps: fromLabels }]);
              toast(tr('flow.fromLabelsDone', { n: fromLabels.length }), { tone: 'ok' });
            }}
          >
            {tr('flow.fromLabels')}
          </Button>
        )}
        {!STATIC && <Button icon="sparkle" busy={busy} disabled={!scene.edges.length} onClick={suggest}>{tr('flow.aiSuggest')}</Button>}
        {busy && <Button icon="stop" onClick={() => abort.current?.abort()}>{tr('ai.stop')}</Button>}
      </div>
      <p className="hint">{tr('flow.hint')}</p>
      {flows.length > 0 && <p className="hint">{tr('flow.numberHint')}</p>}
    </div>
  );
}
