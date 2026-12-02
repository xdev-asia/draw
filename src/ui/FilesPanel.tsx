import { Button, Dialog, Field, IconButton, toast } from '@xdev-asia/ui';
import { useEffect, useState } from 'react';
import { importFiles } from '../editor/Canvas';
import { actions } from '../editor/actions';
import { useT } from '../i18n';
import { resolveIcon } from '../icons';
import { recentFolders, useWorkspace, ws, type Entry } from '../workspace';
import { CloudFiles } from './CloudFiles';

/** The Files tab: the account's diagrams in the cloud (when signed in or offered), then the drawing folder. */
export function FilesPanel() {
  return (
    <div className="files-stack">
      <CloudFiles />
      <LocalFiles />
    </div>
  );
}

/**
 * The drawing folder: open a code repository or a documents folder, see the diagrams in it, open and
 * save them there. Only when the app runs on your machine (or in VS Code).
 */
function LocalFiles() {
  const tr = useT();
  const { available, root, name, locked, file, dirty, version } = useWorkspace();
  const [picking, setPicking] = useState(false);
  const [diagrams, setDiagrams] = useState<string[]>([]);

  useEffect(() => {
    if (root) ws.diagrams().then(setDiagrams).catch(() => setDiagrams([]));
  }, [root, version]);

  if (!available) {
    return (
      <div className="files files-empty">
        <p className="hint">{tr('ws.unavailable')}</p>
      </div>
    );
  }

  if (!root) {
    const recent = recentFolders();
    return (
      <div className="files files-empty">
        <p className="hint">{tr('ws.intro')}</p>
        <Button variant="primary" icon="folder-open" onClick={() => setPicking(true)}>{tr('ws.openFolder')}</Button>
        <Button icon="save" onClick={() => actions.saveAs()}>{tr('ws.saveCurrent')}</Button>
        <Button icon="file-plus" onClick={() => actions.newDiagram()}>{tr('top.newDiagram')}</Button>
        {recent.length > 0 && (
          <>
            <span className="field-label">{tr('ws.recent')}</span>
            <ul className="file-list">
              {recent.map((p) => (
                <li key={p}>
                  <button type="button" className="file-row" title={p} onClick={() => ws.open(p).catch((e) => toast(tr('ws.openFailed'), { tone: 'danger', description: String(e.message) }))}>
                    <Glyph name="folder" />
                    <span>{p}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {picking && <FolderPicker onClose={() => setPicking(false)} />}
      </div>
    );
  }

  const open = (p: string) => ws.openFile(p).catch((e) => toast(tr('ws.openFailed'), { tone: 'danger', description: String(e.message) }));

  return (
    <div className="files">
      <div className="layers-head">
        <span className="field-label files-root" title={root}>{name}</span>
        <span className="title-actions">
          <IconButton size="sm" icon="plus" label={tr('ws.newDiagram')} onClick={() => actions.newDiagram()} />
          <IconButton size="sm" icon="save" label={tr('top.saveAs')} onClick={() => actions.saveAs()} />
          <IconButton size="sm" icon="refresh" label={tr('ws.refresh')} onClick={() => useWorkspace.setState((s) => ({ version: s.version + 1 }))} />
          {!locked && <IconButton size="sm" icon="folder-open" label={tr('ws.switch')} onClick={() => setPicking(true)} />}
          {!locked && <IconButton size="sm" icon="close" label={tr('ws.close')} onClick={() => ws.close()} />}
        </span>
      </div>
      {file && (
        <p className="files-current">
          <span className={`dot${dirty ? ' dirty' : ''}`} aria-hidden />
          <span title={file}>{file}</span>
          <span className="hint">{dirty ? tr('ws.unsaved') : tr('ws.saved')}</span>
        </p>
      )}

      <span className="field-label">{tr('ws.diagrams')}</span>
      {diagrams.length ? (
        <ul className="file-list">
          {diagrams.map((p) => (
            <li key={p}>
              <button type="button" className={`file-row diagram${p === file ? ' on' : ''}`} title={p} onClick={() => open(p)}>
                <Glyph name="x-document" />
                <span>{p}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">{tr('ws.noDiagrams')}</p>
      )}

      <span className="field-label">{tr('ws.allFiles')}</span>
      <Tree dir="" depth={0} current={file} onOpen={open} key={version} />
      <p className="hint">{tr('ws.hint')}</p>

      {picking && <FolderPicker onClose={() => setPicking(false)} />}
    </div>
  );
}

function Glyph({ name }: { name: string }) {
  const G = resolveIcon(name) ?? resolveIcon('file');
  return <span className="layer-icon" aria-hidden>{G ? <G size={14} strokeWidth={1.75} /> : null}</span>;
}

/** One folder level; folders open in place. Diagrams open, images go onto the canvas, the rest is context. */
function Tree({ dir, depth, current, onOpen }: { dir: string; depth: number; current: string | null; onOpen: (p: string) => void }) {
  const tr = useT();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [openDirs, setOpenDirs] = useState<Set<string>>(new Set());
  useEffect(() => {
    ws.list(dir).then(setEntries).catch(() => setEntries([]));
  }, [dir]);
  if (!entries) return <p className="hint" style={{ paddingLeft: 8 + depth * 14 }}>…</p>;
  if (!entries.length && depth === 0) return <p className="hint">{tr('ws.emptyFolder')}</p>;

  const image = (p: string) => /\.(png|jpe?g|webp|svg)$/i.test(p) && !/\.drawio\.(png|svg)$/i.test(p);
  const addImage = async (p: string) => {
    const data = await ws.read(p);
    const bytes = data.base64 ? Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0)) : new TextEncoder().encode(data.text ?? '');
    importFiles([new File([bytes], p.split('/').pop()!, { type: /\.svg$/i.test(p) ? 'image/svg+xml' : /\.png$/i.test(p) ? 'image/png' : 'image/jpeg' })]);
  };

  return (
    <ul className="file-list" role={depth ? 'group' : 'tree'}>
      {entries.map((e) => (
        <li key={e.path} role="treeitem" aria-expanded={e.dir ? openDirs.has(e.path) : undefined}>
          {e.dir ? (
            <>
              <button
                type="button" className="file-row" style={{ paddingLeft: 4 + depth * 14 }}
                onClick={() => setOpenDirs((s) => { const n = new Set(s); n.has(e.path) ? n.delete(e.path) : n.add(e.path); return n; })}
              >
                <span className="layer-twisty" aria-hidden>{openDirs.has(e.path) ? '▾' : '▸'}</span>
                <Glyph name={openDirs.has(e.path) ? 'folder-open' : 'folder'} />
                <span>{e.name}</span>
              </button>
              {openDirs.has(e.path) && <Tree dir={e.path} depth={depth + 1} current={current} onOpen={onOpen} />}
            </>
          ) : (
            <button
              type="button" className={`file-row${e.diagram ? ' diagram' : image(e.path) ? ' image' : ' context'}${e.path === current ? ' on' : ''}`}
              style={{ paddingLeft: 20 + depth * 14 }} title={e.diagram ? tr('ws.openDiagram') : image(e.path) ? tr('ws.addImage') : tr('ws.contextFile')}
              onClick={() => (e.diagram ? onOpen(e.path) : image(e.path) ? addImage(e.path) : undefined)}
            >
              <Glyph name={e.diagram ? 'x-document' : image(e.path) ? 'image' : /\.(md|mdx|txt|rst|adoc)$/i.test(e.name) ? 'file-text' : 'file-code'} />
              <span>{e.name}</span>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Pick a folder on this machine, browsing from your home or from a drive. */
export function FolderPicker({ onClose }: { onClose: () => void }) {
  const tr = useT();
  const [at, setAt] = useState<{ path: string; parent: string | null; dirs: string[]; roots: string[] } | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const go = (p?: string) => ws.browse(p).then((r) => { setAt(r); setTyped(r.path); }).catch((e) => toast(tr('ws.openFailed'), { tone: 'danger', description: String(e.message) }));
  useEffect(() => {
    go(recentFolders()[0]);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const confirm = async () => {
    setBusy(true);
    try {
      await ws.open(typed || at?.path || '');
      onClose();
    } catch (e) {
      toast(tr('ws.openFailed'), { tone: 'danger', description: String((e as Error).message) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      modal size="wide" title={tr('ws.pickTitle')} description={tr('ws.pickDescription')}
      confirmLabel={tr('ws.pickConfirm')} cancelLabel={tr('ws.cancel')} onConfirm={confirm} onCancel={onClose} busy={busy}
      labels={{ close: tr('ws.cancel') }}
    >
      <div className="picker">
        <Field label={tr('ws.path')} value={typed} mono onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(typed); }} />
        <div className="picker-roots">
          {at?.roots.map((r) => <Button key={r} size="sm" icon="folder" onClick={() => go(r)}>{r}</Button>)}
        </div>
        <ul className="file-list picker-list">
          {at?.parent && (
            <li><button type="button" className="file-row" onClick={() => go(at.parent!)}><Glyph name="arrow-up" /><span>..</span></button></li>
          )}
          {at?.dirs.map((d) => (
            <li key={d}>
              <button type="button" className="file-row" onClick={() => go(`${at.path.replace(/[\\/]$/, '')}${at.path.includes('\\') ? '\\' : '/'}${d}`)}>
                <Glyph name="folder" /><span>{d}</span>
              </button>
            </li>
          ))}
          {at && !at.dirs.length && <li className="hint">{tr('ws.noSubfolders')}</li>}
        </ul>
      </div>
    </Dialog>
  );
}

