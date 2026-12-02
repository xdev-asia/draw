// Build the VS Code extension: the web app, the skills and the server bundled into vscode/app,
// then package vscode/ into a .vsix.
//
//   node scripts/build-vscode.mjs [--out file.vsix]   (run `npm run build` or `npx vite build` first)
//
// The release workflow (.github/workflows/vscode.yml) runs this and publishes the result.
import { execFileSync, execSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(root, 'vscode', 'app');
const at = process.argv.indexOf('--out');
const out = at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]) : join(root, 'vscode', 'xdev-draw.vsix');
if (!existsSync(join(root, 'dist', 'index.html'))) throw new Error('No dist/: run `npx vite build` first.');

rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
cpSync(join(root, 'dist'), join(app, 'dist'), { recursive: true });
cpSync(join(root, 'skills'), join(app, 'skills'), { recursive: true });
// The extension ships under the repository's license.
copyFileSync(join(root, 'LICENSE'), join(root, 'vscode', 'LICENSE'));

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

mkdirSync(dirname(out), { recursive: true });
// The same vsce as the release workflow publishes with.
const args =['--yes', '@vscode/vsce@4.1.1', 'package', '--no-dependencies', '--out', out];
const opts = { cwd: join(root, 'vscode'), stdio: 'inherit' };
// npx is a .cmd on Windows, which only a shell runs: quote each argument for it.
if (process.platform === 'win32') execSync(`npx ${args.map((a) => `"${a}"`).join(' ')}`, opts);
else execFileSync('npx', args, opts);
console.log(`Built ${out}`);
