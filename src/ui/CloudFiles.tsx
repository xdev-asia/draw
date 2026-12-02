import { Button, Dialog, Field, IconButton, toast } from '@xdev-asia/ui';
import { useEffect, useState } from 'react';
import { actions } from '../editor/actions';
import { cloud, useCloud, type CloudDoc } from '../cloud';
import { useLang, useT } from '../i18n';
import { resolveIcon } from '../icons';

/**
 * The account's diagrams, at the top of the Files tab: open, new, rename, delete, and how much room is used.
 * Signed out it offers the sign-in; nothing at all where no cloud answers (VS Code, a hub).
 */
export function CloudFiles() {
  const tr = useT();
  const lang = useLang((s) => s.lang);
  const { available, user, reauth, offline, docs, usage, limits, current, status } = useCloud();
  const [naming, setNaming] = useState<{ mode: 'new' | 'rename'; doc?: CloudDoc } | null>(null);

  useEffect(() => {
    if (user && !docs) void cloud.refresh();
  }, [user, docs]);

  if (!available) return null;

  if (!user || reauth) {
    return (
      <section className="cloud-files" aria-label={tr('cloud.title')}>
        <span className="field-label"><Glyph name="cloud" /> {tr('cloud.title')}</span>
        <p className="hint">{reauth ? tr('cloud.reauthHint') : tr('cloud.intro')}</p>
        <Button size="sm" variant="primary" icon="cloud" onClick={() => cloud.signIn()}>{reauth ? tr('cloud.signInAgain') : tr('cloud.signIn')}</Button>
      </section>
    );
  }

  const fail = (key: Parameters<typeof tr>[0]) => (e: unknown) => toast(tr(key), { tone: 'danger', description: e instanceof Error ? e.message : String(e) });
  const open = (d: CloudDoc) => cloud.open(d.id).catch(fail('cloud.openFailed'));
  const remove = (d: CloudDoc) => {
    if (window.confirm(tr('cloud.deleteConfirm', { name: d.name }))) cloud.remove(d.id).catch(fail('cloud.deleteFailed'));
  };
  const when = (s: number) => relative(s, lang);
  const size = (b: number) => (b < 1_000_000 ? `${Math.max(1, Math.round(b / 1000))} KB` : `${+(b / 1_000_000).toFixed(1)} MB`);

  return (
    <section className="cloud-files" aria-label={tr('cloud.title')}>
      <div className="layers-head">
        <span className="field-label files-root" title={user.email}><Glyph name="cloud" /> {tr('cloud.title')}</span>
        <span className="title-actions">
          <IconButton size="sm" icon="plus" label={tr('cloud.new')} onClick={() => setNaming({ mode: 'new' })} />
          {!current && <IconButton size="sm" icon="upload" label={tr('cloud.saveCurrent')} onClick={() => actions.saveToCloud()} />}
          <IconButton size="sm" icon="refresh" label={tr('cloud.refresh')} onClick={() => cloud.refresh()} />
        </span>
      </div>
      {current && (
        <p className="files-current">
          <span className={`dot${status === 'error' || status === 'pending' ? ' dirty' : ''}`} aria-hidden />
          <span title={current.name}>{current.name}</span>
          <span className="hint">{statusText(tr, status, offline)}</span>
        </p>
      )}
      {docs === null ? (
        <p className="hint">…</p>
      ) : docs.length ? (
        <ul className="file-list">
          {docs.map((d) => (
            <li key={d.id} className="cloud-row">
              <button type="button" className={`file-row diagram${d.id === current?.id ? ' on' : ''}`} title={tr('cloud.openTitle', { name: d.name })} onClick={() => open(d)}>
                <Glyph name="x-document" />
                <span>{d.name}</span>
                <span className="cloud-when">{when(d.updatedAt)}</span>
              </button>
              <span className="cloud-row-actions">
                <IconButton size="sm" icon="edit" label={tr('cloud.rename')} onClick={() => setNaming({ mode: 'rename', doc: d })} />
                <IconButton size="sm" icon="trash" label={tr('cloud.delete')} onClick={() => remove(d)} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className="hint">{tr('cloud.empty')}</p>
          {!current && <Button size="sm" icon="upload" onClick={() => actions.saveToCloud()}>{tr('cloud.saveCurrent')}</Button>}
        </>
      )}
      {usage && limits && <p className="hint cloud-usage">{tr('cloud.usage', { docs: usage.docs, used: size(usage.bytes), total: size(limits.bytes) })}</p>}
      {naming && (
        <NameDialog
          title={naming.mode === 'new' ? tr('cloud.new') : tr('cloud.rename')}
          initial={naming.doc?.name ?? ''}
          confirm={naming.mode === 'new' ? tr('cloud.create') : tr('cloud.rename')}
          onClose={() => setNaming(null)}
          onSubmit={async (name) => {
            if (naming.mode === 'new') await cloud.create(name).catch(fail('cloud.saveFailed'));
            else if (naming.doc) await cloud.rename(naming.doc.id, name).catch(fail('cloud.saveFailed'));
            setNaming(null);
          }}
        />
      )}
    </section>
  );
}

export function statusText(tr: ReturnType<typeof useT>, status: string, offline: boolean): string {
  if (offline && status !== 'saved') return tr('cloud.offline');
  return status === 'saving' ? tr('cloud.saving') : status === 'pending' ? tr('cloud.pending') : status === 'error' ? tr('cloud.error') : tr('cloud.saved');
}

/** "3 phút trước" / "3 minutes ago"; a date after a week. */
function relative(seconds: number, lang: string): string {
  const diff = seconds - Date.now() / 1000;
  const fmt = new Intl.RelativeTimeFormat(lang === 'vi' ? 'vi' : 'en', { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return fmt.format(0, 'second');
  if (abs < 3600) return fmt.format(Math.round(diff / 60), 'minute');
  if (abs < 86_400) return fmt.format(Math.round(diff / 3600), 'hour');
  if (abs < 7 * 86_400) return fmt.format(Math.round(diff / 86_400), 'day');
  return new Date(seconds * 1000).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'medium' });
}

function NameDialog({ title, initial, confirm, onClose, onSubmit }: { title: string; initial: string; confirm: string; onClose: () => void; onSubmit: (name: string) => Promise<void> }) {
  const tr = useT();
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onSubmit(name.trim());
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog modal title={title} confirmLabel={confirm} cancelLabel={tr('ws.cancel')} onConfirm={submit} onCancel={onClose} busy={busy} labels={{ close: tr('ws.cancel') }}>
      <Field label={tr('cloud.name')} value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
    </Dialog>
  );
}

function Glyph({ name }: { name: string }) {
  const G = resolveIcon(name) ?? resolveIcon('file');
  return <span className="layer-icon" aria-hidden>{G ? <G size={14} strokeWidth={1.75} /> : null}</span>;
}
