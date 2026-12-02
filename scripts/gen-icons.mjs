// Ask the local Codex CLI to draw xdev-draw's icon set, in parallel batches.
// Usage: node gen-icons.mjs [only-these-names,comma,separated]
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// Raw drafts go next to this script; review them, then copy the good ones into src/xicons.ts.
const out = process.env.XICONS_OUT || join(here, 'icons-raw');
mkdirSync(out, { recursive: true });

const ICONS = {
  // node kinds
  client: 'a person in front of a small screen: the generic user-facing client',
  service: 'a deployable backend service: an isometric cube or a box with a small lid',
  gateway: 'an entry gateway: two vertical posts joined by a top beam (a gate), with one horizontal arrow passing between the posts from left to right; symmetric and centred',
  database: 'a classic database cylinder with two horizontal bands',
  cache: 'a fast cache: a short cylinder with a lightning bolt on it',
  queue: 'a message queue: three equal small rectangles in a horizontal row, followed by a right-pointing arrow head after the last one',
  storage: 'object storage: an open-top bucket with a band',
  function: 'a serverless function: a curly f-of-x like a math function sign inside a rounded square',
  worker: 'a background worker: a gear with a small arrow looping around it',
  external: 'an external system: a cloud outline with an arrow pointing out of it',
  group: 'a boundary: a dashed rounded rectangle with a small tab label at top-left',
  note: 'an annotation: a sticky note with a folded corner and two text lines',
  text: 'a text tool: a capital T with serifs',
  image: 'an image: a frame with a mountain and a sun',
  // people and clients
  user: 'a single person: head circle and shoulders',
  users: 'two people, one slightly behind the other',
  admin: 'a person with a small gear at the bottom right',
  'web-app': 'a browser window with three dots in its top bar and a content block',
  mobile: 'a smartphone with a notch and a home bar',
  desktop: 'a desktop monitor on a stand',
  iot: 'an IoT device: a small chip with an antenna emitting two waves',
  partner: 'a partner organisation: two simple rectangular buildings side by side, the right one shorter, each with two small window lines, joined by a short horizontal link at the bottom',
  // network and edge
  dns: 'DNS: a globe with a small magnifier or a pin over it',
  cdn: 'a CDN: a globe with three small dots/nodes around its edge connected by lines',
  'load-balancer': 'a load balancer: one line on the left splitting into three arrows to the right',
  'api-gateway': 'an API gateway: a doorway with angle brackets < > inside',
  firewall: 'a firewall: a simple brick wall of three rows (a rectangle with two horizontal lines and offset short vertical joints); no shield',
  proxy: 'a reverse proxy: two opposite horizontal arrows passing through a vertical bar',
  vpn: 'a VPN: a tunnel arch with a small padlock inside',
  router: 'a router: a flat box with two antennas and three ports',
  // compute
  api: 'an API: curly braces { } with a dot in between',
  microservice: 'microservices: three small hexagons clustered together',
  container: 'a container: a shipping container with vertical ribs',
  pod: 'a cluster: an outline hexagon containing three small outline circles arranged in a triangle; light and airy, lots of empty space',
  server: 'a server: two stacked rack units with status dots',
  cron: 'a scheduled job: a clock face with a circular arrow around it',
  batch: 'a batch job: three stacked sheets with a small play triangle',
  workflow: 'a workflow: three small squares connected by orthogonal arrows',
  // data
  sql: 'a relational database: a cylinder with a small table grid in front',
  nosql: 'a document database: a cylinder with a small document with braces in front',
  search: 'a search index: a magnifier over three horizontal lines',
  'object-storage': 'object storage: a simple bucket (trapezoid, wider at top, with an elliptical rim) containing two small squares; no dots',
  files: 'file storage: a folder with a small tab',
  warehouse: 'a data warehouse: a house outline with a pitched roof; inside, three horizontal shelf lines; nothing else',
  'data-lake': 'a data lake: a cylinder with wavy water lines',
  'vector-db': 'a vector database: a cylinder with three small dots connected by lines (a tiny graph)',
  document: 'a document: a page with a folded corner and three text lines',
  // messaging
  stream: 'an event stream: three parallel wavy lines with an arrow head',
  'event-bus': 'an event bus: a long horizontal bar with three short vertical taps up and down',
  webhook: 'a webhook: a hook shape connected to a small circle with an arrow',
  email: 'an email: an envelope',
  sms: 'an SMS: a speech bubble with three dots',
  push: 'a push notification: a bell with a small dot at its top right',
  // security
  identity: 'an identity provider: an ID card with a person silhouette and two lines',
  secrets: 'a secret store: a vault/safe with a round dial',
  kms: 'a key management service: a key overlapping a small padlock',
  certificate: 'a certificate: a page with a ribbon badge at the bottom',
  audit: 'an audit log: a clipboard with a check mark and lines',
  // observability
  logs: 'logs: a scroll/sheet with four lines of different lengths',
  metrics: 'metrics: three vertical bars of different heights on a baseline',
  tracing: 'distributed tracing: a waterfall of four horizontal spans offset in steps',
  alerting: 'alerting: a siren/beacon with two rays on each side',
  dashboard: 'a dashboard: a gauge semicircle with a needle',
  cicd: 'CI/CD: an infinity loop with an arrow head',
  // ai
  llm: 'a large language model: a chip with a small sparkle star',
  agent: 'an AI agent: a friendly robot head with an antenna',
  embedding: 'embeddings: an arrow pointing into a small grid of dots',
  rag: 'retrieval augmented generation: a document plus a magnifier plus a small sparkle',
  'model-serving': 'model serving: a chip with three arrows going out to the right',
  // business
  payment: 'a payment: a credit card with a stripe',
  wallet: 'a wallet with a clasp',
  cart: 'a shopping cart',
  order: 'an order: a receipt with a zigzag bottom edge and lines',
  shipping: 'shipping: a delivery truck',
  map: 'a map pin on a folded map',
  bank: 'a bank: a classical building with a pediment and four columns',
  report: 'a report: a page with a rising line chart',
  // cloud and infrastructure
  cloud: 'a generic cloud: one simple cloud outline, nothing inside',
  region: 'a cloud region: a cloud outline with a small map pin inside it',
  vpc: 'a virtual private cloud: a cloud outline with a small padlock inside it',
  subnet: 'a subnet: a rounded rectangle divided into a 2 by 2 grid of cells',
  'data-center': 'a data centre: a tall server rack cabinet (a tall rounded rectangle) holding three stacked rack units, each unit a small rounded rectangle with one solid dot, on two short feet',
  'on-prem': 'on-premises: a simple office building drawn as a tall rectangle with a flat roof, two columns of short horizontal window lines, and a door at the bottom centre, standing on a ground line',
  cluster: 'a cluster: three small rounded squares arranged in a triangle, joined to each other by short lines',
  'block-storage': 'block storage: a hard disk drive, a rounded rectangle with a circle (the platter) and a short line at the bottom',
  backup: 'a backup: a database cylinder with a circular counter-clockwise arrow at its bottom right',
  replica: 'replication: two small database cylinders side by side with a right-pointing arrow between them',
  shard: 'sharding: a database cylinder cut by two vertical lines into three equal slices',
  registry: 'a container or artifact registry: three small cubes stacked as a pyramid, two at the bottom and one on top',
  autoscaling: 'autoscaling: a small square in the bottom-left corner of a bigger square, with a diagonal arrow pointing out to the top-right',
  'service-mesh': 'a service mesh: four small circles at the corners of a square, joined by the four sides and both diagonals',
  sidecar: 'a sidecar: a large rounded rectangle with a smaller rounded rectangle attached to its right side',
  config: 'configuration: three horizontal slider lines, each with a small round knob at a different position',
  'feature-flag': 'a feature flag: a flag on a pole',
  terminal: 'a terminal: a window with a > prompt and an underscore cursor',
  // development
  'code-repo': 'a code repository: a folder with angle brackets < > on its front',
  code: 'source code: angle brackets with a forward slash between them, </>',
  build: 'a build step: a single wrench drawn diagonally',
  test: 'tests: a laboratory flask with a check mark inside it',
  deploy: 'a deployment: a simple rocket pointing to the top right with a small flame',
  package: 'a package or artifact: a closed cardboard box in a three-quarter view with a tape line across its top',
  developer: 'a developer: a person (head and shoulders) behind an open laptop',
  // network
  internet: 'the internet: a globe with one vertical meridian ellipse and one horizontal equator line',
  wifi: 'wireless: three concentric arcs above a small dot',
  'cell-tower': 'a mobile network: a radio mast (an A-shaped tower) with signal arcs on both sides of its top',
  websocket: 'a websocket: two short vertical bars with two parallel horizontal arrows between them, the upper pointing right and the lower pointing left',
  pubsub: 'publish/subscribe: one circle on the left with three arrows fanning out to three small circles on the right',
  'dead-letter': 'a dead-letter queue: a tray (an open-top box seen from the front, wider than tall) holding one envelope, with a bold X over the envelope; big shapes that read at 16 px',
  discovery: 'service discovery: a compass, a circle with a diamond-shaped needle',
  'rate-limit': 'rate limiting: an hourglass',
  // data
  etl: 'ETL (extract, transform, load): a large funnel filling most of the icon, two short lines entering its wide top, and one short arrow coming out of its narrow spout pointing down; no more than four elements',
  pipeline: 'a data pipeline: two large rounded squares (about 6 px) on the left and right, joined by a thick horizontal pipe made of two parallel lines, with a right-pointing arrow head inside the pipe; big shapes that read at 16 px',
  analytics: 'analytics: a pie chart with one slice slightly pulled out',
  notebook: 'a notebook: a spiral-bound notebook with two text lines on its page',
  'feature-store': 'a feature store: a database cylinder with a small 2 by 2 grid of squares in front of it',
  'graph-db': 'a graph database: four small circles joined by lines into a small network (one in the centre, three around it)',
  'time-series': 'a time-series database: a database cylinder with a small zigzag line chart in front of it',
  'stream-processing': 'stream processing: three parallel wavy lines on the left half entering a rounded square on the right half, which contains a small lightning bolt; the lines stop at the square',
  // security
  token: 'an access token: a ticket with a semicircular notch on each side and a small star in the middle',
  mfa: 'multi-factor authentication: a smartphone with a check mark on its screen',
  permissions: 'permissions / RBAC: a person (head and shoulders) with a small shield containing a check mark at the bottom right',
  shield: 'security protection: a shield with a check mark inside',
  encryption: 'encryption: a padlock with a keyhole',
  fingerprint: 'biometrics: a fingerprint drawn as three nested arcs',
  incident: 'an incident: a warning triangle with an exclamation mark',
  'health-check': 'a health check: a heart outline with a pulse line across it',
  // devices
  laptop: 'a laptop: an open screen above a flat keyboard base',
  tablet: 'a tablet: a rounded rectangle in portrait with a small home dot',
  watch: 'a smartwatch: a rounded square face with short straps above and below',
  pos: 'a point-of-sale terminal: a handheld card reader with a small screen and a keypad of four dots',
  atm: 'an ATM: a machine with a screen in the upper half and a cash slot below',
  kiosk: 'a self-service kiosk: a tall portrait screen (taller than wide) at the top, on a narrow vertical post, on a wide flat base; it must not look like a desktop monitor',
  camera: 'a security camera: a camera body on a wall mount arm',
  sensor: 'a sensor: a small circle with two arcs on each side (signal waves)',
  printer: 'a printer with a sheet of paper coming out of the top',
  vehicle: 'a vehicle: a car seen from the side with two wheels',
  // business
  shop: 'a shop: a storefront with a scalloped awning and a door',
  inventory: 'inventory: three boxes stacked on a pallet (two below, one on top)',
  invoice: 'an invoice: a page with a folded corner, a small coin circle at the top left and three lines',
  crm: 'a CRM: a contact card with a person (head and shoulders) on the left and two lines on the right',
  support: 'customer support: a headset with a microphone arm',
  chat: 'chat: two overlapping speech bubbles',
  calendar: 'a calendar: a page with two rings at the top and a grid of four dots',
  catalog: 'a product catalog: a grid of four small rounded squares',
  discount: 'a discount: a price tag with a small hole',
  rating: 'a rating: a five-point star outline',
  subscription: 'a subscription: a credit card with a circular renew arrow at its bottom right corner',
  video: 'video: a screen with a play triangle in the middle',
  recommendation: 'recommendations: a thumbs up',
  ledger: 'a ledger: an open book with lines on both pages',
  // ai
  prompt: 'a prompt: a speech bubble containing a short text cursor bar and one line',
  guardrail: 'an AI guardrail: a shield with a small four-point sparkle inside',
  'knowledge-base': 'a knowledge base: an open book',
  ocr: 'OCR: a document with three text lines, inside four scanning corner brackets',
  speech: 'speech: a microphone on a stand',
  vision: 'computer vision: an eye',
  training: 'model training: chart axes (an L shape: a vertical line on the left and a horizontal line at the bottom) with a smooth loss curve that starts high at the left, drops quickly and flattens out to the right, ending in a small solid dot',
  tool: 'a tool for an AI agent: a puzzle piece',
  evaluation: 'evaluation: a clipboard with two check marks and lines',
};

