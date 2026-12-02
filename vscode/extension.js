// xDev Draw for VS Code: opens *.xdraw.json in the xdev-draw editor, with the workspace as the drawing folder.
//
// The editor is the same web app. The extension starts its server (bundled to app/server.cjs) with VS Code's
// own Node runtime, in local mode, pointed at the first workspace folder, and shows the app in a webview.
// The server uses the claude and codex CLIs signed in on this machine, exactly like the standalone app.
const vscode = require('vscode');
const cp = require('child_process');
const net = require('net');
const path = require('path');
const http = require('http');
const fs = require('fs');

const VIEW_TYPE = 'xdevDraw.editor';
let server = null; // { port, proc, ready }
let output = null;

function log(line) {
  output ??= vscode.window.createOutputChannel('xDev Draw');
  output.appendLine(line);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function healthy(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: 1000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

const workspaceFolder = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;

/** Start the bundled server once per window and wait until it answers. */
async function ensureServer(context) {
  if (server) return server.ready;
  const port = await freePort();
  const app = path.join(context.extensionPath, 'app');
  const folder = workspaceFolder();
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    XDRAW_PORT: String(port),
    XDRAW_ROOT: app,
    ...(folder ? { XDRAW_WORKSPACE: folder } : {}),
  };
  delete env.XDRAW_MODE;
  log(`Starting the xdev-draw server on 127.0.0.1:${port}${folder ? ` for ${folder}` : ''}`);
  const proc = cp.spawn(process.execPath, [path.join(app, 'server.cjs')], { env, cwd: app, windowsHide: true });
  proc.stdout.on('data', (d) => log(String(d).trimEnd()));
  proc.stderr.on('data', (d) => log(String(d).trimEnd()));
  proc.on('exit', (code) => {
    log(`The server stopped (exit ${code}).`);
    server = null;
  });
  const ready = (async () => {
    for (let i = 0; i < 80; i++) {
      if (await healthy(port)) return port;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error('The xdev-draw server did not start. See the "xDev Draw" output.');
  })();
  server = { port, proc, ready };
  return ready;
}

function themeKind() {
  const k = vscode.window.activeColorTheme.kind;
  return k === vscode.ColorThemeKind.Light || k === vscode.ColorThemeKind.HighContrastLight ? 'light' : 'dark';
}

/**
 * VS Code shortcuts pressed inside the editor. The editor runs in a frame nested in the webview, and
 * VS Code only takes key presses from the webview itself, so the editor passes the ones it does not use
 * up here (src/embed.ts) and they run as commands. `mod` is Ctrl, or Cmd on a Mac.
 */
const KEYS = {
  'mod+shift+p': 'workbench.action.showCommands',
  f1: 'workbench.action.showCommands',
  'mod+p': 'workbench.action.quickOpen',
  'mod+shift+n': 'workbench.action.newWindow',
  'mod+n': 'workbench.action.files.newUntitledFile',
  'mod+o': 'workbench.action.files.openFile',
  'mod+w': 'workbench.action.closeActiveEditor',
  'mod+f4': 'workbench.action.closeActiveEditor',
  'ctrl+tab': 'workbench.action.nextEditor',
  'ctrl+shift+tab': 'workbench.action.previousEditor',
  'mod+pagedown': 'workbench.action.nextEditor',
  'mod+pageup': 'workbench.action.previousEditor',
  'mod+1': 'workbench.action.focusFirstEditorGroup',
  'mod+2': 'workbench.action.focusSecondEditorGroup',
  'mod+3': 'workbench.action.focusThirdEditorGroup',
  'mod+\\': 'workbench.action.splitEditor',
  'mod+b': 'workbench.action.toggleSidebarVisibility',
  'mod+j': 'workbench.action.togglePanel',
  'ctrl+`': 'workbench.action.terminal.toggleTerminal',
  'ctrl+shift+`': 'workbench.action.terminal.new',
  'mod+shift+e': 'workbench.view.explorer',
  'mod+shift+f': 'workbench.view.search',
  'mod+shift+x': 'workbench.view.extensions',
  'mod+,': 'workbench.action.openSettings',
};
const CODE_NAMES = { Backquote: '`', Backslash: '\\', Comma: ',', PageUp: 'pageup', PageDown: 'pagedown', Tab: 'tab' };

function commandForKey(m) {
  if (!m || typeof m.code !== 'string') return null;
  const name = /^Key[A-Z]$/.test(m.code) ? m.code.slice(3).toLowerCase()
    : /^Digit\d$/.test(m.code) ? m.code.slice(5)
    : /^F\d{1,2}$/.test(m.code) ? m.code.toLowerCase()
    : CODE_NAMES[m.code];
  if (!name) return null;
  const mac = process.platform === 'darwin';
  const tail = [m.shift && 'shift', m.alt && 'alt', name].filter(Boolean).join('+');
  const asMod = (mac ? m.meta : m.ctrl) ? `mod+${tail}` : tail;
  const asCtrl = m.ctrl ? `ctrl+${tail}` : tail;
  return KEYS[asMod] ?? KEYS[asCtrl] ?? null;
}

function html(port, params) {
  const q = new URLSearchParams({ embed: 'vscode', theme: themeKind(), lang: vscode.env.language.startsWith('vi') ? 'vi' : 'en', ...params });
  const src = `http://localhost:${port}/?${q}`;
  const nonce = require('crypto').randomBytes(16).toString('base64');
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src http://localhost:${port} http://127.0.0.1:${port}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>html,body,iframe{margin:0;padding:0;border:0;width:100%;height:100%;overflow:hidden;background:transparent}</style>
</head><body><iframe src="${src}" allow="clipboard-read; clipboard-write"></iframe>
<script nonce="${nonce}">
  const host = acquireVsCodeApi();
  window.addEventListener('message', (e) => {
    if (e.origin === 'http://localhost:${port}' && e.data && e.data.xdraw === 'key') host.postMessage(e.data);
  });
</script></body></html>`;
}

async function show(context, panel, params) {
  try {
    const port = await ensureServer(context);
    panel.webview.options = { enableScripts: true, portMapping: [{ webviewPort: port, extensionHostPort: port }] };
    panel.webview.html = html(port, params);
    panel.webview.onDidReceiveMessage((m) => {
      const command = m && m.xdraw === 'key' ? commandForKey(m) : null;
      if (command) vscode.commands.executeCommand(command).then(undefined, (err) => log(`${command}: ${err.message ?? err}`));
    });
  } catch (err) {
    panel.webview.html = `<p style="font-family:sans-serif;padding:16px">${String(err.message ?? err)}</p>`;
  }
}

/** The path of a file inside the workspace folder, with forward slashes; null when it is outside. */
function relativeToWorkspace(uri) {
  const root = workspaceFolder();
  if (!root) return null;
  const rel = path.relative(root, uri.fsPath);
  return rel.startsWith('..') || path.isAbsolute(rel) ? null : rel.split(path.sep).join('/');
}

class DiagramEditor {
  constructor(context) {
    this.context = context;
  }
  openCustomDocument(uri) {
    return { uri, dispose() {} };
  }
  async resolveCustomEditor(document, panel) {
    const rel = relativeToWorkspace(document.uri);
    if (!rel) {
      panel.webview.html = `<p style="font-family:sans-serif;padding:16px">${vscode.l10n.t('Open the folder that contains this diagram as the workspace to edit it.')}</p>`;
      return;
    }
    await show(this.context, panel, { file: rel });
  }
}

const EMPTY = (title) => JSON.stringify({ xdraw: 2, pages: [{ id: 'page-1', name: title, scene: { title, direction: 'RIGHT', theme: 'paper', showTitle: true, nodes: [], edges: [] } }], pageId: 'page-1' }, null, 1);

async function newDiagram(context, prompt) {
  const root = workspaceFolder();
  if (!root) {
    vscode.window.showWarningMessage(vscode.l10n.t('Open a folder first: diagrams are saved inside the workspace.'));
    return;
  }
  const name = await vscode.window.showInputBox({
    title: vscode.l10n.t('New diagram'),
    prompt: vscode.l10n.t('File name, saved under diagrams/ (use a / for another folder, e.g. docs/architecture)'),
    value: prompt ? 'architecture' : 'diagram',
  });
  if (!name) return;
  const stem = name.trim().replace(/\.xdraw\.json$/i, '');
  const rel = stem.includes('/') ? `${stem}.xdraw.json` : `diagrams/${stem}.xdraw.json`;
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, EMPTY(path.basename(stem)));
  if (!prompt) {
    await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(file), VIEW_TYPE);
    return;
  }
  // "Draw from the workspace": open the new file with the request filled in and started.
  const panel = vscode.window.createWebviewPanel(VIEW_TYPE + '.ai', path.basename(file), vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
  await show(context, panel, { file: rel, prompt, autorun: '1' });
}

function activate(context) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new DiagramEditor(context), {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    }),
    vscode.commands.registerCommand('xdevDraw.newDiagram', () => newDiagram(context)),
    vscode.commands.registerCommand('xdevDraw.drawWorkspace', () =>
      newDiagram(context, vscode.env.language.startsWith('vi') ? 'Vẽ kiến trúc của repo này' : 'Draw the architecture of this repository'),
    ),
    vscode.commands.registerCommand('xdevDraw.open', async () => {
      const panel = vscode.window.createWebviewPanel(VIEW_TYPE + '.app', 'xDev Draw', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
      await show(context, panel, {});
    }),
    vscode.commands.registerCommand('xdevDraw.showLog', () => output?.show()),
    { dispose: () => server?.proc.kill() },
  );
}

function deactivate() {
  server?.proc.kill();
}

module.exports = { activate, deactivate };
