import { create } from 'zustand';
import { cleanGlyph, cleanImage } from './clean';
import type { NodeKind, SNode, Shape } from './model';

/**
 * A ready-made node in the palette. `kind` keeps the meaning (and what the AI sees); `icon`, `shape`,
 * `color` and `border` only change how it looks.
 */
export interface Preset {
  id: string;
  label: string;
  labelEn?: string;
  kind: NodeKind;
  icon?: string;
  shape?: Shape;
  color?: string;
  iconColor?: string;
  border?: 'solid' | 'dashed';
  detail?: string;
  image?: string;
  glyph?: string;
  w?: number;
  h?: number;
}

export interface Category {
  id: string;
  label: string;
  labelEn?: string;
  items: Preset[];
}

const p = (id: string, label: string, labelEn: string, kind: NodeKind, icon?: string, extra: Partial<Preset> = {}): Preset => ({ id, label, labelEn, kind, icon, ...extra });

/** Built-in presets. Icons are the Codex-drawn `x-` set (src/xicons.ts). */
export const CATEGORIES: Category[] = [
  {
    id: 'basic', label: 'Cơ bản', labelEn: 'Basics', items: [
      p('service', 'Service', 'Service', 'service', 'x-service'),
      p('group', 'Nhóm', 'Group', 'group'),
      p('note', 'Ghi chú', 'Note', 'note'),
      p('text', 'Văn bản', 'Text', 'text'),
      p('external', 'Hệ thống ngoài', 'External system', 'external', 'x-external'),
      p('text-box', 'Hộp chữ', 'Text box', 'service', 'none', { shape: 'rect' }),
    ],
  },
  {
    id: 'client', label: 'Người dùng & client', labelEn: 'People & clients', items: [
      p('user', 'Người dùng', 'User', 'client', 'x-user'),
      p('users', 'Nhóm người dùng', 'Users', 'client', 'x-users'),
      p('admin', 'Quản trị viên', 'Admin', 'client', 'x-admin'),
      p('web', 'Web app', 'Web app', 'client', 'x-web-app'),
      p('mobile', 'Mobile app', 'Mobile app', 'client', 'x-mobile'),
      p('desktop', 'Desktop app', 'Desktop app', 'client', 'x-desktop'),
      p('iot', 'Thiết bị IoT', 'IoT device', 'client', 'x-iot'),
      p('partner', 'Đối tác', 'Partner', 'client', 'x-partner'),
    ],
  },
  {
    id: 'edge', label: 'Mạng & edge', labelEn: 'Network & edge', items: [
      p('dns', 'DNS', 'DNS', 'gateway', 'x-dns'),
      p('cdn', 'CDN', 'CDN', 'gateway', 'x-cdn'),
      p('lb', 'Load balancer', 'Load balancer', 'gateway', 'x-load-balancer'),
      p('api-gw', 'API gateway', 'API gateway', 'gateway', 'x-api-gateway'),
      p('waf', 'WAF / Firewall', 'WAF / Firewall', 'gateway', 'x-firewall'),
      p('proxy', 'Reverse proxy', 'Reverse proxy', 'gateway', 'x-proxy'),
      p('vpn', 'VPN', 'VPN', 'gateway', 'x-vpn'),
      p('router', 'Router / NAT', 'Router / NAT', 'gateway', 'x-router'),
      p('internet', 'Internet', 'Internet', 'external', 'x-internet'),
      p('wifi', 'Wi-Fi', 'Wi-Fi', 'gateway', 'x-wifi'),
      p('cell', 'Mạng di động', 'Mobile network', 'external', 'x-cell-tower'),
      p('websocket', 'WebSocket', 'WebSocket', 'gateway', 'x-websocket'),
      p('ratelimit', 'Rate limiter', 'Rate limiter', 'gateway', 'x-rate-limit'),
    ],
  },
  {
    id: 'infra', label: 'Hạ tầng & cloud', labelEn: 'Cloud & infrastructure', items: [
      p('cloud', 'Cloud', 'Cloud', 'external', 'x-cloud'),
      p('region', 'Region', 'Region', 'group', 'x-region'),
      p('vpc', 'VPC', 'VPC', 'group', 'x-vpc'),
      p('subnet', 'Subnet', 'Subnet', 'group', 'x-subnet'),
      p('cluster', 'Cluster', 'Cluster', 'service', 'x-cluster'),
      p('datacenter', 'Data center', 'Data center', 'service', 'x-data-center'),
      p('onprem', 'On-premise', 'On-premises', 'external', 'x-on-prem'),
      p('block', 'Block storage', 'Block storage', 'storage', 'x-block-storage'),
      p('backup', 'Backup', 'Backup', 'storage', 'x-backup'),
      p('replica', 'Replica', 'Replica', 'database', 'x-replica'),
      p('shard', 'Shard', 'Shard', 'database', 'x-shard'),
      p('registry', 'Registry', 'Registry', 'storage', 'x-registry'),
      p('autoscale', 'Autoscaling', 'Autoscaling', 'service', 'x-autoscaling'),
      p('mesh', 'Service mesh', 'Service mesh', 'gateway', 'x-service-mesh'),
      p('sidecar', 'Sidecar', 'Sidecar', 'service', 'x-sidecar'),
      p('discovery', 'Service discovery', 'Service discovery', 'service', 'x-discovery'),
      p('config', 'Cấu hình', 'Config', 'storage', 'x-config'),
      p('flag', 'Feature flag', 'Feature flag', 'service', 'x-feature-flag'),
    ],
  },
  {
    id: 'compute', label: 'Compute', labelEn: 'Compute', items: [
      p('api', 'API', 'API', 'service', 'x-api'),
      p('microservice', 'Microservice', 'Microservice', 'service', 'x-microservice'),
      p('container', 'Container', 'Container', 'service', 'x-container'),
      p('pod', 'Kubernetes', 'Kubernetes', 'service', 'x-pod', { shape: 'hexagon' }),
      p('vm', 'Server / VM', 'Server / VM', 'service', 'x-server'),
      p('function', 'Function', 'Function', 'function', 'x-function'),
      p('cron', 'Cron job', 'Cron job', 'function', 'x-cron'),
      p('worker', 'Worker', 'Worker', 'worker', 'x-worker'),
      p('batch', 'Batch job', 'Batch job', 'worker', 'x-batch'),
      p('workflow', 'Workflow', 'Workflow', 'service', 'x-workflow'),
    ],
  },
  {
    id: 'data', label: 'Dữ liệu', labelEn: 'Data', items: [
      p('sql', 'SQL database', 'SQL database', 'database', 'x-sql'),
      p('nosql', 'NoSQL', 'NoSQL', 'database', 'x-nosql'),
      p('cache', 'Cache', 'Cache', 'cache', 'x-cache'),
      p('search', 'Search', 'Search', 'database', 'x-search'),
      p('object', 'Object storage', 'Object storage', 'storage', 'x-object-storage'),
      p('files', 'File storage', 'File storage', 'storage', 'x-files'),
      p('warehouse', 'Data warehouse', 'Data warehouse', 'database', 'x-warehouse'),
      p('lake', 'Data lake', 'Data lake', 'storage', 'x-data-lake'),
      p('vector', 'Vector DB', 'Vector DB', 'database', 'x-vector-db'),
      p('doc', 'Tài liệu / file', 'Document', 'storage', 'x-document', { shape: 'document' }),
      p('graph', 'Graph DB', 'Graph DB', 'database', 'x-graph-db'),
      p('tsdb', 'Time-series DB', 'Time-series DB', 'database', 'x-time-series'),
      p('feature-store', 'Feature store', 'Feature store', 'database', 'x-feature-store'),
      p('etl', 'ETL', 'ETL', 'worker', 'x-etl'),
      p('pipeline', 'Data pipeline', 'Data pipeline', 'worker', 'x-pipeline'),
      p('stream-proc', 'Xử lý stream', 'Stream processing', 'worker', 'x-stream-processing'),
      p('analytics', 'Analytics', 'Analytics', 'service', 'x-analytics'),
      p('notebook', 'Notebook', 'Notebook', 'client', 'x-notebook'),
    ],
  },
  {
    id: 'messaging', label: 'Messaging', labelEn: 'Messaging', items: [
      p('queue', 'Queue', 'Queue', 'queue', 'x-queue'),
      p('stream', 'Topic / stream', 'Topic / stream', 'queue', 'x-stream'),
      p('bus', 'Event bus', 'Event bus', 'queue', 'x-event-bus'),
      p('webhook', 'Webhook', 'Webhook', 'function', 'x-webhook'),
      p('email', 'Email', 'Email', 'external', 'x-email'),
      p('sms', 'SMS', 'SMS', 'external', 'x-sms'),
      p('push', 'Push', 'Push', 'external', 'x-push'),
      p('pubsub', 'Pub/Sub', 'Pub/Sub', 'queue', 'x-pubsub'),
      p('dlq', 'Dead-letter queue', 'Dead-letter queue', 'queue', 'x-dead-letter'),
      p('chat', 'Chat', 'Chat', 'service', 'x-chat'),
    ],
  },
  {
    id: 'security', label: 'Bảo mật', labelEn: 'Security', items: [
      p('idp', 'Identity provider', 'Identity provider', 'service', 'x-identity'),
      p('secrets', 'Secret store', 'Secret store', 'storage', 'x-secrets'),
      p('kms', 'KMS', 'KMS', 'service', 'x-kms'),
      p('cert', 'Chứng chỉ', 'Certificate', 'service', 'x-certificate'),
      p('audit', 'Audit log', 'Audit log', 'storage', 'x-audit'),
      p('token', 'Token', 'Token', 'service', 'x-token'),
      p('mfa', 'MFA', 'MFA', 'service', 'x-mfa'),
      p('rbac', 'Phân quyền', 'Permissions', 'service', 'x-permissions'),
      p('shield', 'Chống DDoS', 'DDoS protection', 'gateway', 'x-shield'),
      p('encrypt', 'Mã hóa', 'Encryption', 'service', 'x-encryption'),
      p('biometric', 'Sinh trắc học', 'Biometrics', 'service', 'x-fingerprint'),
    ],
  },
  {
    id: 'ops', label: 'Quan sát', labelEn: 'Observability', items: [
      p('logs', 'Logs', 'Logs', 'storage', 'x-logs'),
      p('metrics', 'Metrics', 'Metrics', 'service', 'x-metrics'),
      p('tracing', 'Tracing', 'Tracing', 'service', 'x-tracing'),
      p('alert', 'Alerting', 'Alerting', 'service', 'x-alerting'),
      p('dashboard', 'Dashboard', 'Dashboard', 'client', 'x-dashboard'),
      p('ci', 'CI / CD', 'CI / CD', 'service', 'x-cicd'),
      p('health', 'Health check', 'Health check', 'service', 'x-health-check'),
      p('incident', 'Sự cố', 'Incident', 'service', 'x-incident', { color: 'red' }),
    ],
  },
  {
    id: 'dev', label: 'Phát triển', labelEn: 'Development', items: [
      p('developer', 'Lập trình viên', 'Developer', 'client', 'x-developer'),
      p('repo', 'Code repo', 'Code repo', 'storage', 'x-code-repo'),
      p('code', 'Mã nguồn', 'Source code', 'service', 'x-code'),
      p('build', 'Build', 'Build', 'worker', 'x-build'),
      p('test', 'Test', 'Test', 'worker', 'x-test'),
      p('deploy', 'Deploy', 'Deploy', 'worker', 'x-deploy'),
      p('package', 'Package / artifact', 'Package / artifact', 'storage', 'x-package'),
      p('terminal', 'Terminal / CLI', 'Terminal / CLI', 'client', 'x-terminal'),
    ],
  },
  {
    id: 'devices', label: 'Thiết bị', labelEn: 'Devices', items: [
      p('laptop', 'Laptop', 'Laptop', 'client', 'x-laptop'),
      p('tablet', 'Máy tính bảng', 'Tablet', 'client', 'x-tablet'),
      p('watch', 'Đồng hồ thông minh', 'Smartwatch', 'client', 'x-watch'),
      p('pos', 'Máy POS', 'POS terminal', 'client', 'x-pos'),
      p('atm', 'ATM', 'ATM', 'client', 'x-atm'),
      p('kiosk', 'Kiosk', 'Kiosk', 'client', 'x-kiosk'),
      p('camera', 'Camera', 'Camera', 'client', 'x-camera'),
      p('sensor', 'Cảm biến', 'Sensor', 'client', 'x-sensor'),
      p('printer', 'Máy in', 'Printer', 'client', 'x-printer'),
      p('vehicle', 'Phương tiện', 'Vehicle', 'client', 'x-vehicle'),
    ],
  },
  {
    id: 'ai', label: 'AI', labelEn: 'AI', items: [
      p('llm', 'LLM', 'LLM', 'external', 'x-llm'),
      p('agent', 'AI agent', 'AI agent', 'service', 'x-agent'),
      p('embed', 'Embedding', 'Embedding', 'worker', 'x-embedding'),
      p('rag', 'RAG pipeline', 'RAG pipeline', 'worker', 'x-rag'),
      p('model', 'Model serving', 'Model serving', 'service', 'x-model-serving'),
      p('prompt', 'Prompt', 'Prompt', 'service', 'x-prompt'),
      p('guardrail', 'Guardrail', 'Guardrail', 'service', 'x-guardrail'),
      p('kb', 'Knowledge base', 'Knowledge base', 'database', 'x-knowledge-base'),
      p('ocr', 'OCR', 'OCR', 'worker', 'x-ocr'),
      p('speech', 'Giọng nói / STT', 'Speech / STT', 'service', 'x-speech'),
      p('vision', 'Thị giác máy', 'Computer vision', 'service', 'x-vision'),
      p('training', 'Huấn luyện model', 'Model training', 'worker', 'x-training'),
      p('tool', 'Tool / plugin', 'Tool / plugin', 'service', 'x-tool'),
      p('eval', 'Đánh giá model', 'Evaluation', 'worker', 'x-evaluation'),
    ],
  },
  {
    id: 'business', label: 'Nghiệp vụ', labelEn: 'Business', items: [
      p('payment', 'Thanh toán', 'Payments', 'external', 'x-payment'),
      p('wallet', 'Ví', 'Wallet', 'service', 'x-wallet'),
      p('cart', 'Giỏ hàng', 'Cart', 'service', 'x-cart'),
      p('order', 'Đơn hàng', 'Orders', 'service', 'x-order'),
      p('shipping', 'Giao vận', 'Shipping', 'external', 'x-shipping'),
      p('map', 'Bản đồ', 'Maps', 'external', 'x-map'),
      p('bank', 'Ngân hàng', 'Bank', 'external', 'x-bank'),
      p('report', 'Báo cáo', 'Reports', 'service', 'x-report'),
      p('shop', 'Cửa hàng', 'Shop', 'client', 'x-shop'),
      p('inventory', 'Kho hàng', 'Inventory', 'service', 'x-inventory'),
      p('invoice', 'Hóa đơn', 'Invoices', 'service', 'x-invoice'),
      p('crm', 'CRM', 'CRM', 'service', 'x-crm'),
      p('support', 'Chăm sóc khách hàng', 'Customer support', 'service', 'x-support'),
      p('calendar', 'Lịch / đặt chỗ', 'Calendar / booking', 'service', 'x-calendar'),
      p('catalog', 'Danh mục sản phẩm', 'Product catalog', 'service', 'x-catalog'),
      p('promo', 'Khuyến mãi', 'Promotions', 'service', 'x-discount'),
      p('rating', 'Đánh giá', 'Reviews', 'service', 'x-rating'),
      p('subscription', 'Gói thuê bao', 'Subscriptions', 'service', 'x-subscription'),
      p('video', 'Video', 'Video', 'service', 'x-video'),
      p('reco', 'Gợi ý', 'Recommendations', 'service', 'x-recommendation'),
      p('ledger', 'Sổ cái', 'Ledger', 'database', 'x-ledger'),
    ],
  },
  {
    id: 'shapes', label: 'Hình khối', labelEn: 'Shapes', items: [
      p('shape-rect', 'Chữ nhật', 'Rectangle', 'service', 'none', { shape: 'rect' }),
      p('shape-rounded', 'Bo góc', 'Rounded', 'service', 'none', { shape: 'rounded' }),
      p('shape-pill', 'Viên thuốc', 'Pill', 'service', 'none', { shape: 'pill' }),
      p('shape-circle', 'Tròn', 'Circle', 'service', 'none', { shape: 'circle' }),
      p('shape-hexagon', 'Lục giác', 'Hexagon', 'service', 'none', { shape: 'hexagon' }),
      p('shape-cylinder', 'Hình trụ', 'Cylinder', 'service', 'none', { shape: 'cylinder' }),
      p('shape-document', 'Tài liệu', 'Document', 'service', 'none', { shape: 'document' }),
    ],
  },
];

