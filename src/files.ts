import { cleanScene } from './clean';
import { autoSize } from './geometry';
import { t } from './i18n';
import { emptyScene, uid, type NodeKind, type Page, type SEdge, type SNode, type Scene, type Shape } from './model';
import { isScene } from './store';

/* ---------- images ---------- */

export interface LoadedImage {
  dataUrl: string;
  w: number;
  h: number;
}

/** Read an image file, scaled down so its long edge is at most `max` px (SVG kept as vector). */
export async function readImage(file: Blob, max = 2000): Promise<LoadedImage> {
  if (file.size > 25_000_000) throw new Error(t('err.imageTooBig'));
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error(t('err.imageUnreadable')));
      img.src = url;
    });
    const w0 = img.naturalWidth || 300;
    const h0 = img.naturalHeight || 200;
    if (file.type === 'image/svg+xml') {
      const text = await file.text();
      const clean = text.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '');
      return { dataUrl: `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(clean)))}`, w: w0, h: h0 };
    }
    const k = Math.min(1, max / Math.max(w0, h0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w0 * k));
    canvas.height = Math.max(1, Math.round(h0 * k));
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // Photos as JPEG keep documents small; screenshots and diagrams stay PNG for sharp lines.
    const photo = file.type === 'image/jpeg' && canvas.width * canvas.height > 400_000;
    return { dataUrl: canvas.toDataURL(photo ? 'image/jpeg' : 'image/png', 0.9), w: canvas.width, h: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** An image node centred on `at`, shown at most 560 px wide so it does not swamp the diagram. */
export function imageNode(img: LoadedImage, at: { x: number; y: number }, name: string): SNode {
  const k = Math.min(1, 560 / img.w, 420 / img.h);
  const w = Math.round(img.w * k);
  const h = Math.round(img.h * k);
  return { id: uid('image'), kind: 'image', label: name, image: img.dataUrl, x: Math.round(at.x - w / 2), y: Math.round(at.y - h / 2), w, h };
}

/** A PNG (base64, no prefix) of an image, at most `max` px, for sending to the AI. */
export async function imageToPngBase64(dataUrl: string, max = 1800): Promise<string> {
  const img = new Image();
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error(t('err.imageUnreadable')));
    img.src = dataUrl;
  });
  const k = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((img.naturalWidth || 800) * k));
  canvas.height = Math.max(1, Math.round((img.naturalHeight || 600) * k));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}

/* ---------- PDF ---------- */

/** The first pages of a PDF as PNG data URLs, about `max` px on the long edge. */
export async function pdfPages(file: Blob, maxPages = 3, max = 1800): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: max / Math.max(base.width, base.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    out.push(canvas.toDataURL('image/png'));
  }
  await doc.destroy();
  return out;
}

/* ---------- xdev-draw files ---------- */

/** Pages from a .xdraw.json: the current format (pages) or the older single scene. */
export function readXdraw(text: string): Page[] {
  const data = JSON.parse(text);
  // A file can come from anyone: keep only what the editor knows, flows included.
  const fix = (s: any): Scene => cleanScene(s);
  if (Array.isArray(data?.pages)) {
    const pages = data.pages.filter((p: any) => isScene(p?.scene)).map((p: any) => ({ id: uid('page'), name: String(p.name ?? ''), scene: fix(p.scene) }));
    if (pages.length) return pages;
  }
  if (isScene(data)) return [{ id: uid('page'), name: data.title || t('page.default', { n: 1 }), scene: fix(data) }];
  throw new Error(t('err.notXdraw'));
}

/* ---------- draw.io ---------- */

async function inflate(b64: string): Promise<string> {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return decodeURIComponent(await new Response(stream).text());
}

/** A draw.io label as text. Only labels that look like HTML are parsed, so "List<String>" stays whole. */
function plain(html: string): string {
  if (!html) return '';
  if (!/<\/?(div|p|br|span|b|i|u|font|strong|em|ul|ol|li|sub|sup|a|h\d)\b[^>]*>|&[a-z]+;|&#\d+;/i.test(html)) return html.trim();
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p)>/gi, '\n'), 'text/html');
  return (doc.body.textContent ?? '').replace(/\n{2,}/g, '\n').trim();
}

function styleMap(style: string): Record<string, string> {
  const m: Record<string, string> = {};
  for (const part of style.split(';')) {
    if (!part) continue;
    const i = part.indexOf('=');
    if (i < 0) m[part] = '1';
    else m[part.slice(0, i)] = part.slice(i + 1);
  }
  return m;
}

