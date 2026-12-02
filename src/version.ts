/** The build this page came from (vite.config.ts buildInfo), and how versions compare. */
export interface VersionInfo {
  name: string;
  version: string;
  /** Commits on the branch when it was built; null on the dev server. */
  build: number | null;
  commit: string | null;
  date: string;
}

declare const __XDRAW_BUILD__: VersionInfo;

export const APP_VERSION: VersionInfo = __XDRAW_BUILD__;

/** "0.1.0 (build 12)", or "0.1.0 (dev)". */
export const versionLabel = (v: Pick<VersionInfo, 'version' | 'build'>) => (v.build === null ? `${v.version} (dev)` : `${v.version} (build ${v.build})`);

/** "0.1.0 · build 12", or "0.1.0 · dev": the top bar's chip. */
export const shortVersion = (v: Pick<VersionInfo, 'version' | 'build'>) => `${v.version} · ${v.build === null ? 'dev' : `build ${v.build}`}`;

/** A build or check time in the reader's language ("2 thg 12, 2026, 13:15" / "2 Dec 2026, 13:15"); '' when unknown. */
export function buildDate(iso: string | null | undefined, lang: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

/** "Phiên bản 0.1.0 (build 12) · a1b2c3d · 2 thg 12, 2026, 13:15": this page's build, in full. */
export function versionTitle(tr: (key: 'version.running', vars: { version: string }) => string, lang: string, v: VersionInfo = APP_VERSION): string {
  return [tr('version.running', { version: versionLabel(v) }), v.commit, buildDate(v.date, lang)].filter(Boolean).join(' · ');
}

/** Below zero when `a` is older than `b`: by version (x.y.z), then by build number. */
export function compareVersions(a: Pick<VersionInfo, 'version' | 'build'>, b: Pick<VersionInfo, 'version' | 'build'>): number {
  const pa = a.version.split(/[.+-]/).slice(0, 3).map((n) => Number(n) || 0);
  const pb = b.version.split(/[.+-]/).slice(0, 3).map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return (a.build ?? 0) - (b.build ?? 0);
}
