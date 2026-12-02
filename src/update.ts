import { toast } from '@xdev-asia/ui';
import { create } from 'zustand';
import { STATIC } from './env';
import { lang, t } from './i18n';
import { APP_VERSION, compareVersions, versionLabel, type VersionInfo } from './version';

/**
 * Updates for the copy installed on this machine (server/update.ts does the work): what is running, what the site it
 * came from offers, and the notices — a new version is out (when updates are not automatic), and the app has been
 * updated since this page was opened (reload to use it).
 */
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

const headers = (json = false): Record<string, string> => ({ 'x-xdraw-lang': lang(), ...(json ? { 'content-type': 'application/json' } : {}) });
/** One toast for the whole story: "new version" becomes "updating…", then "updated". */
const TOAST_ID = 'xdraw-update';

async function post(url: string, body: unknown): Promise<UpdateStatus> {
  const r = await fetch(url, { method: 'POST', headers: headers(true), body: JSON.stringify(body) });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(data?.error ?? `HTTP ${r.status}`);
  return data;
}

interface UpdateState {
  status: UpdateStatus | null;
  refresh(force?: boolean): Promise<UpdateStatus | null>;
  apply(): Promise<void>;
  setAuto(on: boolean): Promise<void>;
}

export const useUpdate = create<UpdateState>((set) => ({
  status: null,
  async refresh(force = false) {
    try {
      const r = await fetch(`/api/update${force ? '?force=1' : ''}`, { headers: headers() });
      if (!r.ok) return null;
      const status: UpdateStatus = await r.json();
      set({ status });
      return status;
    } catch {
      return null;
    }
  },
  async apply() {
    const status = await post('/api/update/apply', {});
    set({ status });
    if (status.latest) toast(t('update.applying', { version: versionLabel(status.latest) }), { id: TOAST_ID, tone: 'info', description: t('update.applyingHint'), duration: 0 });
  },
  async setAuto(on) {
    set({ status: await post('/api/update/settings', { auto: on }) });
  },
}));

const once = (key: string) => {
  try {
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, '1');
  } catch {
    /* shown again next time */
  }
  return true;
};

/** Poll the local server (cheap: it asks the source at most hourly) and raise the notices. Not on the public site. */
export function watchUpdates() {
  if (STATIC) return;
  const tick = async () => {
    // Updated since this page loaded: the server answers with a newer build than the page's own.
    try {
      const r = await fetch('/api/version', { headers: headers() });
      const running: VersionInfo | null = r.ok ? await r.json() : null;
      if (running && APP_VERSION.build !== null && running.build !== null && compareVersions(running, APP_VERSION) > 0 && once(`xdraw-updated-${running.build}`)) {
        toast(t('update.done', { version: versionLabel(running) }), {
          id: TOAST_ID, tone: 'ok', description: t('update.doneHint'), duration: 0,
          action: { label: t('update.reload'), onClick: () => location.reload() },
        });
      }
    } catch {
      /* the server is restarting */
    }
    const s = await useUpdate.getState().refresh();
    if (!s?.installed || !s.latest) return;
    if (s.state === 'updating' && once(`xdraw-updating-${s.latest.build}`)) {
      toast(t('update.applying', { version: versionLabel(s.latest) }), { id: TOAST_ID, tone: 'info', description: t('update.applyingHint'), duration: 0 });
    } else if (s.available && !s.auto && s.state === 'idle' && once(`xdraw-available-${s.latest.build}`)) {
      toast(t('update.toast', { version: versionLabel(s.latest) }), {
        id: TOAST_ID, tone: 'info', description: t('update.toastHint'), duration: 0,
        action: { label: t('update.now'), onClick: () => void useUpdate.getState().apply().catch((err) => toast(t('update.failed'), { tone: 'danger', description: String(err?.message ?? err) })) },
      });
    }
  };
  setTimeout(tick, 4000);
  setInterval(tick, 60_000);
}