/**
 * Vendor icon shapes (AWS, Azure, GCP, Kubernetes, Cisco…) mapped to our kinds and drawn icons, by keywords
 * in the shape name. First match wins, so the specific rules come first.
 */
const ICON_RULES: [RegExp, NodeKind, string][] = [
  [/lambda|cloud_?functions?|azure_?functions?|function_app|\bfunction\b/, 'function', 'x-function'],
  [/api_?gateway|api_?management|\bapim\b|apigee/, 'gateway', 'x-api-gateway'],
  [/cloudfront|\bcdn\b|front_?door|cloud_?cdn/, 'gateway', 'x-cdn'],
  [/load_?balanc|application_load|network_load|\balb\b|\belb\b|\bnlb\b/, 'gateway', 'x-load-balancer'],
  [/route_?53|\bdns\b|cloud_?dns/, 'gateway', 'x-dns'],
  [/\bwaf\b|firewall|shield|network_security|armor/, 'gateway', 'x-firewall'],
  [/vpn|direct_?connect|express_?route|interconnect/, 'gateway', 'x-vpn'],
  [/nat_?gateway|router|transit_?gateway|internet_?gateway/, 'gateway', 'x-router'],
  [/glacier|\bs3\b|bucket|blob|cloud_?storage|object_?storage/, 'storage', 'x-object-storage'],
  [/\befs\b|file_?system|files?_?storage|filestore|\bfsx\b/, 'storage', 'x-files'],
  [/elasticache|redis|memcache|\bcache\b|memorystore/, 'cache', 'x-cache'],
  [/dynamo|cosmos|firestore|mongo|nosql|documentdb|bigtable|cassandra/, 'database', 'x-nosql'],
  [/redshift|bigquery|synapse|warehouse|snowflake/, 'database', 'x-warehouse'],
  [/lake_?formation|data_?lake|lakehouse/, 'storage', 'x-data-lake'],
  [/opensearch|elasticsearch|cognitive_?search|\bsearch\b/, 'database', 'x-search'],
  [/\brds\b|aurora|\bsql\b|postgres|mysql|maria|oracle|database|spanner|\bdb\b/, 'database', 'x-sql'],
  [/kinesis|kafka|\bmsk\b|event_?hubs?|\bstream/, 'queue', 'x-stream'],
  [/eventbridge|event_?bus|event_?grid/, 'queue', 'x-event-bus'],
  [/\bsqs\b|\bsns\b|queue|pub_?sub|service_?bus|\bmq\b|rabbit/, 'queue', 'x-queue'],
  [/step_?functions?|workflow|logic_?apps?|composer|airflow/, 'service', 'x-workflow'],
  [/\beks\b|\baks\b|\bgke\b|kubernetes|\bpod\b|k8s|openshift/, 'service', 'x-pod'],
  [/\becs\b|fargate|container|docker|cloud_?run/, 'service', 'x-container'],
  [/\bec2\b|virtual_?machine|compute_?engine|\bvm\b|instance|server/, 'service', 'x-server'],
  [/cognito|\biam\b|active_?directory|entra|identity|\bauth/, 'service', 'x-identity'],
  [/\bkms\b|key_?vault|secrets?_?manager|\bsecrets?\b/, 'storage', 'x-secrets'],
  [/certificate|\bacm\b/, 'service', 'x-certificate'],
  [/cloudwatch|monitor|metrics|grafana|prometheus|stackdriver/, 'service', 'x-metrics'],
  [/x_?ray|tracing|jaeger|zipkin/, 'service', 'x-tracing'],
  [/cloudtrail|\blogs?\b|logging/, 'storage', 'x-logs'],
  [/sagemaker|bedrock|openai|cognitive|vertex|machine_?learning|\bml\b|\bai\b/, 'service', 'x-llm'],
  [/\bses\b|email|\bmail\b/, 'external', 'x-email'],
  [/codepipeline|codebuild|devops|pipelines?|\bci\b|github|gitlab/, 'service', 'x-cicd'],
  [/mobile|phone|android|iphone|tablet/, 'client', 'x-mobile'],
  [/browser|web_?app|website|\bclient\b|desktop|laptop/, 'client', 'x-web-app'],
  [/users|user_?group|people/, 'client', 'x-users'],
  [/\buser\b|actor|person|admin/, 'client', 'x-user'],
  [/internet|\bcloud\b|saas/, 'external', 'x-external'],
];

type VertexLook = Pick<SNode, 'kind'> & { shape?: Shape; icon?: string; vendorIcon?: boolean };

