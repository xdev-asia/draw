/** The Worker's own pages: allow an installed app, and the sign-in problems. Plain HTML, no script. */

type Lang = 'vi' | 'en';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const STYLE = `
:root { color-scheme: light dark; --bg: #f6f4ef; --card: #fff; --ink: #1d1b16; --muted: #6b665c; --line: #e3ded3; --accent: #c2410c; --on-accent: #fff; }
@media (prefers-color-scheme: dark) { :root { --bg: #0f1115; --card: #171a21; --ink: #eceae4; --muted: #9a968c; --line: #2a2e38; --accent: #fb923c; --on-accent: #1d1b16; } }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 16px; background: var(--bg); color: var(--ink);
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { width: 100%; max-width: 440px; background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 28px; }
.brand { display: flex; align-items: center; gap: 8px; font-weight: 600; margin-bottom: 18px; }
.brand svg { width: 22px; height: 22px; }
h1 { font-size: 20px; line-height: 1.3; margin: 0 0 10px; }
p { margin: 0 0 12px; color: var(--muted); }
p b, p code { color: var(--ink); }
code { font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; }
.row { display: flex; gap: 10px; margin-top: 20px; flex-wrap: wrap; }
button, a.btn { flex: 1; min-width: 120px; height: 40px; border-radius: 9px; border: 1px solid var(--line); background: transparent; color: var(--ink);
  font: inherit; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; }
button.primary, a.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
button:focus-visible, a.btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.note { font-size: 13px; margin-top: 16px; }
`;

const MARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';

function page(lang: Lang, title: string, body: string): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · xdev draw</title><style>${STYLE}</style></head>
<body><main><div class="brand">${MARK}<span>xdev draw</span></div>${body}</main></body></html>`;
}

const T = {
  vi: {
    linkTitle: 'Liên kết app trên máy',
    linkBody: (label: string, email: string) => `xdev draw trên máy <b>${esc(label)}</b> muốn dùng tài khoản <b>${esc(email)}</b> để lưu và mở sơ đồ trên cloud.`,
    linkNote: 'Chỉ cho phép nếu bạn vừa bấm Đăng nhập trong app xdev draw trên máy này. Bạn có thể đăng xuất app bất cứ lúc nào trong menu tài khoản.',
    allow: 'Cho phép',
    deny: 'Không',
    deniedTitle: 'Tài khoản chưa được cấp quyền',
    deniedBody: (email: string) => `Tài khoản <b>${esc(email)}</b> đã đăng nhập xDev ID nhưng chưa được cấp quyền dùng xdev draw.`,
    deniedNote: 'Nhờ quản trị viên cấp quyền cho bạn ở id.xdev.asia (trang Ứng dụng → xdev draw), rồi đăng nhập lại.',
    failTitle: 'Chưa đăng nhập được',
    failExpired: 'Lượt đăng nhập này đã hết hạn hoặc đã dùng rồi. Thử đăng nhập lại từ đầu.',
    failCancelled: 'Bạn đã hủy đăng nhập.',
    failServer: 'xDev ID không trả lời như mong đợi. Thử lại sau ít phút.',
    back: 'Về xdev draw',
    retry: 'Đăng nhập lại',
  },
  en: {
    linkTitle: 'Link the app on this computer',
    linkBody: (label: string, email: string) => `xdev draw on <b>${esc(label)}</b> wants to use <b>${esc(email)}</b> to save and open diagrams in the cloud.`,
    linkNote: 'Only allow this if you just pressed Sign in inside the xdev draw app on this computer. You can sign the app out at any time from the account menu.',
    allow: 'Allow',
    deny: 'Cancel',
    deniedTitle: 'This account has no access yet',
    deniedBody: (email: string) => `<b>${esc(email)}</b> signed in to xDev ID but has not been given access to xdev draw.`,
    deniedNote: 'Ask an administrator to grant you access at id.xdev.asia (Apps → xdev draw), then sign in again.',
    failTitle: 'Could not sign you in',
    failExpired: 'This sign-in expired or was already used. Start again.',
    failCancelled: 'You cancelled the sign-in.',
    failServer: 'xDev ID did not answer as expected. Try again in a few minutes.',
    back: 'Back to xdev draw',
    retry: 'Sign in again',
  },
};

export function linkPage(lang: Lang, label: string, email: string, fields: Record<string, string>): string {
  const t = T[lang];
  const hidden = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
  return page(lang, t.linkTitle, `<h1>${t.linkTitle}</h1><p>${t.linkBody(label, email)}</p>
<form method="post" action="/api/auth/app">${hidden}<div class="row">
<button class="primary" type="submit" name="decision" value="allow" autofocus>${t.allow}</button>
<button type="submit" name="decision" value="deny">${t.deny}</button></div></form>
<p class="note">${t.linkNote}</p>`);
}

export function notAllowedPage(lang: Lang, email: string, site: string): string {
  const t = T[lang];
  return page(lang, t.deniedTitle, `<h1>${t.deniedTitle}</h1><p>${t.deniedBody(email)}</p><p>${t.deniedNote}</p>
<div class="row"><a class="btn" href="${esc(site)}/">${t.back}</a></div>`);
}

export function failPage(lang: Lang, why: 'expired' | 'cancelled' | 'server', site: string, returnTo = '/'): string {
  const t = T[lang];
  const text = why === 'expired' ? t.failExpired : why === 'cancelled' ? t.failCancelled : t.failServer;
  const again = `/api/auth/login?return=${encodeURIComponent(returnTo)}`;
  return page(lang, t.failTitle, `<h1>${t.failTitle}</h1><p>${text}</p>
<div class="row"><a class="btn primary" href="${esc(again)}">${t.retry}</a><a class="btn" href="${esc(site)}/">${t.back}</a></div>`);
}
