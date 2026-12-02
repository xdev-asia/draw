import { callback, linkDecide, linkStart, linkToken, login, logout, me, need } from './auth';
import { handleDocs } from './docs';
import { HttpError, json, type Env } from './http';
import { handlePrefs } from './prefs';

/**
 * xdev-draw cloud: sign-in with xDev ID and the diagrams that follow an account. Routed on draw.xdev.asia/api/*,
 * in front of the static site on GitHub Pages.
 *
 *   GET  /api/auth/login?return=/path   → xDev ID → GET /api/auth/callback
 *   POST /api/auth/logout               GET /api/me
 *   GET  /api/auth/app?…  POST /api/auth/app   POST /api/auth/token   (linking the installed app)
 *   GET|POST /api/cloud/docs   GET|PUT|PATCH|DELETE /api/cloud/docs/:id   GET|PUT /api/cloud/prefs
 */
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    // Deployed before the xDev ID client exists: the editor hides the account instead of offering a broken sign-in.
    if (!env.OIDC_CLIENT_ID || !env.OIDC_CLIENT_SECRET) {
      if (path === '/api/me') return json(200, { user: null, cloud: false });
      return json(503, { error: 'not_configured' });
    }
    try {
      if (path === '/api/auth/login' && req.method === 'GET') return await login(req, env, ctx);
      if (path === '/api/auth/callback' && req.method === 'GET') return await callback(req, env);
      if (path === '/api/auth/logout' && req.method === 'POST') return await logout(req, env, ctx);
      if (path === '/api/me' && req.method === 'GET') return await me(req, env, ctx);
      if (path === '/api/auth/app' && req.method === 'GET') return await linkStart(req, env, ctx);
      if (path === '/api/auth/app' && req.method === 'POST') return await linkDecide(req, env, ctx);
      if (path === '/api/auth/token' && req.method === 'POST') return await linkToken(req, env);
      if (path === '/api/cloud/docs' || path.startsWith('/api/cloud/docs/')) {
        const c = await need(req, env, ctx);
        return await handleDocs(req, env, ctx, c, path.slice('/api/cloud/docs'.length));
      }
      if (path === '/api/cloud/prefs') return await handlePrefs(req, env, await need(req, env, ctx));
      return json(404, { error: 'not_found' });
    } catch (err) {
      if (err instanceof HttpError) return json(err.status, { error: err.code, ...err.extra });
      console.error('unhandled', err instanceof Error ? err.stack : String(err));
      return json(500, { error: 'server_error' });
    }
  },
} satisfies ExportedHandler<Env>;