const STYLE = `You draw icons for a system-design diagram tool. Return ONLY a JSON object, no prose, no markdown fences.
Each key is an icon name from the list; each value is a string with the inner SVG elements of a 24x24 icon.

Style, followed strictly so the set looks like one family:
- viewBox 0 0 24 24. Keep every shape within 2..22 on both axes (2 px padding). Optical centre at 12,12.
- Outline only. The root <svg> sets fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"
  stroke-linejoin="round", so do NOT set fill, stroke, stroke-width, class, style or transform on your elements.
  Exception: a tiny solid dot may use <circle r="1" fill="currentColor"/> (at most two per icon).
- Allowed elements only: path, circle, rect, line, polyline, polygon, ellipse. Use rx="2" on rectangles
  (rx="1" when small). Coordinates may use .5 steps; use whole or half numbers only.
- Simple and geometric: 2 to 7 elements. Strokes never closer than 2 px to each other, no tiny details.
- No text, no letters except where the description asks, no brand logos, no emoji.
- Consistent weight and size across the set: the main shape spans about 16-20 px.`;

const names = (process.argv[2] ? process.argv[2].split(',') : Object.keys(ICONS)).filter((n) => ICONS[n]);
const BATCH = 13;
const batches = [];
for (let i = 0; i < names.length; i += BATCH) batches.push(names.slice(i, i + BATCH));

