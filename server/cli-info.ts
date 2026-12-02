import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { resolveBin, run } from './ai.ts';

export interface ModelOption {
  id: string;
  label: string;
  efforts: string[];
  defaultEffort?: string;
}

export interface ProviderInfo {
  installed: boolean;
  version: string | null;
  loggedIn: boolean;
  /** What the CLI says about the login: account, plan, method. Shown only in this local app. */
  account: string | null;
  /** The model the CLI uses when none is passed, from the user's own CLI config. */
  defaultModel: string | null;
  defaultEffort: string | null;
  models: ModelOption[];
  /** Where the model list came from, so the UI can say how current it is. */
  source: string;
}

const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CLAUDE_ALIASES: ModelOption[] = [
  { id: 'opus', label: 'Opus (bản mới nhất)', efforts: CLAUDE_EFFORTS },
  { id: 'sonnet', label: 'Sonnet (bản mới nhất)', efforts: CLAUDE_EFFORTS },
  { id: 'haiku', label: 'Haiku (bản mới nhất)', efforts: CLAUDE_EFFORTS },
];

async function readJson(path: string): Promise<any> {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

async function version(bin: string): Promise<string | null> {
  const r = await run(bin, ['--version'], { timeoutMs: 15_000 }).catch(() => null);
  return r && r.code === 0 ? r.stdout.trim().split(/\r?\n/)[0] : null;
}

/** Same lookup order as Claude Code itself: CLAUDE_CONFIG_DIR, then ~/.claude. */
const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const codexDir = () => process.env.CODEX_HOME || join(homedir(), '.codex');

async function claudeInfo(): Promise<ProviderInfo> {
  const bin = await resolveBin('claude');
  const empty: ProviderInfo = {
    installed: false, version: null, loggedIn: false, account: null,
    defaultModel: null, defaultEffort: null, models: CLAUDE_ALIASES, source: 'alias',
  };
  if (!bin) return empty;

  const [ver, status, settings] = await Promise.all([
    version(bin),
    run(bin, ['auth', 'status'], { timeoutMs: 20_000 }).catch(() => null),
    readJson(join(claudeDir(), 'settings.json')),
  ]);
  let auth: any = null;
  try {
    auth = status ? JSON.parse(status.stdout) : null;
  } catch {
    /* older CLI without JSON status */
  }
  const plan = auth?.subscriptionType ? `gói ${auth.subscriptionType}` : auth?.authMethod === 'console' ? 'API key' : null;
  const account = [auth?.email, plan].filter(Boolean).join(' · ') || null;

  const defaultModel = typeof settings?.model === 'string' ? settings.model : null;
  const models = [...CLAUDE_ALIASES];
  if (defaultModel && !models.some((m) => m.id === defaultModel)) {
    models.unshift({ id: defaultModel, label: defaultModel, efforts: CLAUDE_EFFORTS });
  }
  return {
    installed: true,
    version: ver,
    loggedIn: auth ? !!auth.loggedIn : status?.code === 0,
    account,
    defaultModel,
    defaultEffort: typeof settings?.effortLevel === 'string' ? settings.effortLevel : null,
    models,
    source: 'alias',
  };
}

/** Top-level `key = "value"` pairs of a TOML file, stopping at the first table. */
function topLevelToml(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) break;
    const m = /^\s*([A-Za-z0-9_.-]+)\s*=\s*"([^"]*)"/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

async function codexInfo(): Promise<ProviderInfo> {
  const bin = await resolveBin('codex');
  const empty: ProviderInfo = {
    installed: false, version: null, loggedIn: false, account: null,
    defaultModel: null, defaultEffort: null, models: [], source: 'none',
  };
  if (!bin) return empty;

  const dir = codexDir();
  const [ver, status, configText, cache] = await Promise.all([
    version(bin),
    run(bin, ['login', 'status'], { timeoutMs: 20_000 }).catch(() => null),
    readFile(join(dir, 'config.toml'), 'utf8').catch(() => ''),
    readJson(join(dir, 'models_cache.json')),
  ]);
  const said = `${status?.stdout ?? ''}\n${status?.stderr ?? ''}`.trim();
  const loggedIn = status?.code === 0 && /logged in/i.test(said) && !/not logged in/i.test(said);
  const config = topLevelToml(configText);

  // models_cache.json is what Codex itself fetched for this login, so it lists exactly what the account can use.
  const models: ModelOption[] = Array.isArray(cache?.models)
    ? cache.models
        .filter((m: any) => m?.slug && m.visibility !== 'hide')
        .sort((a: any, b: any) => (a.priority ?? 0) - (b.priority ?? 0))
        .map((m: any) => ({
          id: String(m.slug),
          label: String(m.display_name || m.slug),
          efforts: Array.isArray(m.supported_reasoning_levels)
            ? m.supported_reasoning_levels.map((l: any) => String(l?.effort ?? l)).filter(Boolean)
            : [],
          defaultEffort: m.default_reasoning_level || undefined,
        }))
    : [];
  const defaultModel = config.model || null;
  if (defaultModel && !models.some((m) => m.id === defaultModel)) {
    models.unshift({ id: defaultModel, label: defaultModel, efforts: [] });
  }
  return {
    installed: true,
    version: ver,
    loggedIn,
    account: said.split(/\r?\n/).find((l) => /logged in/i.test(l))?.trim() ?? null,
    defaultModel,
    defaultEffort: config.model_reasoning_effort || null,
    models,
    source: cache?.fetched_at ? `models_cache.json · ${String(cache.fetched_at).slice(0, 10)}` : 'config.toml',
  };
}

let cached: { at: number; value: Promise<Record<'claude' | 'codex', ProviderInfo>> } | null = null;

export function providerInfo(refresh = false): Promise<Record<'claude' | 'codex', ProviderInfo>> {
  if (!refresh && cached && Date.now() - cached.at < 60_000) return cached.value;
  const value = Promise.all([claudeInfo(), codexInfo()]).then(([claude, codex]) => ({ claude, codex }));
  cached = { at: Date.now(), value };
  value.catch(() => (cached = null));
  return value;
}