/** Map a draw.io style to our kind and look, close enough to keep the meaning. */
function vertexFromStyle(s: Record<string, string>): VertexLook {
  const shape = s.shape ?? '';
  // Vendor shape names: "mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda", "mxgraph.azure.sql_database"…
  const vendor = `${shape} ${s.resIcon ?? ''} ${s.prIcon ?? ''} ${s.grIcon ?? ''}`.toLowerCase().replace(/mxgraph\.[a-z0-9]+\./g, ' ').replace(/[.\-]/g, '_');
  if ('swimlane' in s || s.container === '1' || 'group' in s || /\.(group|groupcenter)\b/i.test(shape)) return { kind: 'group' };
  if ('text' in s || shape === 'text') return { kind: 'text' };
  if (/^mxgraph\./i.test(shape) && !/mxgraph\.(flowchart|basic|arrows2?)\./i.test(shape)) {
    for (const [re, kind, icon] of ICON_RULES) if (re.test(vendor)) return { kind, icon, vendorIcon: true };
    return { kind: 'service', icon: 'x-service', vendorIcon: true };
  }
  if (/cylinder|datastore|database/i.test(shape)) return { kind: 'database', shape: 'cylinder', icon: 'none' };
  if ('ellipse' in s || shape === 'ellipse' || shape === 'doubleEllipse') return { kind: 'service', shape: 'circle', icon: 'none' };
  if ('rhombus' in s || shape === 'hexagon' || /decision/i.test(shape)) return { kind: 'service', shape: 'hexagon', icon: 'none' };
  if (shape === 'document' || shape === 'note' || /document/i.test(shape)) return { kind: 'service', shape: 'document', icon: 'none' };
  if (shape === 'cloud') return { kind: 'external', icon: 'x-external' };
  if (shape === 'umlActor' || /actor/i.test(shape)) return { kind: 'client', icon: 'x-user' };
  if (/queue/i.test(shape)) return { kind: 'queue', icon: 'none' };
  return { kind: 'service', shape: s.rounded === '1' ? 'rounded' : 'rect', icon: 'none' };
}
const hex = (v?: string) => (v && /^#[0-9a-f]{6}$/i.test(v) && !/^#f{6}$/i.test(v) ? v.toLowerCase() : undefined);

/**
 * A cell with a link, tooltip or custom data is wrapped: <UserObject id label><mxCell …/></UserObject>
 * (or <object>). Its id and label then live on the wrapper; this puts them back on the mxCell.
 */
function unwrapCells(model: Element): Element[] {
  return [...model.querySelectorAll('mxCell')].map((c) => {
    const w = c.parentElement;
    if (w && /^(UserObject|object)$/i.test(w.tagName)) {
      if (!c.getAttribute('id') && w.getAttribute('id')) c.setAttribute('id', w.getAttribute('id')!);
      if (!c.getAttribute('value') && w.getAttribute('label') != null) c.setAttribute('value', w.getAttribute('label')!);
    }
    return c;
  }).filter((c) => c.getAttribute('id'));
}

function drawioScene(model: Element, title: string): Scene {
  const all = unwrapCells(model);
  const byId = new Map(all.map((c) => [c.getAttribute('id')!, c]));
  // An edge's label is often a child cell of the edge ("edgeLabel"): it becomes the edge's label, not a box.
  const edgeLabels = new Map<string, string[]>();
  const cells = all.filter((c) => {
    const p = c.getAttribute('parent');
    if (c.getAttribute('vertex') === '1' && p && byId.get(p)?.getAttribute('edge') === '1') {
      const text = plain(c.getAttribute('value') ?? '');
      if (text) edgeLabels.set(p, [...(edgeLabels.get(p) ?? []), text]);
      return false;
    }
    return true;
  });
  const roots = new Set(cells.filter((c) => !c.getAttribute('parent') || byId.get(c.getAttribute('parent')!)?.getAttribute('parent') == null).map((c) => c.getAttribute('id')!));
  const nodes: SNode[] = [];
  const pos = new Map<string, { x: number; y: number }>();

  // Child geometry is relative to its container, so resolve parents first.
  const abs = (c: Element): { x: number; y: number } => {
    const id = c.getAttribute('id')!;
    if (pos.has(id)) return pos.get(id)!;
    const g = c.querySelector(':scope > mxGeometry');
    let x = Number(g?.getAttribute('x') ?? 0);
    let y = Number(g?.getAttribute('y') ?? 0);
    const p = c.getAttribute('parent');
    if (p && !roots.has(p) && byId.get(p)?.getAttribute('vertex') === '1') {
      const pp = abs(byId.get(p)!);
      x += pp.x;
      y += pp.y;
    }
    pos.set(id, { x, y });
    return { x, y };
  };

  const ids = new Map<string, string>();
  for (const c of cells) {
    if (c.getAttribute('vertex') !== '1') continue;
    const g = c.querySelector(':scope > mxGeometry');
    const s = styleMap(c.getAttribute('style') ?? '');
    const look = vertexFromStyle(s);
    const p = abs(c);
    const id = uid(look.kind);
    ids.set(c.getAttribute('id')!, id);
    const label = plain(c.getAttribute('value') ?? c.getAttribute('label') ?? '');
    // Pictures: only embedded ones (data URLs) are kept; a linked web image would break offline exports.
    if (('image' in s || s.shape === 'image') && /^data:image\//.test(decodeURIComponent(s.image ?? ''))) {
      const g0 = { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(Number(g?.getAttribute('width') ?? 120)), h: Math.round(Number(g?.getAttribute('height') ?? 80)) };
      nodes.push({ id, kind: 'image', label: label || 'image', image: decodeURIComponent(s.image).replace(/^(data:image\/[a-z+]+),/, '$1;base64,').replace(/;base64;base64,/, ';base64,'), ...g0 });
      continue;
    }
    const n: SNode = {
      id, kind: look.kind, label, shape: look.shape, icon: look.icon,
      x: Math.round(p.x), y: Math.round(p.y), w: Math.round(Number(g?.getAttribute('width') ?? 120)), h: Math.round(Number(g?.getAttribute('height') ?? 60)),
      color: hex(s.fillColor) ?? hex(s.strokeColor), border: s.dashed === '1' ? 'dashed' : undefined,
      align: look.kind === 'group' || look.vendorIcon ? undefined : 'middle',
      fontSize: s.fontSize && Number(s.fontSize) !== 12 ? Math.round(Number(s.fontSize)) : undefined,
    };
    if (n.kind === 'text') Object.assign(n, autoSize({ ...n, w: Math.max(n.w, 40) }), { x: n.x, y: n.y });
    if (look.vendorIcon) {
      // A 78 px vendor icon with its name underneath becomes one of our cards, centred where the icon was.
      const size = autoSize(n);
      const cx = n.x + n.w / 2;
      const cy = n.y + n.h / 2 + (s.verticalLabelPosition === 'bottom' ? 10 : 0);
      Object.assign(n, size, { x: Math.round(cx - size.w / 2), y: Math.round(cy - size.h / 2), color: undefined });
    }
    nodes.push(n);
  }
  for (const c of cells) {
    const parent = c.getAttribute('parent');
    const me = ids.get(c.getAttribute('id')!);
    if (!me || !parent || !ids.has(parent)) continue;
    const pn = nodes.find((n) => n.id === ids.get(parent));
    if (pn?.kind === 'group') nodes.find((n) => n.id === me)!.parent = pn.id;
  }

  const edges: SEdge[] = [];
  for (const c of cells) {
    if (c.getAttribute('edge') !== '1') continue;
    const s = styleMap(c.getAttribute('style') ?? '');
    const g = c.querySelector(':scope > mxGeometry');
    const pt = (as: string) => {
      const e = g?.querySelector(`mxPoint[as="${as}"]`);
      return e ? { x: Number(e.getAttribute('x') ?? 0), y: Number(e.getAttribute('y') ?? 0) } : undefined;
    };
    const from = ids.get(c.getAttribute('source') ?? '');
    const to = ids.get(c.getAttribute('target') ?? '');
    const p1 = from ? undefined : pt('sourcePoint');
    const p2 = to ? undefined : pt('targetPoint');
    if ((!from && !p1) || (!to && !p2) || (from && from === to)) continue;
    const noEnd = s.endArrow === 'none';
    const startArrow = s.startArrow && s.startArrow !== 'none';
    edges.push({
      id: uid('e'), from, to, p1, p2,
      label: [plain(c.getAttribute('value') ?? ''), ...(edgeLabels.get(c.getAttribute('id')!) ?? [])].filter(Boolean).join(' · ') || undefined,
      dashed: s.dashed === '1' || undefined,
      arrow: startArrow && !noEnd ? 'both' : noEnd ? 'none' : undefined,
      color: hex(s.strokeColor),
    });
  }
  const groups = nodes.filter((n) => n.kind === 'group');
  return { ...emptyScene('paper', title), nodes: [...groups, ...nodes.filter((n) => n.kind !== 'group')], edges };
}

/** Pages from a draw.io / diagrams.net file (.drawio, .xml), compressed or not. */
export async function readDrawio(text: string): Promise<Page[]> {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error(t('err.notDrawio'));
  const diagrams = [...xml.querySelectorAll('diagram')];
  const pages: Page[] = [];
  if (!diagrams.length) {
    const model = xml.querySelector('mxGraphModel');
    if (!model) throw new Error(t('err.notDrawio'));
    pages.push({ id: uid('page'), name: 'draw.io', scene: drawioScene(model, 'draw.io') });
  }
  for (const d of diagrams) {
    const name = d.getAttribute('name') || `draw.io ${pages.length + 1}`;
    let model = d.querySelector('mxGraphModel');
    if (!model) {
      const raw = (d.textContent ?? '').trim();
      if (!raw) continue;
      const inner = new DOMParser().parseFromString(await inflate(raw), 'application/xml');
      model = inner.querySelector('mxGraphModel');
    }
    if (model) pages.push({ id: uid('page'), name, scene: drawioScene(model, name) });
  }
  if (!pages.length) throw new Error(t('err.notDrawio'));
  return pages;
}

/** draw.io content from a clipboard or a text file: XML, URL-encoded XML, or the compressed form. Null when it is not. */
export async function drawioFromText(text: string): Promise<Page[] | null> {
  let t = text.trim();
  if (/^%3C/i.test(t)) {
    try {
      t = decodeURIComponent(t);
    } catch {
      return null;
    }
  }
  if (/<mxfile[\s>]|<mxGraphModel[\s>]/.test(t)) return readDrawio(t);
  if (/^[A-Za-z0-9+/=\s]{60,}$/.test(t)) {
    try {
      const x = await inflate(t.replace(/\s/g, ''));
      if (/<mxGraphModel/.test(x)) return readDrawio(x);
    } catch {
      /* not draw.io */
    }
  }
  return null;
}

/** The diagram draw.io embeds in the PNGs it exports ("Include a copy of my diagram"), if there is one. */
export async function pngDrawio(file: Blob): Promise<string | null> {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.length < 16 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let i = 8;
  while (i + 8 <= buf.length) {
    const len = dv.getUint32(i);
    const type = String.fromCharCode(...buf.subarray(i + 4, i + 8));
    if (type === 'IEND') break;
    if (type === 'tEXt' || type === 'zTXt') {
      const data = buf.subarray(i + 8, i + 8 + len);
      const z = data.indexOf(0);
      const key = String.fromCharCode(...data.subarray(0, Math.max(0, z)));
      if (key === 'mxfile' || key === 'mxGraphModel') {
        const text = type === 'tEXt'
          ? new TextDecoder('latin1').decode(data.subarray(z + 1))
          : await new Response(new Blob([data.subarray(z + 2)]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
        try {
          return decodeURIComponent(text);
        } catch {
          return text;
        }
      }
    }
    i += 12 + len;
  }
  return null;
}

export type Dropped =
  | { type: 'pages'; pages: Page[] }
  | { type: 'image'; image: LoadedImage; name: string }
  | { type: 'pdf'; pages: string[]; name: string };

/** Work out what a dropped or pasted file is. */
export async function readDropped(file: File): Promise<Dropped> {
  const name = file.name.replace(/\.[^.]+$/, '') || file.name;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xdraw.json') || (lower.endsWith('.json') && file.type !== 'image/svg+xml')) {
    return { type: 'pages', pages: readXdraw(await file.text()) };
  }
  if (lower.endsWith('.drawio') || lower.endsWith('.dio') || (lower.endsWith('.xml') && /mxGraphModel|mxfile/.test(await file.slice(0, 4000).text()))) {
    return { type: 'pages', pages: await readDrawio(await file.text()) };
  }
  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) return { type: 'pdf', pages: await pdfPages(file), name };
  if (lower.endsWith('.svg') && /mxfile|mxGraphModel/.test(await file.slice(0, 20000).text())) {
    // draw.io can embed the diagram in an SVG it exports.
    const m = /content="([^"]+)"/.exec(await file.text());
    if (m) return { type: 'pages', pages: await readDrawio(new DOMParser().parseFromString(`<x>${m[1]}</x>`, 'text/html').body.textContent ?? '') };
  }
  if (file.type === 'image/png' || lower.endsWith('.png')) {
    // A PNG exported by draw.io with the diagram inside opens as the diagram, editable.
    const xml = await pngDrawio(file);
    if (xml) return { type: 'pages', pages: await readDrawio(xml) };
  }
  if (file.type.startsWith('image/')) return { type: 'image', image: await readImage(file), name };
  throw new Error(t('err.unsupportedFile', { name: file.name }));
}
