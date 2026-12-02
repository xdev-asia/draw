import type { Rect, SNode } from '../model';

export interface Guide {
  axis: 'x' | 'y';
  /** World coordinate of the guide line. */
  at: number;
  /** Extent of the line along the other axis. */
  from: number;
  to: number;
}

const xs = (r: Rect) => [r.x, r.x + r.w / 2, r.x + r.w];
const ys = (r: Rect) => [r.y, r.y + r.h / 2, r.y + r.h];

/**
 * Smart guides: snap the moving box's edges and centre to the edges and centres of the other
 * boxes when they come within `threshold`. Returns the corrected offset and the lines to draw.
 */
export function snapToOthers(
  moving: Rect, dx: number, dy: number, others: SNode[], threshold: number,
): { dx: number; dy: number; guides: Guide[] } {
  const box = { ...moving, x: moving.x + dx, y: moving.y + dy };
  let bestX: { d: number; at: number } | null = null;
  let bestY: { d: number; at: number } | null = null;
  for (const o of others) {
    for (const a of xs(box)) {
      for (const b of xs(o)) {
        const d = b - a;
        if (Math.abs(d) <= threshold && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, at: b };
      }
    }
    for (const a of ys(box)) {
      for (const b of ys(o)) {
        const d = b - a;
        if (Math.abs(d) <= threshold && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, at: b };
      }
    }
  }
  const out = { dx: dx + (bestX?.d ?? 0), dy: dy + (bestY?.d ?? 0), guides: [] as Guide[] };
  const final = { ...moving, x: moving.x + out.dx, y: moving.y + out.dy };

  // Draw every alignment that now holds on the snapped lines, across all boxes that share it.
  for (const [best, axis] of [[bestX, 'x'], [bestY, 'y']] as const) {
    if (!best) continue;
    const hits = others.filter((o) => (axis === 'x' ? xs(o) : ys(o)).some((v) => Math.abs(v - best.at) < 0.5));
    const span = [final, ...hits];
    out.guides.push(
      axis === 'x'
        ? { axis, at: best.at, from: Math.min(...span.map((r) => r.y)) - 8, to: Math.max(...span.map((r) => r.y + r.h)) + 8 }
        : { axis, at: best.at, from: Math.min(...span.map((r) => r.x)) - 8, to: Math.max(...span.map((r) => r.x + r.w)) + 8 },
    );
  }
  return out;
}
