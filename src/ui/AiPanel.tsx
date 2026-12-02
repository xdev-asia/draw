import {
  Banner, Button, Checkbox, Icon, IconButton, RunTimeline, Segmented, Select, Spinner, StatusDot, Textarea,
  type RunStepStatus,
} from '@xdev-asia/ui';
import { useEffect, useRef, useState } from 'react';
import { generate, getProviders, getSkills, type LogEvent, type Provider, type ProviderInfo, type Providers, type SkillInfo } from '../api';
import { Terminal, appendLogs } from './Terminal';
import { MAX_ATTACHMENTS, useAttachments } from '../attachments';
import { pngBase64 } from '../export';
import { imageToPngBase64, pdfPages, readImage } from '../files';
import { useLang, useT, type T } from '../i18n';
import { normalizeSpec, sceneToSpec, specToScene } from '../spec';
import { useStore } from '../store';
import { useWorkspace } from '../workspace';
import { REPO_URL, STATIC } from '../env';
import { InstallDialog } from './InstallDialog';
import { revealCanvas } from '../editor/Canvas';

type Mode = Provider | 'mix';
type Role = 'draw' | 'review' | 'import';
interface ProviderCfg {
  model: string; // '' = whatever the CLI is configured to use
  effort: string;
}
interface Prefs {
  mode: Mode;
  drafter: Provider;
  cfg: Record<Provider, ProviderCfg>;
  skills: string[] | null;
  sendImage: boolean;
}

interface Step {
  provider: Provider;
  role: Role;
  status: RunStepStatus;
  text?: string;
  critique?: string[];
  durationMs?: number;
}
interface Run {
  id: number;
  prompt: string;
  steps: Step[];
  /** Everything the CLIs printed during this run, for the terminal panel. */
  logs: LogEvent[];
}

const NAME: Record<Provider, string> = { claude: 'Claude', codex: 'Codex' };
const other = (p: Provider): Provider => (p === 'claude' ? 'codex' : 'claude');
const PREFS_KEY = 'xdev-draw:ai:v2';

function loadPrefs(): Prefs {
  const base: Prefs = {
    mode: 'claude',
    drafter: 'claude',
    cfg: { claude: { model: '', effort: '' }, codex: { model: '', effort: '' } },
    skills: null,
    sendImage: true,
  };
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
    if (!p) return base;
    return {
      mode: ['claude', 'codex', 'mix'].includes(p.mode) ? p.mode : base.mode,
      drafter: p.drafter === 'codex' ? 'codex' : 'claude',
      cfg: {
        claude: { model: String(p.cfg?.claude?.model ?? ''), effort: String(p.cfg?.claude?.effort ?? '') },
        codex: { model: String(p.cfg?.codex?.model ?? ''), effort: String(p.cfg?.codex?.effort ?? '') },
      },
      skills: Array.isArray(p.skills) ? p.skills : null,
      sendImage: p.sendImage !== false,
    };
  } catch {
    return base;
  }
}

/** The skills turned on in the AI panel (empty until the panel has saved a choice), for other AI calls. */
export const enabledSkills = (): string[] => loadPrefs().skills ?? [];

const roleVerb = (tr: T, r: Role) => (r === 'draw' ? tr('ai.roleDraw') : r === 'review' ? tr('ai.roleReview') : tr('ai.roleImport'));

/** The public web build has no server to run the CLIs: say what still works and how to get AI. */
export function AiPanel() {
  return STATIC ? <StaticAi /> : <LiveAiPanel />;
}

function StaticAi() {
  const tr = useT();
  const [installing, setInstalling] = useState(false);
  return (
    <div className="panel-body ai">
      <Banner tone="info" title={tr('static.aiTitle')}>{tr('static.aiBody')}</Banner>
      <ul className="static-list">
        <li>{tr('static.works')}</li>
        <li>{tr('static.needsApp')}</li>
      </ul>
      <div className="actions">
        <Button variant="primary" icon="download" onClick={() => setInstalling(true)}>{tr('static.install')}</Button>
        <Button icon="external" onClick={() => window.open(REPO_URL, '_blank', 'noopener')}>{tr('static.source')}</Button>
      </div>
      {installing && <InstallDialog onClose={() => setInstalling(false)} />}
    </div>
  );
}

