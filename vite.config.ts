import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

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

export default defineConfig({
  // GitHub Pages without a custom domain serves the site under /<repo>/; the workflow passes that path.
  base: process.env.XDRAW_BASE || '/',
  plugins: [react(), process.env.VITE_XDRAW_STATIC === '1' && cspMeta()],
  server: {
    host: '127.0.0.1',
    port: 5317,
    // Build output for the VS Code extension and icon drafts are not part of the app.
    watch: { ignored: ['**/vscode/**', '**/scripts/icons-raw/**'] },
    proxy: {
      '/api': { target: 'http://127.0.0.1:4317', changeOrigin: false },
    },
  },
});
