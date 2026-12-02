// Build the public site (GitHub Pages, draw.xdev.asia): the editor without a server, plus the installers and
// the local app they download, so anyone can install the AI edition on their machine.
//
//   SITE_URL=https://draw.xdev.asia SITE_BASE=/ node scripts/build-pages.mjs
//
// Output: dist/ (the Pages artifact). The workflow passes the URL and path GitHub Pages reports.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Pages reports http:// until it enforces HTTPS itself (never, behind Cloudflare's proxy); the installers must
// still download over https.
const site = (process.env.SITE_URL || 'https://draw.xdev.asia').replace(/\/+$/, '').replace(/^http:\/\/(?!(localhost|127\.0\.0\.1)[:/]|$)/, 'https://');
const base = `/${(process.env.SITE_BASE || '/').replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');
const home = site + base.replace(/\/$/, '');
const vite = (env) => execSync('npx vite build --emptyOutDir' + (env.OUT ? ` --outDir "${env.OUT}"` : ''), { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });

const build = join(root, 'build');
rmSync(build, { recursive: true, force: true });

// 1. The local app the installers download: the full UI served by its own server at /, the server, the skills.
//    Its install dialog points back here (VITE_XDRAW_HOME).
const app = join(build, 'local');
vite({ OUT: join(app, 'dist'), VITE_XDRAW_STATIC: '', VITE_XDRAW_HOME: home, XDRAW_BASE: '/' });
cpSync(join(root, 'server'), join(app, 'server'), { recursive: true });
cpSync(join(root, 'skills'), join(app, 'skills'), { recursive: true });
writeFileSync(join(app, 'package.json'), JSON.stringify({ type: 'module', private: true, name: 'xdev-draw-local' }));
const ws = JSON.parse(readFileSync(join(root, 'node_modules/ws/package.json'), 'utf8')).version;
execSync(`npm install --no-audit --no-fund --no-package-lock ws@${ws}`, { cwd: app, stdio: 'inherit' });

// 2. The public site: the editor with AI, the folder and Piper hidden (src/env.ts), under the Pages path.
vite({ VITE_XDRAW_STATIC: '1', XDRAW_BASE: base });
const dist = join(root, 'dist');
mkdirSync(join(dist, 'download'), { recursive: true });
const tgz = join(dist, 'download', 'xdev-draw-local.tar.gz');
execSync(`tar -czf "${tgz}" .`, { cwd: app, stdio: 'inherit' });
// version.json is what installed copies check for updates: it also names the download's checksum,
// which the installers verify before replacing anything.
const bytes = readFileSync(tgz);
const version = JSON.parse(readFileSync(join(dist, 'version.json'), 'utf8'));
version.download = { sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
writeFileSync(join(dist, 'version.json'), JSON.stringify(version, null, 1) + '\n');

// 3. The installers, downloading from this site (they name the public site by default; a fork's site differs).
for (const f of ['install.ps1', 'install.sh']) {
  writeFileSync(join(dist, f), readFileSync(join(root, 'deploy/install', f), 'utf8').replaceAll('https://draw.xdev.asia', home));
}
// Serve files as they are (no Jekyll on Pages).
writeFileSync(join(dist, '.nojekyll'), '');
console.log(`Built the public site for ${home}/ · xdev-draw ${version.version} (build ${version.build ?? 'dev'})`);
