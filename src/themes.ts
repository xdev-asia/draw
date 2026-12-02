export type ThemeId = 'paper' | 'mono' | 'blueprint' | 'graphite' | 'midnight';

export interface Theme {
  id: ThemeId;
  name: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  stroke: string;
  edge: string;
  group: string;
  accent: string;
  accentSoft: string;
  warn: string;
  warnSoft: string;
  /** Hard offset shadow, like a print mis-registration. null for flat themes. */
  shadow: string | null;
  /** A soft light around boxes, for screens and projectors (Midnight). Exports keep it. */
  glow?: string;
  grid: string;
}

/**
 * Each theme uses one ink, one accent and one warning color. Color carries meaning (tone),
 * never decoration, which is most of what keeps a diagram from looking generated.
 */
export const THEMES: Record<ThemeId, Theme> = {
  paper: {
    id: 'paper', name: 'Paper',
    bg: '#F5F2EA', surface: '#FFFDF8', ink: '#1F1D1A', muted: '#6B655B',
    stroke: '#2B2824', edge: '#3A362F', group: '#90887C',
    // Warn is a crimson, not an amber: next to the burnt-orange accent an amber nearly vanishes for red-green
    // colour blindness (ΔE 3.7 → 52 under a deuteranope simulation). Group borders reach 3:1 against the page.
    accent: '#B8400E', accentSoft: '#FBE8DC', warn: '#A3125E', warnSoft: '#F8E1EE',
    shadow: 'rgba(43,40,36,0.16)', grid: '#D9D3C5',
  },
  mono: {
    id: 'mono', name: 'Mono',
    bg: '#FFFFFF', surface: '#FFFFFF', ink: '#111111', muted: '#5F5F5F',
    stroke: '#111111', edge: '#111111', group: '#939393',
    accent: '#0B4FD6', accentSoft: '#E9F0FE', warn: '#B42318', warnSoft: '#FDECEA',
    shadow: null, grid: '#E2E2E2',
  },
  blueprint: {
    id: 'blueprint', name: 'Blueprint',
    bg: '#0E2440', surface: '#122C4D', ink: '#EAF1FA', muted: '#93ADCB',
    stroke: '#A9C2DE', edge: '#A9C2DE', group: '#517196',
    // Soft fills apart in hue and lightness, so a deuteranope still tells accent from warn (ΔE 3.5 → 24.6).
    accent: '#FFD166', accentSoft: '#3D3A26', warn: '#FF8F7A', warnSoft: '#3A2840',
    shadow: null, grid: '#1B3657',
  },
  graphite: {
    id: 'graphite', name: 'Graphite',
    bg: '#17181B', surface: '#1F2125', ink: '#ECECE8', muted: '#9B9B94',
    stroke: '#6A6D75', edge: '#8A8D95', group: '#64666B',
    accent: '#7FD4AC', accentSoft: '#20302A', warn: '#F0B35A', warnSoft: '#33291A',
    shadow: null, grid: '#26282D',
  },
  // For presenting on a screen or a projector: deep navy, boxes that glow a little, a bright cyan accent.
  midnight: {
    id: 'midnight', name: 'Midnight',
    bg: '#0A0F1E', surface: '#111934', ink: '#EAF0FF', muted: '#8F9CC6',
    stroke: '#4A5C9E', edge: '#5F72B8', group: '#53608C',
    accent: '#38D3F5', accentSoft: '#10304A', warn: '#FBBF24', warnSoft: '#33280F',
    shadow: null, glow: 'rgba(96, 126, 255, 0.55)', grid: '#172142',
  },
};

export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

const DARK: Record<ThemeId, boolean> = { paper: false, mono: false, blueprint: true, graphite: true, midnight: true };

export const isDark = (t: Theme) => DARK[t.id];

/** Near-black or white, whichever reads better on `hex` (a warning badge, a step number). */
export function inkOn(hex: string): string {
  const [r, g, b] = rgb(hex).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? '#111111' : '#FFFFFF';
}

/** Base hues of the named node colours. Each theme derives a fill, a border and an icon colour from them. */
export const HUES: Record<string, string> = {
  gray: '#6B7280', blue: '#2563EB', teal: '#0D9488', green: '#16A34A',
  yellow: '#CA8A04', orange: '#EA580C', red: '#DC2626', purple: '#7C3AED',
};

function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** `a` blended towards `b` by `t` (0..1). */
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return '#' + x.map((c, i) => Math.round(c + (y[i] - c) * t).toString(16).padStart(2, '0')).join('');
}

export function hueOf(color: string | undefined): string | null {
  if (!color) return null;
  if (HUES[color]) return HUES[color];
  return /^#[0-9a-f]{6}$/i.test(color) ? color : null;
}

/**
 * A custom node colour as this theme draws it: a soft tint for the fill, a strong border and icon,
 * so a coloured node still sits in the theme instead of looking pasted on.
 */
export function nodeColors(t: Theme, color: string | undefined): { fill: string; stroke: string; icon: string } | null {
  const hue = hueOf(color);
  if (!hue) return null;
  return DARK[t.id]
    ? { fill: mix(t.surface, hue, 0.26), stroke: mix(hue, '#ffffff', 0.35), icon: mix(hue, '#ffffff', 0.45) }
    : { fill: mix(t.surface, hue, 0.12), stroke: mix(hue, '#000000', 0.12), icon: hue };
}
