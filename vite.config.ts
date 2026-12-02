import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/**
 * The build's version: package.json's version, a build number (commits on the branch, the same wherever it is built:
 * GitHub Actions, the hub's image, a laptop) and the commit. The dev server is "dev". The app shows it, and installed
 * copies compare it with <source>/version.json to find updates. CI and the Dockerfile pass XDRAW_BUILD / XDRAW_COMMIT.
 */
function buildInfo(dev: boolean) {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const git = (cmd: string) => {
    try {
      return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      return '';
    }
  };
  const count = process.env.XDRAW_BUILD || git('git rev-list --count HEAD');
  const commit = (process.env.XDRAW_COMMIT || process.env.GITHUB_SHA || git('git rev-parse HEAD')).slice(0, 7);
  return {
    name: 'xdev-draw',
    version: String(pkg.version),
    build: !dev && /^\d+$/.test(count) ? Number(count) : null,
    commit: commit || null,
    date: new Date().toISOString(),
  };
}

/** version.json next to index.html, for the server (/api/version) and for installed copies checking for updates. */
const versionFile = (info: ReturnType<typeof buildInfo>): Plugin => ({
  name: 'xdraw-version',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(info, null, 1) + '\n' });
  },
});

/**
 * The public web build (GitHub Pages) has no server to send a Content-Security-Policy header, so the page
 * carries the same policy as server/index.ts in a meta tag. frame-ancestors cannot be set that way; the rest can.
 */
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'";

/**
 * The public site sits behind Cloudflare, which injects its Web Analytics beacon. Cloudflare already serves every byte
 * of the site, so allowing its beacon trusts no one new; anything else stays blocked.
 */
const STATIC_CSP = CSP
  .replace("script-src 'self'", "script-src 'self' https://static.cloudflareinsights.com")
  .replace("connect-src 'self'", "connect-src 'self' https://cloudflareinsights.com");

const cspMeta = (): Plugin => ({
  name: 'xdraw-csp-meta',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: STATIC_CSP }, injectTo: 'head-prepend' }],
});

export default defineConfig(({ command }) => {
  const info = buildInfo(command === 'serve');
  return {
    // GitHub Pages without a custom domain serves the site under /<repo>/; the workflow passes that path.
    base: process.env.XDRAW_BASE || '/',
    plugins: [react(), versionFile(info), process.env.VITE_XDRAW_STATIC === '1' && cspMeta()],
    define: { __XDRAW_BUILD__: JSON.stringify(info) },
    server: {
      host: '127.0.0.1',
      port: 5317,
      // Build output for the VS Code extension and icon drafts are not part of the app.
      watch: { ignored: ['**/vscode/**', '**/scripts/icons-raw/**'] },
      proxy: {
        '/api': { target: 'http://127.0.0.1:4317', changeOrigin: false },
      },
    },
  };
});