function runCodex(prompt, file) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    const c = spawn('codex', ['exec', '--skip-git-repo-check', '--ephemeral', '--color', 'never', '-s', 'read-only',
      '-c', 'model_reasoning_effort=medium', '-C', out, '-o', file, '-'], { env, windowsHide: true });
    let err = '';
    c.stderr.on('data', (d) => (err += d));
    c.on('close', (code) => resolve({ code, err }));
    c.stdin.end(prompt);
  });
}

const t0 = Date.now();
await Promise.all(batches.map(async (batch, i) => {
  const list = batch.map((n) => `- ${n}: ${ICONS[n]}`).join('\n');
  const file = join(out, `batch-${Date.now()}-${i}.txt`);
  const r = await runCodex(`${STYLE}\n\nIcons to draw:\n${list}\n`, file);
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try {
    const obj = JSON.parse(json);
    writeFileSync(join(out, `${process.argv[2] ? 'fix' : 'icons'}-${Date.now()}-${batch[0]}.json`), JSON.stringify(obj, null, 1));
    console.log(`batch ${i + 1}/${batches.length}: ${Object.keys(obj).length} icons (${Math.round((Date.now() - t0) / 1000)}s)`);
  } catch {
    console.log(`batch ${i + 1} FAILED (exit ${r.code}): ${(text || r.err).slice(-300)}`);
  }
}));
console.log('done');
