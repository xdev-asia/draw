import type { Rect } from '../model';
import { useStore, type View } from '../store';

/**
 * Camera moves for Run flow's guided mode: smooth zoom-and-pan between views (van Wijk & Nuij, "Smooth and
 * efficient zooming and panning", the curve d3-zoom uses), which zooms out on the way when the next view is far, so
 * the viewer never loses their place. Any view change made by someone else (a wheel, a pan) ends the flight.
 */

const RHO = Math.SQRT2;
const cosh = (x: number) => ((x = Math.exp(x)) + 1 / x) / 2;
const sinh = (x: number) => ((x = Math.exp(x)) - 1 / x) / 2;
const tanh = (x: number) => ((x = Math.exp(2 * x)) - 1) / (x + 1);

/** [centre x, centre y, visible width] in world units → the interpolator and its natural length. */
function interpolateZoom(p0: [number, number, number], p1: [number, number, number]) {
  const [ux0, uy0, w0] = p0;
  const [ux1, uy1, w1] = p1;
  const dx = ux1 - ux0;
  const dy = uy1 - uy0;
  const d2 = dx * dx + dy * dy;
  let at: (t: number) => [number, number, number];
  let S: number;
  if (d2 < 1e-12) {
    S = Math.log(w1 / w0) / RHO;
    at = (t) => [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(RHO * t * S)];
  } else {
    const d1 = Math.sqrt(d2);
    const b0 = (w1 * w1 - w0 * w0 + 4 * d2) / (2 * w0 * 2 * d1);
    const b1 = (w1 * w1 - w0 * w0 - 4 * d2) / (2 * w1 * 2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    S = (r1 - r0) / RHO;
    at = (t) => {
      const s = t * S;
      const c0 = cosh(r0);
      const u = (w0 / (2 * d1)) * (c0 * tanh(RHO * s + r0) - sinh(r0));
      return [ux0 + u * dx, uy0 + u * dy, (w0 * c0) / cosh(RHO * s + r0)];
    };
  }
  return { at, length: Math.abs(S) };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * The band of the canvas the diagram can use while the player is open, in canvas pixels: below the player bar
 * (top), above the subtitles and the toolbar (bottom). Measured, so it follows the layout at any width.
 */
export function freeArea(): { w: number; top: number; h: number } {
  const { viewport } = useStore.getState();
  const canvas = document.querySelector('svg.canvas')?.getBoundingClientRect();
  if (!canvas) return { w: viewport.w, top: 0, h: viewport.h };
  let top = 0;
  let bottom = viewport.h;
  // A presentation's title card covers the top while it is up.
  for (const el of document.querySelectorAll('.flow-player, .flow-subtitle, .toolbar, .present-title.show')) {
    const r = el.getBoundingClientRect();
    if (!r.height) continue;
    const t = r.top - canvas.top;
    const b = r.bottom - canvas.top;
    if (t + r.height / 2 < viewport.h / 2) top = Math.max(top, b + 8);
    else bottom = Math.min(bottom, t - 8);
  }
  // A very short window: use the whole canvas rather than a sliver.
  if (bottom - top < 160) return { w: viewport.w, top: 0, h: viewport.h };
  return { w: viewport.w, top, h: bottom - top };
}

/** The view that shows `box` in the free band, with room around it, never closer than `maxZoom`. */
export function viewFor(box: Rect, maxZoom = 1.6): View {
  const area = freeArea();
  const padX = Math.min(140, area.w * 0.12);
  const padY = Math.min(80, area.h * 0.12);
  const zoom = Math.max(0.1, Math.min(maxZoom, (area.w - padX * 2) / Math.max(box.w, 1), (area.h - padY * 2) / Math.max(box.h, 1)));
  return { zoom, x: area.w / 2 - (box.x + box.w / 2) * zoom, y: area.top + area.h / 2 - (box.y + box.h / 2) * zoom };
}

let flight: { cancel: () => void } | null = null;

export function cancelFlight() {
  flight?.cancel();
  flight = null;
}

/**
 * Fly from the current view to `to`. Resolves true on arrival, false when cancelled or when the user took over the
 * view. `speed` shortens the flight like the player's speed does; reduced motion jumps straight there.
 */
export function flyTo(to: View, speed = 1): Promise<boolean> {
  cancelFlight();
  const st = useStore.getState();
  const from = st.view;
  const { w } = st.viewport;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Views as [centre x, centre y, visible width] in world units, centred on the free band.
  const area = freeArea();
  const cy = area.top + area.h / 2;
  const asP = (v: View): [number, number, number] => [(w / 2 - v.x) / v.zoom, (cy - v.y) / v.zoom, w / v.zoom];
  const p0 = asP(from);
  const p1 = asP(to);
  const { at, length } = interpolateZoom(p0, p1);
  const ms = reduced ? 0 : Math.min(1500, Math.max(450, length * 700)) / Math.max(0.5, speed);
  if (ms === 0 || (Math.abs(from.zoom - to.zoom) < 1e-3 && Math.hypot(from.x - to.x, from.y - to.y) < 1)) {
    st.setView(to);
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let raf = 0;
    let last = from;
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      unsub();
      if (flight === me) flight = null;
      resolve(ok);
    };
    // Someone else moved the view (wheel, pan, fit): the flight gives way.
    const unsub = useStore.subscribe((s) => {
      if (s.view !== last) finish(false);
    });
    const me = { cancel: () => finish(false) };
    flight = me;
    const t0 = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      const [ux, uy, vw] = at(ease(t));
      const zoom = w / vw;
      last = t >= 1 ? to : { zoom, x: w / 2 - ux * zoom, y: cy - uy * zoom };
      useStore.getState().setView(last);
      if (t >= 1) finish(true);
      else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}