function LiveAiPanel() {
  const tr = useT();
  const lang = useLang((s) => s.lang);
  const hasNodes = useStore((s) => s.scene.nodes.length > 0);
  const attachments = useAttachments((s) => s.items);
  const wsRoot = useWorkspace((s) => s.root);
  const wsName = useWorkspace((s) => s.name);
  const wsFile = useWorkspace((s) => s.file);
  const [readFolder, setReadFolder] = useState(true);
  const initial = useRef(loadPrefs()).current;
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [drafter, setDrafter] = useState<Provider>(initial.drafter);
  const [cfg, setCfg] = useState(initial.cfg);
  const [sendImage, setSendImage] = useState(initial.sendImage);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [active, setActive] = useState<string[]>(initial.skills ?? []);
  const [info, setInfo] = useState<Providers | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [offline, setOffline] = useState(false);
  // VS Code's "draw this workspace" command arrives with the request filled in.
  const hostParams = useRef(new URLSearchParams(location.search)).current;
  const [prompt, setPrompt] = useState(() => hostParams.get('prompt') ?? '');
  const autorun = useRef(hostParams.get('autorun') === '1');
  const [running, setRunning] = useState<{ since: number; label: string } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [runs, setRuns] = useState<Run[]>([]);
  const [termId, setTermId] = useState<number | null>(null);
  const [showTerm, setShowTerm] = useState(true);
  const abort = useRef<AbortController | null>(null);

  const addLogs = (runId: number, events: LogEvent[]) =>
    setRuns((all) => all.map((r) => (r.id === runId ? { ...r, logs: appendLogs(r.logs, events) } : r)));

  const loadInfo = (refresh = false) => {
    setLoadingInfo(true);
    getProviders(refresh)
      .then((p) => {
        setInfo(p);
        setOffline(false);
      })
      .catch(() => setOffline(true))
      .finally(() => setLoadingInfo(false));
  };

  useEffect(() => {
    loadInfo();
    getSkills()
      .then((list) => {
        setSkills(list);
        setActive((cur) => (initial.skills ? cur.filter((id) => list.some((s) => s.id === id)) : list.filter((s) => s.default).map((s) => s.id)));
      })
      .catch(() => setOffline(true));
  }, [initial]);

  // On the hub, keep the agent's online state current without a manual refresh.
  useEffect(() => {
    if (info?.ai.mode !== 'agent') return;
    const timer = setInterval(() => getProviders().then(setInfo).catch(() => {}), 15_000);
    return () => clearInterval(timer);
  }, [info?.ai.mode]);

  useEffect(() => {
    const prefs: Prefs = { mode, drafter, cfg, sendImage, skills: skills.length ? active : initial.skills };
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* preferences are a convenience */
    }
  }, [mode, drafter, cfg, sendImage, active, skills, initial]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - running.since) / 1000)), 500);
    return () => clearInterval(timer);
  }, [running]);

  const patchStep = (runId: number, i: number, patch: Partial<Step>) =>
    setRuns((all) => all.map((r) => (r.id === runId ? { ...r, steps: r.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) } : r)));

  /**
   * One run is a short pipeline. Single mode: one model works. Mix: one model draws (or imports),
   * the other looks at the rendered result and fixes it. Review: the reviewer works on the canvas.
   * Import: a model reviews pictures of an existing diagram and redraws it on a new page.
   * Each step that changes the diagram is its own undo step, so the draft is one Ctrl+Z away.
   */
  const start = async (kind: 'new' | 'edit' | 'review' | 'import') => {
    const request = prompt.trim();
    if (running || ((kind === 'new' || kind === 'edit') && !request)) return;
    if (kind === 'import' && !attachments.length) return;
    const first: Provider = mode === 'mix' ? drafter : mode;
    const reviewer: Provider = mode === 'mix' ? other(drafter) : mode;
    const head: Step =
      kind === 'review' ? { provider: reviewer, role: 'review', status: 'pending' }
        : { provider: first, role: kind === 'import' ? 'import' : 'draw', status: 'pending' };
    const plan: Step[] = kind !== 'review' && mode === 'mix' ? [head, { provider: reviewer, role: 'review', status: 'pending' }] : [head];
    const title = useStore.getState().scene.title;
    const reviewRequest = kind === 'review' ? request || tr('ai.defaultReview', { title }) : request || tr('ai.defaultImport');
    const pics = kind === 'import' ? [...attachments] : [];

    const ctl = new AbortController();
    abort.current = ctl;
    const runId = Date.now();
    const shown = request || (kind === 'review' ? tr('ai.reviewCurrent') : kind === 'import' ? tr('ai.importRun', { name: pics[0].name, n: pics.length }) : '');
    setRuns((r) => [{ id: runId, prompt: shown, steps: plan, logs: [] }, ...r].slice(0, 20));
    setTermId(runId);
    setShowTerm(true);
    requestAnimationFrame(() => document.querySelector('.ai .term')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    const onLog = (events: LogEvent[]) => addLogs(runId, events);

    for (let i = 0; i < plan.length; i++) {
      const step = plan[i];
      const c = cfg[step.provider];
      const label = `${plan.length > 1 ? tr('ai.stepOf', { i: i + 1, n: plan.length }) : ''}${NAME[step.provider]} ${
        step.role === 'draw' ? (kind === 'edit' ? tr('ai.editing') : tr('ai.drawing')) : step.role === 'import' ? tr('ai.importing') : tr('ai.reviewing')}`;
      const t0 = Date.now();
      setElapsed(0);
      setRunning({ since: t0, label });
      patchStep(runId, i, { status: 'running' });
      addLogs(runId, [{ k: 'info', t: `── ${label} ──` }]);
      const before = useStore.getState().scene;
      try {
        const common = { provider: step.provider, model: c.model || undefined, effort: c.effort || undefined, skills: active, workspace: !!wsRoot && readFolder && step.role !== 'import' };
        if (step.role === 'draw') {
          const res = await generate({ ...common, mode: 'draw', prompt: request, current: kind === 'edit' ? sceneToSpec(before) : null }, ctl.signal, onLog);
          const spec = normalizeSpec(res.spec);
          const scene = await specToScene(spec, before, kind === 'edit' ? before : undefined);
          useStore.getState().replaceScene(scene);
          useStore.getState().fit();
          void revealCanvas();
          const leaves = spec.nodes.filter((n) => n.kind !== 'group' && n.kind !== 'note').length;
          patchStep(runId, i, { status: 'done', durationMs: Date.now() - t0, text: tr('ai.drawn', { n: leaves, e: spec.edges.length }) });
          if (i === 0) setPrompt('');
        } else if (step.role === 'import') {
          const images = await Promise.all(pics.map((p) => imageToPngBase64(p.dataUrl)));
          const res = await generate({ ...common, mode: 'import', prompt: reviewRequest, current: null, images }, ctl.signal, onLog);
          const spec = normalizeSpec(res.spec);
          const scene = await specToScene(spec, { theme: before.theme, showTitle: true });
          // The redrawn diagram gets a page of its own, so the original work is untouched.
          useStore.getState().addPage(scene, spec.title || pics[0].name);
          void revealCanvas();
          useAttachments.getState().clear();
          patchStep(runId, i, { status: 'done', durationMs: Date.now() - t0, text: tr('ai.imported', { n: spec.nodes.length }), critique: res.critique });
          setPrompt('');
        } else {
          const images = sendImage ? [await pngBase64(before)] : undefined;
          const res = await generate({ ...common, mode: 'review', prompt: reviewRequest, current: sceneToSpec(before), images }, ctl.signal, onLog);
          const critique = res.critique ?? [];
          if (!critique.length) {
            patchStep(runId, i, { status: 'done', durationMs: Date.now() - t0, text: tr('ai.nothingToFix') });
          } else {
            const spec = normalizeSpec(res.spec);
            const scene = await specToScene(spec, before, before);
            useStore.getState().replaceScene(scene);
            useStore.getState().fit();
            void revealCanvas();
            patchStep(runId, i, { status: 'done', durationMs: Date.now() - t0, text: tr('ai.fixed', { n: critique.length }), critique });
          }
          if (kind === 'review') setPrompt('');
        }
      } catch (err) {
        const stopped = ctl.signal.aborted;
        addLogs(runId, [{ k: 'err', t: stopped ? tr('ai.stopped') : err instanceof Error ? err.message : String(err) }]);
        patchStep(runId, i, { status: 'failed', durationMs: Date.now() - t0, text: stopped ? tr('ai.stopped') : err instanceof Error ? err.message : String(err) });
        setRuns((all) => all.map((r) => (r.id === runId ? { ...r, steps: r.steps.map((s, j) => (j > i ? { ...s, status: 'skipped' } : s)) } : r)));
        break;
      }
    }
    setRunning(null);
    abort.current = null;
  };

  // Start that request once the CLIs and skills are known, once.
  useEffect(() => {
    if (!autorun.current || !info || !skills.length || running || !prompt.trim()) return;
    // Wait for the file VS Code opened, or the AI's drawing would be replaced when it loads.
    if (hostParams.get('file') && !wsFile) return;
    if (info.ai.mode === 'agent' && !info.ai.online) return;
    autorun.current = false;
    start(hasNodes ? 'edit' : 'new');
  }, [info, skills, wsRoot, wsFile]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) => setActive((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const shownProviders: Provider[] = mode === 'mix' ? [drafter, other(drafter)] : [mode];
  const agentDown = info?.ai.mode === 'agent' && !info.ai.online;
  const blocked = agentDown || shownProviders.some((p) => info && !info[p].installed);
  const canRun = !offline && !blocked && !running;
  const timeline = {
    list: tr('ai.timeline'),
    status: { pending: tr('run.pending'), running: tr('run.running'), done: tr('run.done'), failed: tr('run.failed'), skipped: tr('run.skipped') },
    duration: (ms: number) => tr('ai.seconds', { n: Math.max(1, Math.round(ms / 1000)) }),
  };

  return (
    <div className="panel-body ai">
      {offline && (
        <Banner tone="danger" title={tr('ai.offlineTitle')}>
          {tr('ai.offlineBody')} <code>npm run dev</code>
        </Banner>
      )}
      {info?.ai.mode === 'agent' && <AgentStatus ai={info.ai} />}

      <div className="field-block">
        <span className="field-label">{tr('ai.who')}</span>
        <Segmented
          label={tr('ai.who')} value={mode} onChange={(v) => setMode(v as Mode)}
          options={[{ value: 'claude', label: 'Claude' }, { value: 'codex', label: 'Codex' }, { value: 'mix', label: 'Mix' }]}
        />
        {mode === 'mix' && (
          <button type="button" className="roles" title={tr('ai.swapRoles')} onClick={() => setDrafter(other(drafter))}>
            <span><b>{NAME[drafter]}</b> {tr('ai.drafts')}</span>
            <Icon name="arrow-right" size={14} />
            <span><b>{NAME[other(drafter)]}</b> {tr('ai.reviews')}</span>
            <Icon name="swap" size={14} className="roles-swap" />
          </button>
        )}
      </div>

      <Attachments disabled={!!running} />

      <Textarea
        label={tr('ai.request')} rows={5} value={prompt} disabled={!!running} hint={tr('ai.requestHint')}
        placeholder={attachments.length ? tr('ai.placeholderImport') : wsRoot && readFolder ? tr('ai.placeholderFolder') : hasNodes ? tr('ai.placeholderEdit') : tr('ai.placeholderNew')}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) start(attachments.length ? 'import' : hasNodes ? 'edit' : 'new');
        }}
      />
      {wsRoot && (
        <Checkbox
          label={tr('ai.readFolder', { name: wsName ?? '' })} hint={tr('ai.readFolderHint')}
          checked={readFolder} onChange={(e) => setReadFolder(e.target.checked)}
        />
      )}
      <Checkbox label={tr('ai.sendImage')} checked={sendImage} onChange={(e) => setSendImage(e.target.checked)} />

      {running ? (
        <div className="running" aria-live="polite">
          <Spinner label={running.label} />
          <span>{running.label} · {tr('ai.seconds', { n: elapsed })}</span>
          <Button size="sm" icon="stop" onClick={() => abort.current?.abort()}>{tr('ai.stop')}</Button>
        </div>
      ) : attachments.length ? (
        <div className="actions">
          <Button variant="primary" icon="eye" disabled={!canRun} onClick={() => start('import')}>{tr('ai.reviewImages', { n: attachments.length })}</Button>
        </div>
      ) : (
        <div className="actions">
          {hasNodes && <Button disabled={!canRun} title={tr('ai.reviewTitle')} icon="eye" onClick={() => start('review')}>{tr('ai.review')}</Button>}
          <Button variant={hasNodes ? 'secondary' : 'primary'} icon="plus" disabled={!prompt.trim() || !canRun} onClick={() => start('new')}>{tr('ai.new')}</Button>
          {hasNodes && <Button variant="primary" icon="sparkle" disabled={!prompt.trim() || !canRun} onClick={() => start('edit')}>{tr('ai.edit')}</Button>}
        </div>
      )}
      {showTerm && (() => {
        // The terminal sits right under the run controls, so it is in view while the AI works.
        const r = runs.find((x) => x.id === termId) ?? runs[0];
        return r ? <Terminal logs={r.logs} live={!!running && r.id === runs[0]?.id} title={r.prompt || tr('term.title')} onClose={() => setShowTerm(false)} /> : null;
      })()}
      <p className="hint">{attachments.length ? tr('ai.importHint') : mode === 'mix' ? tr('ai.mixHint') : tr('ai.timeHint')}</p>

      {runs.length > 0 && (
        <ul className="runs" aria-label={tr('ai.history')}>
          {runs.map((r) => (
            <li key={r.id}>
              <div className="run-head">
                <p className="run-prompt">{r.prompt}</p>
                <IconButton size="sm" icon="terminal" label={tr('term.show')} onClick={() => { setTermId(r.id); setShowTerm(true); }} />
              </div>
              <RunTimeline
                labels={timeline}
                steps={r.steps.map((s, i) => ({
                  id: String(i),
                  status: s.status,
                  durationMs: s.durationMs,
                  label: (
                    <span className="run-step">
                      <b>{NAME[s.provider]}</b> {roleVerb(tr, s.role)}
                      {s.text && <span className={s.status === 'failed' ? 'run-error' : 'run-text'}>{s.text}</span>}
                    </span>
                  ),
                }))}
              />
              {r.steps.some((s) => s.critique?.length) && (
                <ul className="critique">
                  {r.steps.flatMap((s) => s.critique ?? []).map((c, j) => <li key={j}>{c}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      <h3 className="panel-subtitle">{tr('ai.settings')}</h3>
      <div className="field-block">
        <div className="field-row">
          <span className="field-label">{info?.ai.mode === 'agent' ? tr('ai.accountsOn', { host: info.ai.host ?? 'agent' }) : tr('ai.accounts')}</span>
          <IconButton icon="refresh" size="sm" label={tr('ai.reload')} busy={loadingInfo} onClick={() => loadInfo(true)} />
        </div>
        {shownProviders.map((p, i) => (
          <ProviderBox
            key={p} provider={p} role={mode === 'mix' ? (i === 0 ? tr('ai.drafts') : 'review') : null}
            info={info && !agentDown ? info[p] : null} pending={!info && !offline}
            cfg={cfg[p]} onChange={(next) => setCfg((all) => ({ ...all, [p]: next }))}
          />
        ))}
      </div>

      <fieldset className="field-block skills">
        <legend className="field-label">{tr('ai.skills')}</legend>
        {skills.map((s) => (
          <Checkbox
            key={s.id} checked={active.includes(s.id)} onChange={() => toggle(s.id)}
            label={lang === 'en' && s.titleEn ? s.titleEn : s.title}
            hint={`${s.kind === 'diagram' ? tr('ai.skillDiagram') : tr('ai.skillCraft')} · ${lang === 'en' && s.descriptionEn ? s.descriptionEn : s.description}`}
          />
        ))}
        {!skills.length && !offline && <Spinner label={tr('ai.loadingSkills')} />}
      </fieldset>
    </div>
  );
}

/** Drop zone for pictures of an existing diagram (screenshots, exports, PDFs) to review and redraw. */
function Attachments({ disabled }: { disabled: boolean }) {
  const tr = useT();
  const items = useAttachments((s) => s.items);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const take = async (files: File[]) => {
    setBusy(true);
    try {
      for (const f of files) {
        if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
          const pages = await pdfPages(f);
          useAttachments.getState().add(pages.map((dataUrl, i) => ({ name: `${f.name.replace(/\.pdf$/i, '')} · ${i + 1}`, dataUrl })));
        } else if (f.type.startsWith('image/')) {
          const img = await readImage(f, 2000);
          useAttachments.getState().add([{ name: f.name.replace(/\.[^.]+$/, ''), dataUrl: img.dataUrl }]);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="field-block">
      <span className="field-label">{tr('ai.attachTitle')}</span>
      <div
        className={`attach-drop${over ? ' over' : ''}${items.length ? ' has-items' : ''}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files') || disabled) return;
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          if (!disabled) take([...e.dataTransfer.files]);
        }}
      >
        {items.length > 0 && (
          <ul className="attach-list">
            {items.map((a) => (
              <li key={a.id} className="attach-item">
                <img src={a.dataUrl} alt={a.name} />
                <span>{a.name}</span>
                <IconButton size="sm" icon="close" label={tr('ai.attachRemove', { name: a.name })} onClick={() => useAttachments.getState().remove(a.id)} disabled={disabled} />
              </li>
            ))}
          </ul>
        )}
        <div className="attach-cta">
          {busy ? <Spinner label={tr('ai.attachReading')} /> : <Icon name="upload" size={16} />}
          <span>{items.length >= MAX_ATTACHMENTS ? tr('ai.attachFull', { n: MAX_ATTACHMENTS }) : tr('ai.attachHint')}</span>
          <Button size="sm" disabled={disabled || items.length >= MAX_ATTACHMENTS} onClick={() => fileRef.current?.click()}>{tr('ai.attachPick')}</Button>
          <input
            ref={fileRef} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf"
            onChange={(e) => { take([...(e.target.files ?? [])]); e.target.value = ''; }}
          />
        </div>
      </div>
    </div>
  );
}

function AgentStatus({ ai }: { ai: Providers['ai'] }) {
  const tr = useT();
  if (ai.online) {
    return (
      <div className="agent-line">
        <StatusDot tone="ok" label={<>{tr('ai.viaAgent')} <b>{ai.host ?? 'agent'}</b></>} />
      </div>
    );
  }
  return (
    <Banner tone="warn" title={tr('ai.agentOffline')}>
      {tr('ai.agentOfflineBody')} <code>npm run agent</code>
    </Banner>
  );
}

function ProviderBox({
  provider, role, info, pending, cfg, onChange,
}: {
  provider: Provider;
  role: string | null;
  info: ProviderInfo | null;
  pending: boolean;
  cfg: ProviderCfg;
  onChange: (c: ProviderCfg) => void;
}) {
  const tr = useT();
  const models = info?.models ?? [];
  const effectiveModel = cfg.model || info?.defaultModel || '';
  const picked = models.find((m) => m.id === effectiveModel);
  const efforts = picked?.efforts.length ? picked.efforts : models.find((m) => m.efforts.length)?.efforts ?? [];
  const defaultEffort = cfg.model ? picked?.defaultEffort : info?.defaultEffort || picked?.defaultEffort;
  const login = provider === 'claude' ? 'claude auth login' : 'codex login';

  let status: React.ReactNode = pending ? tr('ai.reading') : tr('ai.noInfo');
  let tone: 'ok' | 'danger' | 'neutral' = 'neutral';
  if (info && !info.installed) {
    status = tr('ai.notInstalled', { cmd: provider });
    tone = 'danger';
  } else if (info && !info.loggedIn) {
    status = <>{tr('ai.notLoggedIn')} <code>{login}</code></>;
    tone = 'danger';
  } else if (info) {
    status = (info.account || tr('ai.loggedIn')).replace(/^gói /, tr('ai.plan') + ' ');
    tone = 'ok';
  }

  return (
    <div className="provider">
      <div className="provider-head">
        <b>{NAME[provider]}</b>
        {role && <span className="provider-role">{role}</span>}
        {info?.version && <span className="provider-ver">{info.version.replace(/\s*\(.*\)$/, '')}</span>}
      </div>
      <StatusDot tone={tone} label={<span className="provider-status">{status}</span>} />
      {info?.installed && (
        <div className="provider-grid">
          <Select
            size="sm" aria-label={tr('ai.modelOf', { name: NAME[provider] })} value={cfg.model}
            onChange={(e) => {
              const model = e.target.value;
              const next = models.find((m) => m.id === (model || info.defaultModel));
              onChange({ model, effort: next && cfg.effort && !next.efforts.includes(cfg.effort) ? '' : cfg.effort });
            }}
          >
            <option value="">CLI · {info.defaultModel ?? tr('ai.default')}</option>
            {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            {cfg.model && !models.some((m) => m.id === cfg.model) && <option value={cfg.model}>{cfg.model}</option>}
          </Select>
          <Select size="sm" aria-label={tr('ai.effortOf', { name: NAME[provider] })} value={cfg.effort} onChange={(e) => onChange({ ...cfg, effort: e.target.value })}>
            <option value="">Effort · {defaultEffort ?? 'CLI'}</option>
            {efforts.map((x) => <option key={x} value={x}>{x}</option>)}
          </Select>
        </div>
      )}
      {info?.installed && <p className="hint">{provider === 'claude' ? tr('ai.claudeAliases') : tr('ai.codexModels', { source: info.source })}</p>}
    </div>
  );
}
