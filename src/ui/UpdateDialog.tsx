import { Banner, Button, Checkbox, Dialog, toast } from '@xdev-asia/ui';
import { useEffect, useState } from 'react';
import { REPO_URL } from '../env';
import { useLang, useT } from '../i18n';
import { useUpdate } from '../update';
import { APP_VERSION, versionLabel, type VersionInfo } from '../version';

const when = (iso: string | null | undefined, lang: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
};

/** "0.1.0 (build 12) · a1b2c3d · 2 Dec 2026, 10:00" */
function VersionLine({ v }: { v: VersionInfo }) {
  const lang = useLang((s) => s.lang);
  return (
    <span className="version-line">
      <b>{versionLabel(v)}</b>
      {v.commit && <> · <a href={`${REPO_URL}/commit/${v.commit}`} target="_blank" rel="noopener noreferrer">{v.commit}</a></>}
      {v.date && <> · {when(v.date, lang)}</>}
    </span>
  );
}

/** Version and updates of the app installed on this machine: what runs, what is out, update now, automatic or not. */
export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const tr = useT();
  const lang = useLang((s) => s.lang);
  const { status, refresh, apply, setAuto } = useUpdate();
  const [busy, setBusy] = useState<'check' | 'apply' | null>(null);

  useEffect(() => {
    void refresh();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const check = async () => {
    setBusy('check');
    const s = await refresh(true);
    setBusy(null);
    if (!s) toast(tr('update.checkFailed'), { tone: 'danger' });
  };
  const update = async () => {
    setBusy('apply');
    try {
      await apply();
    } catch (err) {
      toast(tr('update.failed'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const latest = status?.latest;
  return (
    <Dialog
      modal title={tr('update.title')} cancelLabel={null} actions={null} dismissible onCancel={onClose} labels={{ close: tr('install.close') }}
    >
      <div className="update">
        <dl className="update-list">
          <dt>{tr('update.current')}</dt>
          <dd><VersionLine v={status?.current ?? APP_VERSION} /></dd>
          {status?.installed && (
            <>
              <dt>{tr('update.latest')}</dt>
              <dd>{latest ? <VersionLine v={latest} /> : '—'}</dd>
            </>
          )}
        </dl>

        {!status?.installed ? (
          <p className="hint">{tr('update.notInstalled')}</p>
        ) : (
          <>
            {status.state === 'updating' && latest ? (
              <Banner tone="info" title={tr('update.applying', { version: versionLabel(latest) })}>{tr('update.applyingHint')}</Banner>
            ) : status.available && latest ? (
              <Banner
                tone="info" title={tr('update.available', { version: versionLabel(latest) })}
                action={<Button variant="primary" icon="download" busy={busy === 'apply'} onClick={update}>{tr('update.now')}</Button>}
              >
                {tr('update.availableHint')}
              </Banner>
            ) : (
              <p className="hint">{status.error ? `${tr('update.checkFailed')}: ${status.error}` : tr('update.upToDate')}</p>
            )}
            <Checkbox label={tr('update.auto')} checked={status.auto} onChange={(e) => void setAuto(e.target.checked)} />
            <p className="hint">{tr('update.autoHint')}</p>
            <div className="actions">
              <Button icon="refresh" busy={busy === 'check'} onClick={check}>{tr('update.check')}</Button>
              <Button variant="ghost" icon="external" onClick={() => window.open(`${REPO_URL}/commits/main`, '_blank', 'noopener')}>{tr('update.changes')}</Button>
            </div>
            <p className="hint">
              {tr('update.source', { source: status.source ?? '' })}
              {status.checkedAt && <> · {tr('update.checkedAt', { when: when(status.checkedAt, lang) })}</>}
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}
