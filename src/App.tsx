import { Spinner, Tabs, Toaster } from '@xdev-asia/ui';
import { useEffect, useState } from 'react';
import { useAppTheme } from './appTheme';
import { useAttachments } from './attachments';
import { Canvas } from './editor/Canvas';
import { Toolbar } from './editor/Toolbar';
import { forwardKeysToVsCode } from './embed';
import { fontsReady } from './fonts';
import { lang, useT } from './i18n';
import { resetMeasureCache } from './measure';
import { SAMPLE, SAMPLE_EN } from './sample';
import { specToScene } from './spec';
import { hadSavedScene, useStore } from './store';
import { useWorkspace, ws } from './workspace';
import { watchUpdates } from './update';
import { cloud } from './cloud';
import { usePresent } from './present';
import { AiPanel } from './ui/AiPanel';
import { Inspector } from './ui/Inspector';
import { LeftSidebar } from './ui/Palette';
import { SaveDialogHost } from './ui/SaveDialog';
import { TopBar } from './ui/TopBar';

export function App() {
  const tr = useT();
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<'ai' | 'props'>('ai');
  const selected = useStore((s) => s.selNodes.length + s.selEdges.length);
  const aiFocus = useAttachments((s) => s.focus);
  const theme = useAppTheme();
  // Presenting: only the canvas (and the presentation's own controls) stay on screen.
  const presenting = usePresent((s) => s.on);

  useEffect(() => {
    (async () => {
      // Text is measured to size the boxes, so nothing is drawn before the fonts are in.
      await fontsReady();
      resetMeasureCache();
      if (!hadSavedScene) {
        const scene = await specToScene(lang() === 'en' ? SAMPLE_EN : SAMPLE, { theme: 'paper', showTitle: true });
        const st = useStore.getState();
        useStore.setState({ scene, pages: st.pages.map((p) => (p.id === st.pageId ? { ...p, scene } : p)), past: [], future: [] });
      }
      setReady(true);
      // The drawing folder (local and VS Code), then the file VS Code asked for.
      const params = new URLSearchParams(location.search);
      if (params.get('embed')) {
        document.documentElement.dataset.embed = params.get('embed')!;
        useWorkspace.setState({ autosave: true });
        if (params.get('embed') === 'vscode') forwardKeysToVsCode();
      }
      await ws.init();
      // The account (xDev ID) and its diagrams in the cloud, where a cloud answers.
      void cloud.init();
      // The app installed on this machine: notices when a new version is out, or has been put in place.
      if (!params.get('embed')) watchUpdates();
      const file = params.get('file');
      if (file) await ws.openFile(file).catch(() => {});
    })();
  }, []);

  // Selecting something brings up its properties; dropping pictures for review brings up the AI panel.
  useEffect(() => {
    if (selected > 0) setTab('props');
  }, [selected]);
  useEffect(() => {
    if (aiFocus > 0) setTab('ai');
  }, [aiFocus]);

  if (!ready) {
    return (
      <div className="boot">
        <Spinner size="md" label={tr('app.loading')} />
      </div>
    );
  }

  return (
    <div className={`app${presenting ? ' presenting' : ''}`}>
      <TopBar theme={theme} />
      <div className="main">
        <LeftSidebar />
        <div className="stage">
          <Canvas />
          <Toolbar />
        </div>
        <aside className="side" aria-label={tr('side.label')}>
          <Tabs
            label={tr('side.label')} idPrefix="side" value={tab} onChange={(id) => setTab(id as 'ai' | 'props')}
            items={[{ id: 'ai', label: tr('side.ai') }, { id: 'props', label: tr('side.props') }]}
          />
          {/* Both stay mounted so an AI run keeps going while you look at properties. */}
          <div className="tab-pane" role="tabpanel" id="side-panel-ai" aria-labelledby="side-tab-ai" hidden={tab !== 'ai'}>
            <AiPanel />
          </div>
          <div className="tab-pane" role="tabpanel" id="side-panel-props" aria-labelledby="side-tab-props" hidden={tab !== 'props'}>
            <Inspector />
          </div>
        </aside>
      </div>
      <SaveDialogHost />
      <Toaster labels={{ region: tr('app.notifications'), dismiss: tr('app.dismiss') }} />
    </div>
  );
}
