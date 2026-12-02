import type { JSX } from 'react';

/** Props every icon component takes: Lucide icons, the xdev-draw set and AI-drawn icons alike. */
export interface GlyphProps {
  x?: number;
  y?: number;
  size?: number;
  color?: string;
  strokeWidth?: number;
  'aria-hidden'?: boolean;
}
export type Glyph = (p: GlyphProps) => JSX.Element;

const ALLOWED_TAGS = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'g']);
const ALLOWED_ATTRS = new Set([
  'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'points', 'fill', 'opacity',
]);

/**
 * Keep only plain shapes from SVG markup (the icon set, or an icon an AI drew): no scripts, links,
 * styles, images or event handlers can get through. Returns '' when nothing usable is left.
 */
export function sanitizeSvg(markup: string): string {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup.replace(/<\/?svg[^>]*>/gi, '')}</svg>`, 'image/svg+xml');
  if (doc.querySelector('parsererror')) return '';
  const out: string[] = [];
  const walk = (el: Element, depth: number) => {
    for (const c of [...el.children]) {
      const tag = c.tagName.toLowerCase();
      if (!ALLOWED_TAGS.has(tag) || depth > 3) continue;
      const attrs = [...c.attributes]
        .filter((a) => ALLOWED_ATTRS.has(a.name) && !/[<>"]|url\(|javascript:/i.test(a.value))
        .filter((a) => a.name !== 'fill' || a.value === 'currentColor' || a.value === 'none')
        .map((a) => `${a.name}="${a.value}"`)
        .join(' ');
      if (tag === 'g') {
        const inner: string[] = [];
        const before = out.length;
        walk(c, depth + 1);
        inner.push(...out.splice(before));
        out.push(`<g>${inner.join('')}</g>`);
      } else {
        out.push(`<${tag} ${attrs}/>`);
      }
    }
  };
  walk(doc.documentElement, 0);
  return out.join('');
}

/**
 * A component that draws stroke-only 24-grid markup, like a Lucide icon. The markup goes into the page as is:
 * pass only the built-in set or markup that went through sanitizeSvg (cleanGlyph).
 */
export function markupGlyph(markup: string): Glyph {
  return function MarkupGlyph({ x, y, size = 24, color = 'currentColor', strokeWidth = 1.75, ...rest }: GlyphProps) {
    return (
      <svg
        x={x} y={y} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} color={color}
        strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden={rest['aria-hidden']}
        dangerouslySetInnerHTML={{ __html: markup }}
      />
    );
  };
}
