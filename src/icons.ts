import {
  Activity, Bell, Bot, Box, Boxes, Clock, Cloud, Container, Cpu, CreditCard, Database, FileText,
  Gauge, GitBranch, Globe, HardDrive, KeyRound, Layers, ListOrdered, Lock, Mail, MessagesSquare,
  Monitor, Network, Scale, Search, Server, Shield, Smartphone, User, Users, Waypoints, Webhook,
  Workflow, Zap, icons as ALL,
} from 'lucide-react';
import { cleanGlyph } from './clean';
import { markupGlyph, type Glyph } from './glyph';
import { KIND_ICON, type SNode } from './model';
import { XICONS } from './xicons';

/**
 * Short names the AI contract has always used (server/prompt.ts). They win over Lucide's own names,
 * so `list` stays the numbered list and `key` the round key.
 */
const LEGACY: Record<string, unknown> = {
  user: User, users: Users, monitor: Monitor, smartphone: Smartphone, globe: Globe, server: Server,
  database: Database, 'hard-drive': HardDrive, layers: Layers, zap: Zap, cloud: Cloud, shield: Shield,
  lock: Lock, key: KeyRound, network: Network, waypoints: Waypoints, scale: Scale, mail: Mail,
  messages: MessagesSquare, list: ListOrdered, cpu: Cpu, box: Box, boxes: Boxes, 'file-text': FileText,
  search: Search, activity: Activity, gauge: Gauge, bell: Bell, 'credit-card': CreditCard,
  'git-branch': GitBranch, clock: Clock, bot: Bot, webhook: Webhook, workflow: Workflow,
  container: Container,
};

const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([a-zA-Z])(\d)/g, '$1-$2').toLowerCase();

/** Every icon by name: the xdev-draw set (`x-…`), then Lucide by its kebab-case name. */
const BY_NAME = new Map<string, Glyph>();
for (const [k, v] of Object.entries(ALL)) BY_NAME.set(kebab(k), v as unknown as Glyph);
for (const [k, v] of Object.entries(LEGACY)) BY_NAME.set(k, v as Glyph);
for (const [k, v] of Object.entries(XICONS)) BY_NAME.set(k, markupGlyph(v));

export const XICON_NAMES = Object.keys(XICONS).sort();
export const ALL_ICON_NAMES = [...XICON_NAMES, ...[...BY_NAME.keys()].filter((n) => !n.startsWith('x-')).sort()];

export function resolveIcon(name: string | undefined): Glyph | null {
  return name ? BY_NAME.get(name) ?? null : null;
}

/** The kind's default icon: the drawn set when it has one, Lucide otherwise. */
export function kindIcon(kind: SNode['kind']): string {
  const x = `x-${kind}`;
  return XICONS[x] ? x : KIND_ICON[kind];
}

const custom = new Map<string, Glyph | null>();

/**
 * The glyph a node shows, or null for no icon (or when it shows an uploaded logo instead).
 * A group shows one beside its label only when one was picked for it (a VPC, a region).
 */
export function iconFor(n: SNode): Glyph | null {
  if (n.icon === 'none' || n.kind === 'note' || n.kind === 'text' || n.kind === 'image') return null;
  if (n.kind === 'group' && !n.icon && !n.glyph) return null;
  if (n.glyph) {
    // Cleaned again here, whatever path the node came in by: this markup goes into the page.
    let g = custom.get(n.glyph);
    if (g === undefined) {
      const safe = cleanGlyph(n.glyph);
      custom.set(n.glyph, (g = safe ? markupGlyph(safe) : null));
    }
    if (g) return g;
  }
  return resolveIcon(n.icon) ?? (n.kind === 'group' ? null : resolveIcon(kindIcon(n.kind)));
}

export function hasGlyph(n: SNode): boolean {
  if (n.kind === 'note' || n.kind === 'group' || n.kind === 'text' || n.kind === 'image') return false;
  return !!n.image || iconFor(n) !== null;
}
