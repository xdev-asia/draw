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

/** Below zero when `a` is older than `b`: by version (x.y.z), then by build number. */
export function compareVersions(a: Pick<VersionInfo, 'version' | 'build'>, b: Pick<VersionInfo, 'version' | 'build'>): number {
  const pa = a.version.split(/[.+-]/).slice(0, 3).map((n) => Number(n) || 0);
  const pb = b.version.split(/[.+-]/).slice(0, 3).map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return (a.build ?? 0) - (b.build ?? 0);
}
