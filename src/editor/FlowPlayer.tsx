import { Button, IconButton, Select, toast } from '@xdev-asia/ui';
import { Focus, Volume2 } from 'lucide-react';
import { cancelFlight, flyTo, viewFor } from './camera';
import { sceneBounds } from '../geometry';
import type { View } from '../store';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { preferredProvider, translateLines } from '../api';
import { STATIC } from '../env';
import {
  detectLang, languageName, loadVoices, narrationLanguages, prepareLine, speak, speechSupported, stopSpeaking, useNarration, usePiper, voiceTitle,
} from '../speech';
import { tIn, type T } from '../i18n';
import type { Flow, FlowStep, SEdge, SNode } from '../model';
import { edgeGeometry, roundedPath } from '../geometry';
import { AUTO_FLOW, findFlow, liveSteps, usePlayer } from '../flow';
import { useT } from '../i18n';
import { nodeMap, type Scene } from '../model';
import { useStore } from '../store';

const STEP_MS = 1600;

/** The flow being played on this scene, with only the steps that still exist. */
export function useFlowSteps(scene: Scene) {
  const flowId = usePlayer((s) => s.flowId);
  const flow = findFlow(scene, flowId);
  return { flow, steps: liveSteps(scene, flow) };
}

/**
 * The line said and subtitled at a step: the presenter's own words, or one built from the step. With a
 * narration language (`lang`, not 'auto'), its translation when there is one, and a built line in that language.
 */
export function stepLine(tr: T, step: FlowStep, edge: SEdge | undefined, byId: Map<string, SNode>, lang = 'auto'): string {
  if (lang !== 'auto' && step.says?.[lang]?.trim()) return step.says[lang].trim();
  if (step.say?.trim()) return step.say.trim();
  const t = lang === 'vi' || lang === 'en' ? tIn(lang) : tr;
  const a = edge?.from ? byId.get(edge.from) : undefined;
  const b = edge?.to ? byId.get(edge.to) : undefined;
  const [src, dst] = step.reverse ? [b, a] : [a, b];
  let line = t(step.reverse ? 'flow.sayBack' : 'flow.say', { src: src?.label || '…', dst: dst?.label || '…' });
  if (edge?.label) line += `: ${edge.label}`;
  if (step.note) line += `. ${step.note}`;
  return line;
}

/**
 * Steps whose line is not yet in `lang`: a presenter's line in another language with no translation, or any
 * built line when `lang` has no built-in wording (only Vietnamese and English do).
 */
function untranslated(steps: FlowStep[], lang: string): FlowStep[] {
  if (lang === 'auto') return [];
  return steps.filter((s) => !s.says?.[lang] && (s.say?.trim() ? detectLang(s.say) !== lang : lang !== 'vi' && lang !== 'en'));
}

/** The world box a step is about: both ends, the route and its label. */
function stepBox(scene: Scene, step: FlowStep | undefined): { x: number; y: number; w: number; h: number } | null {
  const e = step && scene.edges.find((x) => x.id === step.edge);
  if (!e) return null;
  const byId = nodeMap(scene);
  const g = edgeGeometry(e, byId, scene.direction);
  const pts = [...(g?.points ?? []), ...(g ? [g.labelAt] : [])];
  for (const id of [e.from, e.to]) {
    const n = id ? byId.get(id) : undefined;
    if (n) pts.push({ x: n.x, y: n.y }, { x: n.x + n.w, y: n.y + n.h });
  }
  if (!pts.length) return null;
  const x0 = Math.min(...pts.map((p) => p.x));
  const y0 = Math.min(...pts.map((p) => p.y));
  return { x: x0, y: y0, w: Math.max(...pts.map((p) => p.x)) - x0, h: Math.max(...pts.map((p) => p.y)) - y0 };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Run flow's guided camera, as in a product tour: the whole diagram first, then a fly into each step (zooming out
 * on the way when the next one is far), back out to the whole diagram after the last step, and back to where you
 * were when the player closes. The step's dot, line and timer wait until the camera is there (`hold`).
 */
