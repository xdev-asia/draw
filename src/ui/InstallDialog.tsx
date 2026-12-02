import { CodeBlock, Dialog, Segmented } from '@xdev-asia/ui';
import { useState } from 'react';
import { STATIC } from '../env';
import { APP_VERSION, versionLabel } from '../version';
import { useT } from '../i18n';

type Os = 'windows' | 'mac' | 'linux';

const guessOs = (): Os => (/Mac|iPhone|iPad/.test(navigator.platform) ? 'mac' : /Linux/.test(navigator.platform) ? 'linux' : 'windows');

/** One command per platform that installs xdev-draw to run locally, started at login. */
export function InstallDialog({ onClose }: { onClose: () => void }) {
  const tr = useT();
  const [os, setOs] = useState<Os>(guessOs);
  // The deployed copies (a hub, the public site) serve the installers; a local copy points at the one it came
  // from, set at build time (VITE_XDRAW_HOME), else the public site.
  const local = !STATIC && /^(localhost|127\.0\.0\.1)/.test(location.host);
  const origin = local ? import.meta.env.VITE_XDRAW_HOME || 'https://draw.xdev.asia' : `${location.origin}${import.meta.env.BASE_URL}`.replace(/\/$/, '');
  const win = os === 'windows';
  const install = win ? `irm ${origin}/install.ps1 | iex` : `curl -fsSL ${origin}/install.sh | bash`;
  const remove = win ? `$env:XDRAW_UNINSTALL=1; irm ${origin}/install.ps1 | iex` : `curl -fsSL ${origin}/install.sh | bash -s -- --uninstall`;
  const labels = { copy: tr('install.copy'), copied: tr('install.copied') };

  return (
    <Dialog
      modal size="wide" title={tr('install.title')} description={tr('install.description')}
      cancelLabel={null} actions={null} dismissible onCancel={onClose} labels={{ close: tr('install.close') }}
    >
      <div className="install">
        <Segmented
          label={tr('install.os')} value={os} onChange={(v) => setOs(v as Os)}
          options={[{ value: 'windows', label: 'Windows' }, { value: 'mac', label: 'macOS' }, { value: 'linux', label: 'Linux' }]}
        />
        <ol className="install-steps">
          <li>
            <b>{tr('install.needs')}</b>
            <span>{win ? tr('install.needsWin') : os === 'mac' ? tr('install.needsMac') : tr('install.needsLinux')}</span>
          </li>
          <li>
            <b>{win ? tr('install.runWin') : tr('install.runUnix')}</b>
            <CodeBlock code={install} language={win ? 'PowerShell' : 'Terminal'} labels={labels} />
          </li>
          <li>
            <b>{tr('install.after')}</b>
            <span>{win ? tr('install.afterWin') : os === 'mac' ? tr('install.afterMac') : tr('install.afterLinux')}</span>
          </li>
        </ol>
        <details className="install-more">
          <summary>{tr('install.uninstall')}</summary>
          <CodeBlock code={remove} language={win ? 'PowerShell' : 'Terminal'} labels={labels} />
          <p className="hint">{tr('install.portHint')}</p>
        </details>
        <p className="hint">{tr('install.updates')}</p>
        <p className="hint version-foot">{tr('version.running', { version: versionLabel(APP_VERSION) })}{APP_VERSION.commit ? ` · ${APP_VERSION.commit}` : ''}</p>
      </div>
    </Dialog>
  );
}
