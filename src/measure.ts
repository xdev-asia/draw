import { MONO, SANS } from './fonts';

export const FONT = {
  label: { css: `600 13px ${SANS}`, size: 13, weight: 600, family: SANS, line: 17, track: 0 },
  detail: { css: `400 10.5px ${MONO}`, size: 10.5, weight: 400, family: MONO, line: 14, track: 0 },
  group: { css: `500 10.5px ${MONO}`, size: 10.5, weight: 500, family: MONO, line: 14, track: 0.9 },
  note: { css: `400 12px ${SANS}`, size: 12, weight: 400, family: SANS, line: 17, track: 0 },
  edge: { css: `400 10.5px ${MONO}`, size: 10.5, weight: 400, family: MONO, line: 14, track: 0 },
  title: { css: `600 19px ${SANS}`, size: 19, weight: 600, family: SANS, line: 24, track: 0 },
  /** The line under the title: the kind of diagram and its scope. */
  subtitle: { css: `500 12px ${MONO}`, size: 12, weight: 500, family: MONO, line: 16, track: 0 },
  /** The numbered steps and the key under the diagram. */
  key: { css: `400 12px ${SANS}`, size: 12, weight: 400, family: SANS, line: 16, track: 0 },
} as const;
export interface FontSpec {
  css: string;
  size: number;
  weight: number;
  family: string;
  line: number;
  track: number;
}

const sized = new Map<string, FontSpec>();

/** The same face at another size, with a line height to match. */
export function resized(base: FontSpec, size: number, weight = base.weight): FontSpec {
  if (size === base.size && weight === base.weight) return base;
  const key = `${base.family}|${size}|${weight}`;
  let f = sized.get(key);
  if (!f) {
    f = { ...base, size, weight, css: `${weight} ${size}px ${base.family}`, line: Math.round(size * 1.32) };
    sized.set(key, f);
  }
  return f;
}

/** Free text (the Text tool) defaults to 16 px medium. */
export const TEXT_DEFAULT = 16;

let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

/** Fonts finished loading after some widths were cached: forget them. */
export function resetMeasureCache(): void {
  cache.clear();
}

export function textWidth(text: string, font: FontSpec): number {
  const key = font.css + '\u0000' + text;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  ctx ??= document.createElement('canvas').getContext('2d')!;
  ctx.font = font.css;
  const w = ctx.measureText(text).width + font.track * text.length;
  cache.set(key, w);
  return w;
}

/** Greedy word wrap. Explicit line breaks are kept; a single word longer than the line is not split. */
export function wrapText(text: string, font: FontSpec, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, font) > maxWidth) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out.length ? out : [''];
}

export function blockWidth(lines: string[], font: FontSpec): number {
  return lines.reduce((m, l) => Math.max(m, textWidth(l, font)), 0);
}
