import { Button, Dialog, Field, toast } from '@xdev-asia/ui';
import { useEffect, useState } from 'react';
import { fileStem, saveDocFile } from '../export';
import { useT } from '../i18n';
import { resolveIcon } from '../icons';
import { useStore } from '../store';
import { fileName, recentFolders, useSaveDialog, useWorkspace, ws, type Folder } from '../workspace';

/** `base` plus a workspace-relative or plain name, with the separator `base` uses. */
function joinPath(base: string, rel: string): string {
  if (!rel) return base;
  const sep = base.includes('\\') ? '\\' : '/';
  return `${base.replace(/[\\/]+$/, '')}${sep}${rel.split('/').join(sep)}`;
}

/** Mounted once in the app; shows the save dialog when something asks for it (Ctrl+S, Ctrl+Shift+S, the menus). */
export function SaveDialogHost() {
  const mode = useSaveDialog((s) => s.mode);
  return mode ? <SaveDialog key={mode} mode={mode} onClose={() => useSaveDialog.getState().close()} /> : null;
}

/**
 * Where a diagram goes on this machine: browse to any folder (or make one), name the file, save. A folder outside the
 * drawing folder becomes the drawing folder, since the server writes only inside it. "new" makes an empty diagram there.
 */
function SaveDialog({ mode, onClose }: { mode: 'save' | 'new'; onClose: () => void }) {
  const tr = useT();
  const { root, name: rootName, file, fresh, locked } = useWorkspace();
  const [at, setAt] = useState<Folder | null>(null);
  const [typed, setTyped] = useState('');
  const [name, setName] = useState(() =>
    mode === 'new' ? 'architecture' : file ? file.split('/').pop()!.replace(/\.xdraw\.json$/i, '') : fileStem(useStore.getState().scene) || 'diagram',
  );
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const go = (p?: string) =>
    ws.browse(p).then((r) => {
      setAt(r);
      setTyped(r.path);
      return r;
    });

  useEffect(() => {
    // Start where the diagram lives; else in the drawing folder's diagrams/, the drawing folder, the last folder, home.
    const fileDir = root && file ? joinPath(root, file.split('/').slice(0, -1).join('/')) : null;
    const tries = [fileDir, root && joinPath(root, 'diagrams'), root, recentFolders()[0], undefined].filter((p, i, all) => p !== null && all.indexOf(p) === i);
    (async () => {
      for (const p of tries) {
        try {
          const r = await go(p ?? undefined);
          // A name suggested for a diagram that is not that file yet (a draw.io copy, a new one) must not land on a
          // file already there: offer the first free one, as "name-2".
          const own = mode === 'save' && file && !fresh;
          setName((n) => {
            const taken = new Set(r.files.map((f) => f.toLowerCase()));
            const stem = fileName(n);
            if (own || !taken.has(`${stem}.xdraw.json`.toLowerCase())) return n;
            for (let i = 2; i < 100; i++) if (!taken.has(`${stem}-${i}.xdraw.json`.toLowerCase())) return `${stem}-${i}`;
            return n;
          });
          // Typing a name and Enter is the common case, so the name has the keyboard, selected.
          setTimeout(() => {
            const input = document.getElementById('save-name') as HTMLInputElement | null;
            input?.focus();
            input?.select();
          }, 50);
          return;
        } catch {
          /* next */
        }
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const stem = fileName(name);
  const target = at ? joinPath(at.path, `${stem}.xdraw.json`) : '';
  const switching = !!at && (at.rel === null || !root);

  const confirm = async () => {
    if (!at || busy) return;
    setBusy(true);
    try {
      const r = mode === 'new' ? await ws.createIn(at, name) : await ws.saveAs(at, name);
      if (!r) return;
      toast(mode === 'new' ? tr('ws.created', { path: r.path }) : tr('ws.savedTo', { path: r.path }), {
        tone: 'ok',
        description: r.switched ? tr('save.switched', { name: useWorkspace.getState().name ?? '' }) : undefined,
      });
      onClose();
    } catch (e) {
      toast(tr('ws.saveFailed'), { tone: 'danger', description: String((e as Error).message) });
    } finally {
      setBusy(false);
    }
  };

  const makeFolder = async () => {
    const n = newFolder?.trim();
    if (!n || !at) return;
    try {
      const r = await ws.mkdir(at.path, n);
      setNewFolder(null);
      await go(r.path);
    } catch (e) {
      const m = String((e as Error).message);
      toast(tr('save.folderFailed'), { tone: 'danger', description: m === 'exists' ? tr('save.folderExists') : m });
    }
  };

  const open = (p: string) => go(p).catch((e) => toast(tr('ws.openFailed'), { tone: 'danger', description: String((e as Error).message) }));

  return (
    <Dialog
      modal size="wide" title={mode === 'new' ? tr('save.newTitle') : tr('save.title')} description={tr('save.description')}
      confirmLabel={mode === 'new' ? tr('save.confirmNew') : tr('save.confirm')} cancelLabel={tr('ws.cancel')}
      onConfirm={confirm} onCancel={onClose} busy={busy} labels={{ close: tr('ws.cancel') }}
    >
      <div className="picker save-picker">
        <Field
          label={tr('save.folder')} value={typed} mono onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); open(typed); } }}
        />
        <div className="picker-roots">
          {root && <Button size="sm" icon="folder" onClick={() => open(root)}>{tr('save.workspace', { name: rootName ?? root })}</Button>}
          {at?.roots.filter((r) => r !== root).map((r) => <Button key={r} size="sm" icon="folder" onClick={() => open(r)}>{r}</Button>)}
          <Button size="sm" icon="folder-plus" onClick={() => setNewFolder((v) => (v === null ? '' : null))}>{tr('save.newFolder')}</Button>
        </div>
        {newFolder !== null && (
          <div className="save-newfolder">
            <Field
              label={tr('save.newFolderName')} value={newFolder} autoFocus onChange={(e) => setNewFolder(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); makeFolder(); }
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNewFolder(null); }
              }}
            />
            <Button size="sm" onClick={makeFolder} disabled={!newFolder.trim()}>{tr('ws.create')}</Button>
          </div>
        )}
        <ul className="file-list picker-list" aria-label={tr('save.folder')}>
          {at?.parent && (
            <li><button type="button" className="file-row" onClick={() => open(at.parent!)}><Glyph name="arrow-up" /><span>..</span></button></li>
          )}
          {at?.dirs.map((d) => (
            <li key={`d-${d}`}>
              <button type="button" className="file-row" onClick={() => open(joinPath(at.path, d))}><Glyph name="folder" /><span>{d}</span></button>
            </li>
          ))}
          {at?.files.map((f) => {
            const own = /\.xdraw\.json$/i.test(f);
            return (
              <li key={`f-${f}`}>
                <button
                  type="button" className={`file-row diagram${own && fileName(f) === stem ? ' on' : ''}`} disabled={!own}
                  title={own ? tr('save.pickFile') : undefined} onClick={() => own && setName(fileName(f))}
                >
                  <Glyph name="x-document" /><span>{f}</span>
                </button>
              </li>
            );
          })}
          {at && !at.dirs.length && !at.files.length && <li className="hint">{tr('ws.emptyFolder')}</li>}
          {!at && <li className="hint">{tr('save.loading')}</li>}
        </ul>
        <Field
          id="save-name" label={tr('save.name')} hint={tr('save.nameHint')} value={name} mono onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirm(); } }}
        />
        <p className="save-target" title={target}>{tr('save.target', { path: target })}</p>
        {switching && <p className="hint save-switch">{locked ? tr('save.locked') : tr('save.switches', { name: at!.path.split(/[\\/]/).filter(Boolean).pop() ?? at!.path })}</p>}
        {mode === 'save' && (
          <div className="save-alt">
            <Button size="sm" variant="ghost" icon="download" onClick={() => { saveDocFile(); onClose(); }}>{tr('save.download')}</Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function Glyph({ name }: { name: string }) {
  const G = resolveIcon(name) ?? resolveIcon('file');
  return <span className="layer-icon" aria-hidden>{G ? <G size={14} strokeWidth={1.75} /> : null}</span>;
}