/** A preset's name in the current language; the user's own templates keep the name they were saved with. */
export const presetLabel = (p: Preset, lang: 'vi' | 'en') => (lang === 'en' && p.labelEn ? p.labelEn : p.label);
export const categoryLabel = (c: Category, lang: 'vi' | 'en') => (lang === 'en' && c.labelEn ? c.labelEn : c.label);

/** Lower case without accents, so "nguoi dung" finds "Người dùng". */
export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

/** Products people type when they look for a preset: "kafka" finds Topic / stream, "postgres" finds SQL. */
const TAGS: Record<string, string> = {
  sql: 'postgres postgresql mysql mariadb sql server mssql oracle rds aurora',
  nosql: 'mongodb dynamodb cassandra couchbase cosmos firestore',
  cache: 'redis memcached valkey elasticache',
  search: 'elasticsearch opensearch solr meilisearch algolia',
  object: 's3 minio gcs blob azure storage',
  files: 'nfs efs sharepoint',
  warehouse: 'bigquery snowflake redshift clickhouse synapse',
  lake: 'hdfs delta iceberg databricks',
  vector: 'pinecone qdrant milvus pgvector weaviate chroma',
  graph: 'neo4j neptune',
  tsdb: 'influxdb timescaledb prometheus',
  queue: 'rabbitmq sqs activemq',
  stream: 'kafka kinesis pulsar redpanda',
  bus: 'eventbridge nats event grid',
  pubsub: 'sns google pub/sub',
  dlq: 'dlq',
  lb: 'nginx haproxy alb elb nlb',
  'api-gw': 'kong apigee tyk',
  proxy: 'nginx envoy traefik caddy',
  cdn: 'cloudflare cloudfront akamai fastly',
  dns: 'route53 cloudflare',
  waf: 'cloudflare waf',
  vpn: 'wireguard openvpn',
  pod: 'k8s kubernetes eks aks gke',
  container: 'docker',
  vm: 'ec2 compute engine',
  function: 'lambda cloud functions azure functions serverless',
  cron: 'scheduler',
  worker: 'consumer celery sidekiq',
  workflow: 'temporal step functions camunda',
  idp: 'keycloak auth0 okta cognito oauth sso oidc',
  secrets: 'vault secrets manager',
  logs: 'elk loki splunk cloudwatch',
  metrics: 'prometheus datadog',
  tracing: 'jaeger zipkin opentelemetry tempo',
  alert: 'pagerduty alertmanager opsgenie',
  dashboard: 'grafana kibana',
  ci: 'jenkins github actions gitlab ci argo',
  repo: 'git github gitlab bitbucket',
  registry: 'harbor ecr docker hub artifactory nexus',
  deploy: 'argocd helm spinnaker',
  etl: 'airflow spark dbt nifi',
  'stream-proc': 'flink spark streaming kafka streams',
  analytics: 'mixpanel amplitude google analytics',
  mesh: 'istio linkerd',
  discovery: 'consul eureka',
  config: 'consul etcd',
  flag: 'launchdarkly unleash flagsmith',
  llm: 'gpt openai claude gemini',
  model: 'triton vllm sagemaker',
  payment: 'stripe vnpay momo paypal',
  email: 'smtp ses sendgrid',
  sms: 'twilio',
  push: 'fcm apns firebase',
  websocket: 'socket.io signalr',
  map: 'google maps mapbox',
  crm: 'salesforce hubspot',
};

