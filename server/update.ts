import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * The version this server runs and, for a copy put on this machine by the installer, updates: it checks the site it
 * was installed from (install.json, written by install.ps1 / install.sh) for a newer version.json, tells the page,
 * and updates by running that site's installer again in update mode (no browser, the download checked against the
 * sha256 that version.json gives). With automatic updates on (the default), it does so by itself when no AI run is
 * going. The dev server and VS Code have no install.json, so none of this runs there.
 */

export interface VersionInfo {
  name: string;
  version: string;
  build: number | null;
  commit: string | null;
  date: string;
  download?: { sha256: string; size: number };
}

export interface UpdateStatus {
  installed: boolean;
  current: VersionInfo;
  latest: VersionInfo | null;
  available: boolean;
  auto: boolean;
  state: 'idle' | 'checking' | 'updating';
  checkedAt: string | null;
  error: string | null;
  source: string | null;
}

/** Below zero when `a` is older than `b`: by version (x.y.z), then by build number (as src/version.ts). */
export function compareVersions(a: Pick<VersionInfo, 'version' | 'build'>, b: Pick<VersionInfo, 'version' | 'build'>): number {
  const pa = a.version.split(/[.+-]/).slice(0, 3).map((n) => Number(n) || 0);
  const pb = b.version.split(/[.+-]/).slice(0, 3).map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return (a.build ?? 0) - (b.build ?? 0);
}

