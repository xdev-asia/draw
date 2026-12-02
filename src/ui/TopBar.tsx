import { BrandMark, Button, IconButton, MenuButton, Select, ThemeSwitch, toast, type ThemePreference } from '@xdev-asia/ui';
import { useRef, useState } from 'react';
import { importFiles, pasteText } from '../editor/Canvas';
import { viewCenter } from '../editor/actions';
import { drawioFromText } from '../files';
import { buildPng, buildSvg, download, fileStem, saveDocFile, type PngSize } from '../export';
import { actions } from '../editor/actions';
import { useWorkspace, ws } from '../workspace';
import { useLang, useT, type Key } from '../i18n';
import { layoutScene } from '../layout';
import { useStore } from '../store';
import { THEMES, THEME_IDS, type ThemeId } from '../themes';
import { InstallDialog } from './InstallDialog';
import { UpdateDialog } from './UpdateDialog';
import { useUpdate } from '../update';
import { APP_VERSION, shortVersion, versionLabel, versionTitle } from '../version';
import { useCloud } from '../cloud';
import { resolveIcon } from '../icons';
import { AccountMenu } from './AccountMenu';
import { statusText } from './CloudFiles';

interface Props {
  theme: { pref: ThemePreference; setPref: (p: ThemePreference) => void; resolved: 'dark' | 'light' };
}