/** Categories cut down to the presets matching a search, in both languages, by kind, icon, category or product. */
export function searchCategories(cats: Category[], query: string): Category[] {
  const q = norm(query.trim());
  if (!q) return cats;
  return cats
    .map((c) => ({ ...c, items: c.items.filter((p) => norm(`${p.label} ${p.labelEn ?? ''} ${p.kind} ${p.icon ?? ''} ${c.label} ${c.labelEn ?? ''} ${TAGS[p.id] ?? ''}`).includes(q)) }))
    .filter((c) => c.items.length);
}

/* ---------- recently added, for the right-click picker ---------- */

const RECENT_KEY = 'xdev-draw:recent-presets:v1';

export function recentPresets(mine: Preset[]): Preset[] {
  let ids: string[] = [];
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    if (Array.isArray(v)) ids = v.filter((x) => typeof x === 'string');
  } catch {
    /* private window */
  }
  const all = new Map([...mine, ...CATEGORIES.flatMap((c) => c.items)].map((p) => [p.id, p]));
  return ids.map((id) => all.get(id)).filter((p): p is Preset => !!p).slice(0, 6);
}

export function noteRecent(id: string) {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    const ids = [id, ...(Array.isArray(v) ? v : []).filter((x) => x !== id)].slice(0, 12);
    localStorage.setItem(RECENT_KEY, JSON.stringify(ids));
  } catch {
    /* not remembered */
  }
}
/* ---------- the user's own templates ---------- */

