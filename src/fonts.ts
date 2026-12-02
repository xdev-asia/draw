/**
 * IBM Plex is bundled, not loaded from a CDN, so that the canvas, the text measurement and the
 * exported image all use exactly the same glyphs, online or offline. The Vietnamese subset is included.
 */
const files = {
  ...import.meta.glob(
    '/node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-{latin,latin-ext,vietnamese}-{400,500,600}-normal.woff2',
    { eager: true, query: '?url', import: 'default' },
  ),
  ...import.meta.glob(
    '/node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-{latin,latin-ext,vietnamese}-{400,500}-normal.woff2',
    { eager: true, query: '?url', import: 'default' },
  ),
} as Record<string, string>;

const RANGES: Record<string, string> = {
  latin:
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext':
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
  vietnamese:
    'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB',
};

interface Face {
  family: string;
  weight: string;
  subset: string;
  url: string;
}

const faces: Face[] = Object.entries(files).flatMap(([path, url]) => {
  const m = /ibm-plex-(sans|mono)-(latin-ext|latin|vietnamese)-(\d+)-normal\.woff2$/.exec(path);
  if (!m) return [];
  return [{ family: m[1] === 'sans' ? 'IBM Plex Sans' : 'IBM Plex Mono', subset: m[2], weight: m[3], url }];
});

function css(src: (f: Face) => string): string {
  return faces
    .map(
      (f) =>
        `@font-face{font-family:"${f.family}";font-style:normal;font-weight:${f.weight};font-display:block;` +
        `src:url(${src(f)}) format("woff2");unicode-range:${RANGES[f.subset]}}`,
    )
    .join('\n');
}

export const SANS = '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif';
export const MONO = '"IBM Plex Mono", Consolas, ui-monospace, monospace';

export function installFonts(): void {
  const el = document.createElement('style');
  el.dataset.xdraw = 'fonts';
  el.textContent = css((f) => f.url);
  document.head.appendChild(el);
}

/** Resolves once every face needed to draw `text` is ready, so measurements match the render. */
export async function fontsReady(text = ''): Promise<void> {
  const sample = text || 'Aa';
  const specs = [
    `400 13px "IBM Plex Sans"`, `500 13px "IBM Plex Sans"`, `600 13px "IBM Plex Sans"`,
    `400 11px "IBM Plex Mono"`, `500 11px "IBM Plex Mono"`,
  ];
  await Promise.all(specs.map((s) => document.fonts.load(s, sample).catch(() => [])));
}

let embedded: Promise<string> | null = null;

/** The same @font-face rules with the font files inlined as data URLs, for standalone SVG and PNG. */
export function embeddedFontCss(): Promise<string> {
  embedded ??= (async () => {
    const data = new Map<string, string>();
    await Promise.all(
      faces.map(async (f) => {
        const buf = new Uint8Array(await (await fetch(f.url)).arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        data.set(f.url, `data:font/woff2;base64,${btoa(bin)}`);
      }),
    );
    return css((f) => data.get(f.url)!);
  })();
  return embedded;
}
