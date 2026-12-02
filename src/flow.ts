import { create } from 'zustand';
import { nodeMap, type Flow, type FlowStep, type Scene } from './model';

export const AUTO_FLOW = 'auto';

/**
 * The flow you get without defining one: start at the clients (or at whatever nothing points to),
 * then walk the arrows breadth-first, each connection once. Notes and free lines are skipped.
 */
export function autoFlow(scene: Scene): Flow {
  const byId = nodeMap(scene);
  const edges = scene.edges.filter((e) => e.from && e.to && byId.get(e.from)?.kind !== 'note' && byId.get(e.to)?.kind !== 'note' && !byId.get(e.from)?.hidden && !byId.get(e.to)?.hidden);
  const out = new Map<string, typeof edges>();
  const incoming = new Set<string>();
  for (const e of edges) {
    out.set(e.from!, [...(out.get(e.from!) ?? []), e]);
    incoming.add(e.to!);
  }
  const nodes = scene.nodes.filter((n) => out.has(n.id));
  let starts = nodes.filter((n) => n.kind === 'client').map((n) => n.id);
  if (!starts.length) starts = nodes.filter((n) => !incoming.has(n.id)).map((n) => n.id);
  if (!starts.length && nodes.length) starts = [nodes[0].id];

  const steps: FlowStep[] = [];
  const used = new Set<string>();
  const seen = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of out.get(id) ?? []) {
      if (used.has(e.id)) continue;
      used.add(e.id);
      steps.push({ edge: e.id });
      if (!seen.has(e.to!)) {
        seen.add(e.to!);
        queue.push(e.to!);
      }
    }
  }
  // Whatever the walk could not reach still plays, at the end.
  for (const e of edges) if (!used.has(e.id)) steps.push({ edge: e.id });
  return { id: AUTO_FLOW, name: '', steps };
}

/** The steps of a flow that still point at an edge in the scene. */
export function liveSteps(scene: Scene, flow: Flow): FlowStep[] {
  const ids = new Set(scene.edges.map((e) => e.id));
  return flow.steps.filter((s) => ids.has(s.edge));
}

export function findFlow(scene: Scene, id: string | null): Flow {
  return (id && id !== AUTO_FLOW && scene.flows?.find((f) => f.id === id)) || autoFlow(scene);
}

interface PlayerState {
  open: boolean;
  flowId: string;
  step: number;
  playing: boolean;
  /** Steps per second is 1 / (1.6 s / speed). */
  speed: number;
  /** Guided camera: zoom into each step, back out to the whole diagram at the end (remembered). */
  camera: boolean;
  /** The camera is still flying to the step: its dot, its line and the timer wait. */
  hold: boolean;
  /** Played through to the last step (not paused by hand). */
  finished: boolean;
  start(flowId?: string): void;
  stop(): void;
  go(step: number): void;
  setPlaying(p: boolean): void;
  setSpeed(s: number): void;
  setFlow(id: string): void;
  setCamera(on: boolean): void;
  setHold(hold: boolean): void;
  finish(): void;
}

const CAMERA_KEY = 'xdev-draw:flow-camera';
const cameraPref = () => {
  try {
    return localStorage.getItem(CAMERA_KEY) !== 'off';
  } catch {
    return true;
  }
};

export const usePlayer = create<PlayerState>((set) => ({
  open: false,
  flowId: AUTO_FLOW,
  step: 0,
  playing: false,
  speed: 1,
  camera: cameraPref(),
  hold: false,
  finished: false,
  start(flowId) {
    set((s) => ({ open: true, flowId: flowId ?? s.flowId, step: 0, playing: true, finished: false }));
  },
  stop() {
    set({ open: false, playing: false, hold: false, finished: false });
  },
  go(step) {
    set({ step: Math.max(0, step), finished: false });
  },
  setPlaying(playing) {
    set(playing ? { playing, finished: false } : { playing });
  },
  setSpeed(speed) {
    set({ speed });
  },
  setFlow(flowId) {
    set({ flowId, step: 0, playing: true, finished: false });
  },
  setCamera(camera) {
    try {
      localStorage.setItem(CAMERA_KEY, camera ? 'on' : 'off');
    } catch {
      /* remembered for this session only */
    }
    set(camera ? { camera } : { camera, hold: false });
  },
  setHold(hold) {
    set({ hold });
  },
  finish() {
    set({ playing: false, finished: true });
  },
}));

/** Which nodes and edges a flow has reached by `step` (inclusive): the lit part of the diagram. */
export function reached(scene: Scene, steps: FlowStep[], step: number): { nodes: Set<string>; edges: Set<string> } {
  const byEdge = new Map(scene.edges.map((e) => [e.id, e]));
  const nodes = new Set<string>();
  const edges = new Set<string>();
  for (const s of steps.slice(0, step + 1)) {
    const e = byEdge.get(s.edge);
    if (!e) continue;
    edges.add(e.id);
    if (e.from) nodes.add(e.from);
    if (e.to) nodes.add(e.to);
  }
  return { nodes, edges };
}