const KEY = 'xdev-draw:library:v1';

function load(): Preset[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v)
      ? v.filter((x) => x && typeof x.label === 'string' && typeof x.kind === 'string').map((x) => ({ ...x, glyph: cleanGlyph(x.glyph), image: cleanImage(x.image) }))
      : [];
  } catch {
    return [];
  }
}

interface LibraryState {
  mine: Preset[];
  save(n: SNode): Preset;
  remove(id: string): void;
}

export const useLibrary = create<LibraryState>((set, get) => ({
  mine: load(),
  save(n) {
    const preset: Preset = {
      id: `mine-${Date.now().toString(36)}`,
      label: n.label || n.kind, kind: n.kind, icon: n.icon, glyph: n.glyph, shape: n.shape, color: n.color, iconColor: n.iconColor, border: n.border,
      detail: n.detail, image: n.image, w: n.w, h: n.h,
    };
    const mine = [preset, ...get().mine].slice(0, 60);
    set({ mine });
    try {
      localStorage.setItem(KEY, JSON.stringify(mine));
    } catch {
      /* a large logo can exceed the quota; the template still lives until reload */
    }
    return preset;
  },
  remove(id) {
    const mine = get().mine.filter((x) => x.id !== id);
    set({ mine });
    try {
      localStorage.setItem(KEY, JSON.stringify(mine));
      // Remembered, so syncing with the account (src/cloud.ts) does not bring it back from another device.
      localStorage.setItem(REMOVED_KEY, JSON.stringify([...libraryRemoved().filter((x) => x !== id), id].slice(-300)));
    } catch {
      /* ignore */
    }
  },
}));

const REMOVED_KEY = 'xdev-draw:library-removed:v1';

/** Ids of templates removed on this device. */
export function libraryRemoved(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(REMOVED_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The templates as merged with the account's (src/cloud.ts), cleaned the way stored ones are. */
export function setLibrary(list: Preset[]) {
  const mine = list
    .filter((x) => x && typeof x.id === 'string' && typeof x.label === 'string' && typeof x.kind === 'string')
    .map((x) => ({ ...x, glyph: cleanGlyph(x.glyph), image: cleanImage(x.image) }))
    .slice(0, 60);
  useLibrary.setState({ mine });
  try {
    localStorage.setItem(KEY, JSON.stringify(mine));
  } catch {
    /* too large for this browser's storage: kept until reload */
  }
}

export const PRESET_MIME = 'application/x-xdraw-preset';
