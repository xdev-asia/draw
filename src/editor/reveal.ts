import type { Scene } from '../model';

/**
 * The diagram builds itself on screen: boxes rise in from left to right, then each arrow draws from its source to its
 * target once both ends are there. Used when the AI has drawn a diagram and when a presentation opens. Web Animations
 * only (nothing is left on the elements afterwards), skipped with reduced motion. Answers how long it takes, in ms.
 */
export function reveal(svg: SVGSVGElement | null, scene: Scene): number {
  if (!svg || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return 0;
  const ease = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
  const nodes = scene.nodes.filter((n) => !n.hidden);
  // Left to right (then top to bottom), as a diagram is read; groups first, under what they hold.
  const order = [...nodes].sort((a, b) => (a.kind === 'group' ? 0 : 1) - (b.kind === 'group' ? 0 : 1) || a.x - b.x || a.y - b.y);
  const step = Math.min(60, 900 / Math.max(1, order.length));
  const at = new Map<string, number>();
  let end = 0;
  order.forEach((n, i) => {
    const delay = Math.round(i * step);
    at.set(n.id, delay);
    const el = svg.querySelector<SVGGElement>(`[data-node-id="${CSS.escape(n.id)}"]`);
    if (!el) return;
    el.style.transformBox = 'fill-box';
    el.style.transformOrigin = 'center';
    const frames = n.kind === 'group'
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: 'translateY(14px) scale(0.94)' }, { opacity: 1, transform: 'none' }];
    el.animate(frames, { duration: 520, delay, easing: ease, fill: 'backwards' });
    end = Math.max(end, delay + 520);
  });
  for (const e of scene.edges) {
    const g = svg.querySelector<SVGGElement>(`[data-edge-id="${CSS.escape(e.id)}"]`);
    if (!g) continue;
    const delay = Math.max(at.get(e.from ?? '') ?? 0, at.get(e.to ?? '') ?? 0) + 260;
    const line = g.querySelectorAll('path')[1] as SVGPathElement | undefined;
    if (line && !line.getAttribute('stroke-dasharray')) {
      const len = line.getTotalLength();
      line.animate(
        [{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }],
        { duration: 560, delay, easing: ease, fill: 'backwards' },
      );
    } else if (line) {
      line.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay, fill: 'backwards' });
    }
    // The arrowhead and the label come in as the line arrives.
    for (const el of g.querySelectorAll('polygon, rect, text')) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: delay + 420, fill: 'backwards' });
    }
    end = Math.max(end, delay + 700);
  }
  return end;
}
