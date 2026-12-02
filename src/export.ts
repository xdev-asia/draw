import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { embeddedFontCss, fontsReady } from './fonts';
import { sceneBounds } from './geometry';
import type { Scene } from './model';
import { SceneView } from './render/SceneView';
import { useStore } from './store';
import { t } from './i18n';
import { THEMES } from './themes';

const PAD = 64;
/** Browsers refuse canvases beyond roughly this many pixels on a side. */
const MAX_SIDE = 16000;

export interface ExportOptions {
  transparent: boolean;
}

/** A standalone SVG: fonts inlined, no editor chrome, sized to the drawing plus a margin. */
export async function buildSvg(scene: Scene, opts: ExportOptions, pixelWidth?: number): Promise<{ svg: string; w: number; h: number }> {
  await fontsReady(scene.title + scene.nodes.map((n) => n.label + (n.detail ?? '')).join(''));
  const b = sceneBounds(scene);
  const w = Math.ceil(b.w + PAD * 2);
  const h = Math.ceil(b.h + PAD * 2);
  const outW = pixelWidth ?? w;
  const outH = Math.round((outW / w) * h);
  const body = renderToStaticMarkup(createElement(SceneView, { scene }));
  const bg = opts.transparent ? '' : `<rect x="${b.x - PAD}" y="${b.y - PAD}" width="${w}" height="${h}" fill="${THEMES[scene.theme].bg}"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="${b.x - PAD} ${b.y - PAD} ${w} ${h}">` +
    `<defs><style>${await embeddedFontCss()}</style></defs>${bg}${body}</svg>`;
  return { svg, w: outW, h: outH };
}

export type PngSize = { longEdge: number } | { scale: number };

/**
 * Rasterize at the target size directly from vector, so a 4K export is drawn at 4K
 * rather than scaled up from the screen.
 */
export async function buildPng(scene: Scene, size: PngSize, opts: ExportOptions): Promise<{ blob: Blob; w: number; h: number }> {
  const base = await buildSvg(scene, opts);
  let scale = 'scale' in size ? size.scale : size.longEdge / Math.max(base.w, base.h);
  scale = Math.min(scale, MAX_SIDE / Math.max(base.w, base.h));
  const { svg, w, h } = await buildSvg(scene, opts, Math.round(base.w * scale));

  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(t('err.svgRender')));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error(t('err.pngTooBig'));
    return { blob, w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The diagram as a PNG a vision model can read: about 1800 px on the long edge, opaque background. */
export async function pngBase64(scene: Scene): Promise<string> {
  const { blob } = await buildPng(scene, { longEdge: 1800 }, { transparent: false });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function fileStem(scene: Scene): string {
  const stem = scene.title
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return stem || 'diagram';
}

/** The whole document (every page) as one .xdraw.json file. */
export function saveDocFile(): void {
  const doc = useStore.getState().doc();
  const current = doc.pages.find((p) => p.id === doc.pageId)!.scene;
  const body = JSON.stringify({ xdraw: 2, pageId: doc.pageId, pages: doc.pages }, null, 1);
  download(new Blob([body], { type: 'application/json' }), `${fileStem(current)}.xdraw.json`);
}