const readJson = (file: string): any => {
  try {
    // Windows PowerShell 5.1 writes UTF-8 with a byte order mark (install.ps1's install.json).
    return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
};

function asVersion(v: any): VersionInfo | null {
  if (!v || typeof v.version !== 'string' || !/^\d+\.\d+\.\d+/.test(v.version)) return null;
  const out: VersionInfo = {
    name: 'xdev-draw',
    version: v.version,
    build: Number.isInteger(v.build) && v.build >= 0 ? v.build : null,
    commit: typeof v.commit === 'string' && /^[0-9a-f]{4,40}$/i.test(v.commit) ? v.commit.slice(0, 12) : null,
    date: typeof v.date === 'string' ? v.date.slice(0, 40) : '',
  };
  if (v.download && typeof v.download.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(v.download.sha256)) {
    out.download = { sha256: v.download.sha256.toLowerCase(), size: Number(v.download.size) || 0 };
  }
  return out;
}

/** The running build: dist/version.json; package.json's version as "dev" when there is no build. */
export function readVersion(appRoot: string): VersionInfo {
  const built = asVersion(readJson(join(appRoot, 'dist', 'version.json')));
  if (built) return built;
  const pkg = readJson(join(appRoot, 'package.json'));
  return { name: 'xdev-draw', version: typeof pkg?.version === 'string' ? pkg.version : '0.0.0', build: null, commit: null, date: '' };
}

/** Only an https site (or this machine, for tests) can be a source: it ends up in a shell command. */
const SAFE_SOURCE = /^(https:\/\/[a-z0-9.-]+(:\d{1,5})?|http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?)(\/[a-z0-9._~\-/]*)?$/i;
const CHECK_EVERY = 6 * 3600_000;
const RETRY_BUSY = 10 * 60_000;
const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
const shQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

// No constructor parameter properties here: Node runs this file with type stripping only (the installed app), which
// does not support them.
export class Updater {
  readonly current: VersionInfo;
  readonly source: string | null;
  private readonly port: number;
  private readonly dir: string;
  private latest: VersionInfo | null = null;
  private checkedAt: string | null = null;
  private error: string | null = null;
  private state: UpdateStatus['state'] = 'idle';
  private auto: boolean;

  constructor(appRoot: string, port: number) {
    this.port = port;
    this.current = readVersion(appRoot);
    const install = readJson(join(appRoot, 'install.json'));
    const src = typeof install?.source === 'string' ? install.source.replace(/\/+$/, '') : '';
    this.source = SAFE_SOURCE.test(src) ? src : null;
    // Settings live next to the app folder, so an update (which replaces app/) keeps them.
    this.dir = dirname(appRoot);
    this.auto = readJson(join(this.dir, 'settings.json'))?.autoUpdate !== false;
  }

  get installed() {
    return !!this.source;
  }

  status(): UpdateStatus {
    return {
      installed: this.installed,
      current: this.current,
      latest: this.latest,
      available: !!this.latest && compareVersions(this.latest, this.current) > 0,
      auto: this.auto,
      state: this.state,
      checkedAt: this.checkedAt,
      error: this.error,
      source: this.source,
    };
  }

  setAuto(on: boolean) {
    this.auto = on;
    try {
      const file = join(this.dir, 'settings.json');
      writeFileSync(file, JSON.stringify({ ...(readJson(file) ?? {}), autoUpdate: on }, null, 1));
    } catch {
      /* kept for this run */
    }
  }

  /** Ask the source for its version.json. Cached for an hour unless `force`. */
  async check(force = false): Promise<UpdateStatus> {
    if (!this.source || this.state !== 'idle') return this.status();
    if (!force && this.checkedAt && Date.now() - Date.parse(this.checkedAt) < 3600_000) return this.status();
    this.state = 'checking';
    try {
      const res = await fetch(`${this.source}/version.json?t=${Date.now()}`, { signal: AbortSignal.timeout(10_000), headers: { 'cache-control': 'no-cache' } });
      if (!res.ok) throw new Error(`version.json: HTTP ${res.status}`);
      const v = asVersion(await res.json());
      if (!v) throw new Error('version.json: not a version');
      this.latest = v;
      this.error = null;
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
    } finally {
      this.checkedAt = new Date().toISOString();
      this.state = 'idle';
    }
    return this.status();
  }

  /**
   * Run the source's installer again, detached: it stops this server, puts the new app in place and starts it.
   * Its output goes to update.log next to the app.
   */
  apply(): UpdateStatus {
    if (!this.source || this.state === 'updating') return this.status();
    this.state = 'updating';
    const log = join(this.dir, 'update.log');
    const env: NodeJS.ProcessEnv = { ...process.env, XDRAW_SOURCE: this.source, XDRAW_PORT: String(this.port), XDRAW_UPDATE: '1' };
    try {
      if (process.platform === 'win32') {
        // PowerShell started detached straight from node gets no console and quits without running; started without
        // detaching it would sit in node's job object and die with this server, half-way through. wscript (no console
        // needed) starts it hidden instead, outside the job, as the Startup launcher starts the app.
        const ps = `& { irm ${quote(`${this.source}/install.ps1`)} | iex } *>&1 | Out-File -FilePath ${quote(log)} -Encoding utf8`;
        const cmd = `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "${ps}"`;
        const vbs = join(this.dir, 'update.vbs');
        // UTF-16 with a BOM, so a non-ASCII user folder reaches PowerShell intact.
        writeFileSync(vbs, '﻿' + `CreateObject("WScript.Shell").Run "${cmd.replace(/"/g, '""')}", 0, False\r\n`, 'utf16le');
        spawn('wscript.exe', [vbs], { detached: true, stdio: 'ignore', windowsHide: true, env }).unref();
      } else {
        const sh = `curl -fsSL ${shQuote(`${this.source}/install.sh`)} | bash > ${shQuote(log)} 2>&1`;
        // Under systemd the installer must not live in this service's cgroup: stopping the service would kill it.
        const systemd = !!process.env.INVOCATION_ID && spawnSync('systemd-run', ['--version'], { stdio: 'ignore' }).status === 0;
        if (systemd) {
          const keep = ['PATH', 'HOME', 'XDRAW_SOURCE', 'XDRAW_PORT', 'XDRAW_UPDATE'].map((k) => `--setenv=${k}=${env[k] ?? ''}`);
          spawn('systemd-run', ['--user', '--collect', '--quiet', ...keep, 'sh', '-c', sh], { detached: true, stdio: 'ignore', env }).unref();
        } else {
          spawn('sh', ['-c', sh], { detached: true, stdio: 'ignore', env }).unref();
        }
      }
    } catch (err) {
      this.state = 'idle';
      this.error = err instanceof Error ? err.message : String(err);
    }
    return this.status();
  }

  /** Check at start and every 6 hours; with automatic updates on, update when `busy()` says no AI run is going. */
  start(busy: () => boolean) {
    if (!this.source) return;
    const tick = async () => {
      const s = await this.check(true);
      if (!s.available || !this.auto) return;
      if (busy()) setTimeout(tick, RETRY_BUSY).unref();
      else this.apply();
    };
    setTimeout(tick, 20_000).unref();
    setInterval(tick, CHECK_EVERY).unref();
  }
}