export function TopBar({ theme }: Props) {
  const tr = useT();
  const { lang, setLang } = useLang();
  const scene = useStore((s) => s.scene);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const [transparent, setTransparent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const drawioRef = useRef<HTMLInputElement>(null);
  const empty = !scene.nodes.length && !scene.edges.length;
  const wsRoot = useWorkspace((s) => s.root);
  const wsFile = useWorkspace((s) => s.file);
  const wsDirty = useWorkspace((s) => s.dirty);
  const wsAvailable = useWorkspace((s) => s.available);
  const cloudUser = useCloud((s) => (s.reauth ? null : s.user));
  const cloudCurrent = useCloud((s) => s.current);
  const cloudStatus = useCloud((s) => s.status);
  const cloudOffline = useCloud((s) => s.offline);
  const CloudGlyph = resolveIcon('cloud');
  const updateStatus = useUpdate((s) => s.status);
  const installed = !!updateStatus?.installed;
  const updateReady = installed && updateStatus!.available && !!updateStatus!.latest;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const chord = (s: string) => (mac ? s.replace('Ctrl+', '⌘').replace('Shift+', '⇧') : s);
  const exportHere = async (kind: 'svg' | 'png') => {
    try {
      const path = await ws.exportHere(kind);
      toast(tr('ws.exported', { path }), { tone: 'ok' });
    } catch (err) {
      toast(tr('toast.exportFailed'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const relayout = async () => {
    const st = useStore.getState();
    try {
      st.replaceScene(await layoutScene(st.scene));
      useStore.getState().fit();
    } catch (err) {
      toast(tr('toast.layoutFailed'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const exportPng = async (size: PngSize, tag: string) => {
    setBusy(true);
    try {
      const { blob, w, h } = await buildPng(scene, size, { transparent });
      download(blob, `${fileStem(scene)}-${tag}.png`);
      toast(tr('toast.exportedPng', { w, h }), { tone: 'ok' });
    } catch (err) {
      toast(tr('toast.exportFailed'), { tone: 'danger', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const exportSvg = async () => {
    const { svg } = await buildSvg(scene, { transparent });
    download(new Blob([svg], { type: 'image/svg+xml' }), `${fileStem(scene)}.svg`);
    toast(tr('toast.exportedSvg'), { tone: 'ok' });
  };

  const k = (key: Key) => tr(key);

  return (
    <header className="topbar">
      <div className="brand">
        <BrandMark size={20} label="" />
        <span>xdev draw</span>
        {/* The build this page runs; the full line (commit, build date) on hover, versions and updates on click. */}
        <button type="button" className="version-chip" title={versionTitle(tr, lang)} onClick={() => setInstalling(true)}>
          {shortVersion(APP_VERSION)}
        </button>
      </div>
      <input
        className="title-input" value={scene.title} aria-label={tr('top.title')} placeholder={tr('scene.untitled')}
        onFocus={() => useStore.getState().snapshot()}
        onChange={(e) => useStore.getState().apply((s) => ({ ...s, title: e.target.value }), false)}
      />
      {wsFile && <span className="file-chip" title={wsFile}>{wsFile.split('/').pop()}{wsDirty ? ' •' : ''}</span>}
      {cloudCurrent && (
        <span className={`file-chip cloud-chip is-${cloudOffline && cloudStatus !== 'saved' ? 'offline' : cloudStatus}`} title={`${cloudCurrent.name} · ${statusText(tr, cloudStatus, cloudOffline)}`}>
          {CloudGlyph && <CloudGlyph size={13} strokeWidth={1.9} aria-hidden />}
          <span>{cloudCurrent.name}</span>
          <span className="cloud-chip-state">{statusText(tr, cloudStatus, cloudOffline)}</span>
        </span>
      )}
      <div className="spacer" />

      <div className="group">
        <IconButton icon="undo" label={`${k('top.undo')} (Ctrl+Z)`} disabled={!canUndo} onClick={() => useStore.getState().undo()} />
        <IconButton icon="redo" label={`${k('top.redo')} (Ctrl+Shift+Z)`} disabled={!canRedo} onClick={() => useStore.getState().redo()} />
      </div>
      <Button variant="ghost" size="sm" icon="grid" disabled={empty} onClick={relayout}>{tr('top.autoLayout')}</Button>
      <Select
        size="sm" icon="palette" aria-label={tr('top.style')} value={scene.theme}
        options={THEME_IDS.map((id) => ({ value: id, label: THEMES[id].name }))}
        onChange={(e) => useStore.getState().apply((s) => ({ ...s, theme: e.target.value as ThemeId }))}
      />
      <div className="group">
        <MenuButton
          variant="icon" icon="folder-open" label={tr('top.openMenu')} menuLabel={tr('top.openMenu')}
          items={[
            { label: tr('top.openFile'), onSelect: () => fileRef.current?.click() },
            { label: tr('top.importDrawio'), onSelect: () => drawioRef.current?.click() },
            {
              label: tr('top.pasteDrawio'),
              onSelect: async () => {
                const text = await navigator.clipboard?.readText?.().catch(() => '');
                const pages = text ? await drawioFromText(text).catch(() => null) : null;
                if (pages?.length) await pasteText(text!, viewCenter());
                else toast(tr('toast.clipboardNoDrawio'), { tone: 'warn', description: tr('toast.clipboardNoDrawioHint') });
              },
            },
          ]}
        />
        {wsAvailable ? (
          // The app on this machine: save where you choose, start a new diagram somewhere, or still just download.
          <MenuButton
            variant="icon" icon="save" label={tr('top.saveMenu')} menuLabel={tr('top.saveMenu')}
            items={[
              { label: wsRoot && wsFile ? tr('top.saveNow', { file: wsFile.split('/').pop()! }) : tr('top.saveFirst'), chord: chord('Ctrl+S'), onSelect: () => actions.save() },
              { label: tr('top.saveAs'), chord: chord('Ctrl+Shift+S'), onSelect: () => actions.saveAs() },
              { label: tr('top.newDiagram'), onSelect: () => actions.newDiagram() },
              ...(cloudUser && !cloudCurrent ? [{ label: tr('cloud.saveCurrent'), onSelect: () => void actions.saveToCloud() }] : []),
              { type: 'separator' },
              { label: tr('top.download'), onSelect: () => saveDocFile() },
            ]}
          />
        ) : cloudUser ? (
          // The public site, signed in: save to the cloud, or still download the file.
          <MenuButton
            variant="icon" icon="save" label={tr('top.saveMenu')} menuLabel={tr('top.saveMenu')}
            items={[
              { label: cloudCurrent ? tr('top.saveNow', { file: cloudCurrent.name }) : tr('cloud.saveCurrent'), chord: chord('Ctrl+S'), onSelect: () => void actions.save() },
              { type: 'separator' },
              { label: tr('top.download'), onSelect: () => saveDocFile() },
            ]}
          />
        ) : (
          <IconButton icon="save" label={tr('top.save')} onClick={() => actions.save()} />
        )}
      </div>
      <input
        ref={fileRef} type="file" hidden multiple
        accept=".json,.xdraw.json,.drawio,.dio,.xml,.svg,.png,.jpg,.jpeg,.webp,.pdf,application/json,application/pdf,image/*"
        onChange={(e) => { importFiles([...(e.target.files ?? [])]); e.target.value = ''; }}
      />
      <input
        ref={drawioRef} type="file" hidden multiple accept=".drawio,.dio,.xml,.png,.svg"
        onChange={(e) => { importFiles([...(e.target.files ?? [])]); e.target.value = ''; }}
      />
      <Select
        size="sm" icon="globe" aria-label={tr('top.language')} value={lang}
        options={[{ value: 'vi', label: 'Tiếng Việt' }, { value: 'en', label: 'English' }]}
        onChange={(e) => setLang(e.target.value as 'vi' | 'en')}
      />
      {installed ? (
        // The app on this machine: its version and updates, with a dot when a new version is out.
        <span className="update-wrap">
          <IconButton
            icon="monitor" label={updateReady ? tr('update.openAvailable', { version: versionLabel(updateStatus!.latest!) }) : tr('update.open')}
            onClick={() => setInstalling(true)}
          />
          {updateReady && <span className="update-dot" aria-hidden />}
        </span>
      ) : (
        <IconButton icon="monitor" label={tr('install.open')} onClick={() => setInstalling(true)} />
      )}
      {installing && (installed ? <UpdateDialog onClose={() => setInstalling(false)} /> : <InstallDialog onClose={() => setInstalling(false)} />)}
      <ThemeSwitch
        variant="icon" value={theme.pref} resolved={theme.resolved} onChange={theme.setPref}
        labels={{ group: tr('theme.group'), system: tr('theme.system'), dark: tr('theme.dark'), light: tr('theme.light'), toDark: tr('theme.toDark'), toLight: tr('theme.toLight') }}
      />
      <MenuButton
        variant="primary" icon="download" label={busy ? tr('top.exporting') : tr('top.export')} align="end" disabled={empty || busy}
        menuLabel={tr('top.export')}
        items={[
          { type: 'group', label: 'PNG' },
          { label: tr('export.png4k'), onSelect: () => exportPng({ longEdge: 3840 }, '4k') },
          { label: tr('export.png8k'), onSelect: () => exportPng({ longEdge: 7680 }, '8k') },
          { label: tr('export.png2x'), onSelect: () => exportPng({ scale: 2 }, '2x') },
          { type: 'separator' },
          { label: tr('export.svg'), onSelect: exportSvg },
          ...(wsRoot
            ? [
                { type: 'separator' as const },
                { type: 'group' as const, label: tr('export.toFolder') },
                { label: tr('export.svgHere'), onSelect: () => exportHere('svg') },
                { label: tr('export.pngHere'), onSelect: () => exportHere('png') },
              ]
            : []),
          { type: 'separator' },
          { label: tr('export.transparent'), checked: transparent, onSelect: () => setTransparent((v) => !v) },
        ]}
      />
      <AccountMenu />
    </header>
  );
}