function useGuidedCamera(steps: FlowStep[]) {
  const { open, step, flowId, camera, finished, speed } = usePlayer();
  const before = useRef<View | null>(null);
  const intro = useRef(false);

  // Opening remembers your view and starts with the overview; closing flies back to it.
  useEffect(() => {
    if (open) {
      before.current = useStore.getState().view;
      // The overview opens the tour; switched on halfway, the camera goes straight to the step.
      intro.current = usePlayer.getState().camera;
    } else if (before.current) {
      const back = before.current;
      before.current = null;
      if (usePlayer.getState().camera) void flyTo(back);
    }
  }, [open]);

  useEffect(() => {
    const p = usePlayer.getState();
    if (!open || !camera) {
      p.setHold(false);
      return;
    }
    const box = stepBox(useStore.getState().scene, steps[step]);
    if (!box) {
      p.setHold(false);
      return;
    }
    let cancelled = false;
    p.setHold(true);
    // The step goes on when the camera is there, or as soon as you take the view over yourself.
    const release = () => !cancelled && usePlayer.getState().setHold(false);
    (async () => {
      if (intro.current) {
        intro.current = false;
        if (!(await flyTo(viewFor(sceneBounds(useStore.getState().scene), 1.25), speed))) return release();
        await wait(650 / speed);
        if (cancelled) return;
      }
      await flyTo(viewFor(box), speed);
      release();
    })();
    return () => {
      cancelled = true;
      cancelFlight();
    };
  }, [open, camera, step, flowId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Played to the end: a moment on the last step, then back out to the whole diagram.
  useEffect(() => {
    if (!open || !camera || !finished) return;
    const t = setTimeout(() => void flyTo(viewFor(sceneBounds(useStore.getState().scene), 1.25), speed), 900 / speed);
    return () => clearTimeout(t);
  }, [open, camera, finished]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The control bar of Run flow: pick a flow, step back and forth, play and pause, read the caption. */
export function FlowPlayer() {
  const tr = useT();
  const scene = useStore((s) => s.scene);
  const { open, step, playing, speed, flowId, camera, hold } = usePlayer();
  const { steps } = useFlowSteps(scene);
  const byId = nodeMap(scene);
  const p = usePlayer.getState();

  const narr = useNarration();
  const lineAt = (i: number) => {
    const s = steps[i];
    return s ? stepLine(tr, s, scene.edges.find((x) => x.id === s.edge), byId, narr.lang) : '';
  };
  const line = lineAt(step);
  const lineRef = useRef(line);
  lineRef.current = line;
  const spoken = useRef(-1);
  const speakOpts = () => {
    const n = useNarration.getState();
    return { lang: n.lang, voices: n.voices, rate: n.rate * usePlayer.getState().speed };
  };

  const advance = () => {
    const s = usePlayer.getState();
    if (!s.playing) return;
    if (s.step >= steps.length - 1) s.finish();
    else s.go(s.step + 1);
  };

  useGuidedCamera(steps);

  // Without a voice: a fixed beat per step (counted from when the camera has arrived).
  useEffect(() => {
    if (!open || !playing || hold || (narr.voice && speechSupported())) return;
    const t = setTimeout(advance, STEP_MS / speed);
    return () => clearTimeout(t);
  }, [open, playing, step, speed, steps.length, narr.voice, hold]); // eslint-disable-line react-hooks/exhaustive-deps

  // With a voice: say the line once the camera is there, and move on once it is said.
  useEffect(() => {
    if (!open || !narr.voice || !speechSupported() || !steps.length) return;
    if (hold) {
      // A line of the step left behind (stepped by hand) stops while the camera moves on.
      stopSpeaking();
      return;
    }
    let cancelled = false;
    spoken.current = -1;
    speak(lineRef.current, speakOpts()).then(() => {
      if (cancelled) return;
      spoken.current = step;
      setTimeout(() => !cancelled && advance(), 300);
    });
    // The next line is fetched while this one is said, so there is no gap between them.
    prepareLine(lineAt(step + 1), speakOpts());
    return () => {
      cancelled = true;
    };
  }, [open, step, flowId, narr.voice, narr.lang, narr.voices, hold]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pressing play after the line was already said moves on straight away.
  useEffect(() => {
    if (open && playing && narr.voice && spoken.current === step) advance();
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !narr.voice) stopSpeaking();
  }, [open, narr.voice]);
  // Arrow keys step, Space plays and pauses, Esc closes.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT') return;
      const s = usePlayer.getState();
      if (e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); s.setPlaying(false); s.go(Math.min(steps.length - 1, s.step + 1)); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopImmediatePropagation(); s.setPlaying(false); s.go(s.step - 1); }
      if (e.key === 'Escape') { e.stopImmediatePropagation(); s.stop(); }
      if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); s.setPlaying(!s.playing); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, steps.length]);

  // Without the guided camera: just keep the current step in view.
  useEffect(() => {
    if (!open || camera) return;
    const cur = steps[step];
    const e = cur && scene.edges.find((x) => x.id === cur.edge);
    const g = e && edgeGeometry(e, byId, scene.direction);
    if (!g) return;
    const st = useStore.getState();
    const v = st.view;
    const sx = g.labelAt.x * v.zoom + v.x;
    const sy = g.labelAt.y * v.zoom + v.y;
    const m = 90;
    if (sx < m || sy < m || sx > st.viewport.w - m || sy > st.viewport.h - m - 70) {
      st.setView({ ...v, x: st.viewport.w / 2 - g.labelAt.x * v.zoom, y: st.viewport.h / 2 - g.labelAt.y * v.zoom });
    }
  }, [open, step, flowId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  const cur = steps[step];
  const edge = cur && scene.edges.find((x) => x.id === cur.edge);
  const a = edge?.from ? byId.get(edge.from) : undefined;
  const b = edge?.to ? byId.get(edge.to) : undefined;
  const [src, dst] = cur?.reverse ? [b, a] : [a, b];
  const flows = scene.flows ?? [];
  const atEnd = step >= steps.length - 1;

  return (
    <>
    {narr.subtitles && line && (
      <div className="flow-subtitle" aria-live="polite">
        <span>{line}</span>
      </div>
    )}
    <div className="flow-player" role="region" aria-label={tr('flow.player')}>
      <div className="flow-row">
        <Select
          size="sm" aria-label={tr('flow.pick')} value={flowId}
          options={[{ value: AUTO_FLOW, label: tr('flow.auto') }, ...flows.map((f) => ({ value: f.id, label: f.name }))]}
          onChange={(e) => p.setFlow(e.target.value)}
        />
        <span className="flow-sep" aria-hidden />
        <IconButton icon="chevron-left" label={tr('flow.prev')} disabled={step <= 0} onClick={() => { p.setPlaying(false); p.go(step - 1); }} />
        {atEnd && !playing ? (
          <IconButton icon="restore" label={tr('flow.replay')} onClick={() => { p.go(0); p.setPlaying(true); }} />
        ) : (
          <IconButton icon={playing ? 'pause' : 'play'} label={playing ? tr('flow.pause') : tr('flow.play')} onClick={() => p.setPlaying(!playing)} />
        )}
        <IconButton icon="chevron-right" label={tr('flow.next')} disabled={atEnd} onClick={() => { p.setPlaying(false); p.go(step + 1); }} />
        <span className="flow-count">{steps.length ? `${step + 1} / ${steps.length}` : '0 / 0'}</span>
        <Select
          size="sm" aria-label={tr('flow.speed')} value={String(speed)}
          options={[0.5, 1, 1.5, 2].map((s) => ({ value: String(s), label: `${s}×` }))}
          onChange={(e) => p.setSpeed(Number(e.target.value))}
        />
        <span className="flow-sep" aria-hidden />
        <button
          type="button" className="tool-btn flow-toggle" aria-pressed={camera} title={tr('flow.camera')} aria-label={tr('flow.camera')}
          onClick={() => p.setCamera(!camera)}
        >
          <Focus size={16} strokeWidth={1.75} aria-hidden />
        </button>
        <button type="button" className="tool-btn flow-toggle" aria-pressed={narr.subtitles} title={tr('flow.subtitles')} aria-label={tr('flow.subtitles')} onClick={() => narr.set({ subtitles: !narr.subtitles })}>CC</button>
        <button
          type="button" className="tool-btn flow-toggle" aria-pressed={narr.voice} disabled={!speechSupported()}
          title={speechSupported() ? tr('flow.voice') : tr('flow.noSpeech')} aria-label={tr('flow.voice')}
          onClick={() => {
            const on = !narr.voice;
            if (on) void usePiper.getState().load();
            narr.set({ voice: on });
          }}
        >
          <Volume2 size={16} strokeWidth={1.75} aria-hidden />
        </button>
        <IconButton icon="close" label={tr('flow.close')} onClick={() => p.stop()} />
      </div>
      {narr.voice && <NarrationPicker line={line} flow={scene.flows?.find((f) => f.id === flowId) ?? null} steps={steps} />}
      <p className="flow-caption" aria-live="polite">
        {!steps.length ? tr('flow.empty') : (
          <>
            <b>{src?.label || '·'}</b> <span className="flow-arrow">→</span> <b>{dst?.label || '·'}</b>
            {edge?.label && <span className="flow-edge"> · {edge.label}</span>}
            {cur?.note && <span className="flow-note"> · {cur.note}</span>}
          </>
        )}
      </p>
    </div>
    </>
  );
}

/** The highlight drawn on the canvas for the current step: a glowing path, a travelling dot, rings on both ends. */
export function FlowOverlay({ zoom }: { zoom: number }) {
  const scene = useStore((s) => s.scene);
  const { open, step, speed, hold } = usePlayer();
  const { steps, flow } = useFlowSteps(scene);
  const motion = useRef<SVGAnimateMotionElement>(null);
  const cur = open ? steps[step] : undefined;
  const edge = cur && scene.edges.find((x) => x.id === cur.edge);
  const byId = nodeMap(scene);
  const g = edge && edgeGeometry(edge, byId, scene.direction);

  useLayoutEffect(() => {
    // SMIL animations start with the document; restart this one for each step, once the camera is there.
    try {
      motion.current?.beginElement();
    } catch {
      /* older engines start it on their own */
    }
  }, [step, flow.id, open, hold]);

  if (!cur || !edge || !g) return null;
  const pts = cur.reverse ? [...g.points].reverse() : g.points;
  const d = roundedPath(pts);
  const ends = [edge.from, edge.to].map((id) => (id ? byId.get(id) : undefined)).filter(Boolean);
  const dur = `${(STEP_MS * 0.75) / speed / 1000}s`;

  return (
    <g pointerEvents="none" className="flow-overlay">
      <path d={d} fill="none" stroke="var(--accent)" strokeOpacity={0.22} strokeWidth={10 / zoom} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2.5 / zoom} strokeLinecap="round" strokeLinejoin="round" />
      {ends.map((n) => (
        <rect key={n!.id} x={n!.x - 5 / zoom} y={n!.y - 5 / zoom} width={n!.w + 10 / zoom} height={n!.h + 10 / zoom} rx={10 / zoom} fill="none" stroke="var(--accent)" strokeWidth={2 / zoom} strokeOpacity={0.7} />
      ))}
      {!hold && (
        <circle className="flow-dot" r={Math.max(4, 6 / zoom)} fill="var(--accent)" stroke="var(--bg-2)" strokeWidth={2 / zoom}>
          <animateMotion key={`${flow.id}-${step}`} ref={motion} dur={dur} begin="indefinite" fill="freeze" path={d} calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1" />
        </circle>
      )}
    </g>
  );
}

/**
 * Narration language and voice. The language decides what is said (a translation when there is one) and which
 * voice says it; the voice list holds the Piper voices (downloaded on first use) and the system's own.
 */
function NarrationPicker({ line, flow, steps }: { line: string; flow: Flow | null; steps: FlowStep[] }) {
  const tr = useT();
  const narr = useNarration();
  const piper = usePiper();
  const [langs, setLangs] = useState<string[]>(['vi', 'en']);
  const [sys, setSys] = useState<SpeechSynthesisVoice[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void piper.load();
    loadVoices().then(setSys);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    narrationLanguages().then(setLangs);
  }, [piper.voices.length, sys.length]);

  // The voice list is for the language being read now.
  const code = narr.lang !== 'auto' ? narr.lang : detectLang(line);
  const mineSys = sys.filter((v) => v.lang.toLowerCase().startsWith(code));
  const minePiper = piper.supported ? piper.voices.filter((v) => v.lang === code) : [];
  const chosen = narr.voices[code] ?? '';
  const todo = flow ? untranslated(steps, narr.lang) : [];

  const pick = (value: string) => {
    narr.set({ voices: { ...narr.voices, [code]: value } });
    if (value.startsWith('piper:')) void usePiper.getState().install(value.slice(6));
  };

  const translate = async () => {
    if (!flow) return;
    setBusy(true);
    try {
      const st = useStore.getState();
      const byId = nodeMap(st.scene);
      const lines = steps.map((s) => stepLine(tr, s, st.scene.edges.find((e) => e.id === s.edge), byId));
      const out = await translateLines({ lines, target: `${languageName(narr.lang)} (${narr.lang})`, provider: preferredProvider().provider }, new AbortController().signal);
      const target = narr.lang;
      // Translations go to the flow's live steps in order (steps whose connection is gone are skipped, as when played).
      st.apply((s) => {
        const live = new Set(s.edges.map((e) => e.id));
        return {
          ...s,
          flows: (s.flows ?? []).map((f) => {
            if (f.id !== flow.id) return f;
            let i = 0;
            return { ...f, steps: f.steps.map((x) => (live.has(x.edge) && out[i] !== undefined ? { ...x, says: { ...x.says, [target]: out[i++] } } : x)) };
          }),
        };
      });
      toast(tr('voice.translated', { lang: languageName(narr.lang), n: out.length }), { tone: 'ok' });
    } catch (err) {
      toast(tr('voice.translateFailed'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flow-row flow-voice">
      <Select size="sm" aria-label={tr('voice.lang')} value={narr.lang} onChange={(e) => narr.set({ lang: e.target.value })}>
        <option value="auto">{tr('voice.langAuto')}</option>
        {langs.map((c) => <option key={c} value={c}>{languageName(c)}</option>)}
      </Select>
      <Select size="sm" aria-label={tr('voice.pick', { lang: languageName(code) })} value={chosen} onChange={(e) => pick(e.target.value)}>
        <option value="">{tr('voice.best', { lang: languageName(code) })}</option>
        {minePiper.map((v) => (
          <option key={v.id} value={`piper:${v.id}`}>
            {voiceTitle(v)}{piper.installing[v.id] ? ` · ${tr('voice.loading')}` : v.installed ? '' : ` · ${tr('voice.download', { mb: Math.round(v.size / 1e6) })}`}
          </option>
        ))}
        {mineSys.map((v) => <option key={v.voiceURI} value={`sys:${v.voiceURI}`}>{tr('voice.system', { name: v.name })}</option>)}
      </Select>
      {todo.length > 0 && !STATIC && (
        <Button size="sm" icon="sparkle" busy={busy} onClick={translate}>{tr('voice.translate', { lang: languageName(narr.lang) })}</Button>
      )}
      {!flow && !STATIC && narr.lang !== 'auto' && narr.lang !== 'vi' && narr.lang !== 'en' && <span className="hint">{tr('voice.saveToTranslate')}</span>}
    </div>
  );
}