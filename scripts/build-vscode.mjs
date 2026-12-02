// Build the VS Code extension: the web app, the skills and the server bundled into vscode/app,
// then package vscode/ into a .vsix.
//
//   node scripts/build-vscode.mjs        (run `npm run build` or `npx vite build` first)
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(root, 'vscode', 'app');
if (!existsSync(join(root, 'dist', 'index.html'))) throw new Error('No dist/: run `npx vite build` first.');

rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
cpSync(join(root, 'dist'), join(app, 'dist'), { recursive: true });
cpSync(join(root, 'skills'), join(app, 'skills'), { recursive: true });

// One CommonJS file that VS Code's own Node runs (ELECTRON_RUN_AS_NODE), so the machine needs no Node install.
// import.meta.url is not available in CommonJS: it becomes the bundle's own file URL.
await build({
  entryPoints: [join(root, 'server', 'index.ts')],
  outfile: join(app, 'server.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  define: { 'import.meta.url': '__xdraw_url' },
  banner: { js: "const __xdraw_url = require('url').pathToFileURL(__filename).href;" },
  // ws loads these native helpers only when present; it works without them.
  external: ['bufferutil', 'utf-8-validate'],
  logLevel: 'warning',
});

execSync('npx --yes @vscode/vsce@3 package --no-dependencies --allow-missing-repository --skip-license -o xdev-draw.vsix', {
  cwd: join(root, 'vscode'),
  stdio: 'inherit',
});
console.log('Built vscode/xdev-draw.vsix');
