import { test, expect } from 'bun:test';
import { gzipSync } from 'node:zlib';
import { appAsset, chatPage, appCsp, EARTH_PATH } from '../src/app-page.js';
import { APP_JS, APP_CSS, APP_JS_PATH, APP_CSS_PATH, APP_FONTS, OPENUI_JS_PATH, OPENUI_CSS_PATH } from '../src/app.generated.js';

test('the Astryx page links the app files and hands it the visitor facts', () => {
  const html = chatPage({ login: 'ada', connected: ['upstash'], models: [{ id: 'm' }], theme: 'earth' });
  expect(html).toContain('<div id="root">');
  expect(html).toContain('window.__BOOT__=');
  const boot = JSON.parse(/window\.__BOOT__=(.*?)<\/script>/s.exec(html)[1]);
  expect(boot.login).toBe('ada');
  expect(boot.connected).toEqual(['upstash']);
  // The analytics, the shared Flisk bar and the app itself, from this origin at its hashed name (#351).
  expect(html.match(/<script[^>]+src="[^"]+"/g)).toEqual([expect.stringContaining('https://flisk.sh/a.js'), expect.stringContaining('https://flisk.si/assets/bar.js'), `<script type="module" src="${APP_JS_PATH}"`, `<script src="${EARTH_PATH}"`]);
  expect(html).toContain(`<link rel="stylesheet" href="${APP_CSS_PATH}">`);
  expect(html).not.toContain(APP_JS.slice(0, 200));
  expect(html).not.toContain(APP_CSS.slice(0, 200));
  expect(html).toContain('--fbar'); // the app sits below the bar
  expect(APP_JS.length).toBeGreaterThan(1000);
  expect(APP_CSS.length).toBeGreaterThan(1000);
});

test('a hostile value cannot close the boot script', () => {
  const html = chatPage({ login: '</script><script>alert(1)</script>' });
  expect(html.match(/<\/script>/g).length).toBe(6); // analytics + bar + boot + app + Earth + bar offset, nothing more
});

test('the page policy allows the app files from this origin and no data: fonts (#351)', () => {
  const csp = appCsp("default-src 'none'; style-src 'unsafe-inline'; font-src https://fonts.gstatic.com; script-src 'unsafe-inline'");
  expect(csp).toContain("script-src 'self' 'unsafe-inline'");
  expect(csp).toContain("style-src 'self' 'unsafe-inline'");
  expect(csp).toContain("font-src 'self' https://fonts.gstatic.com");
  expect(csp).not.toContain('data:');
  expect(csp).toContain("default-src 'none'");
});

test('the app files are served at hashed names, kept for a year (#351)', async () => {
  const { default: worker } = await import('../src/index.js');
  const env = { SESSION_SECRET: 'x'.repeat(32) };
  const get = (p, method = 'GET') => worker.fetch(new Request('https://chat.test' + p, { method }), env);
  expect(Object.keys(APP_FONTS).length).toBeGreaterThan(0);
  for (const [p, type, body] of [[APP_JS_PATH, 'text/javascript', APP_JS], [APP_CSS_PATH, 'text/css', APP_CSS]]) {
    expect(p).toMatch(/^\/_app\/app\.[0-9a-f]{12}\.(js|css)$/);
    const r = await get(p);
    expect({ p, status: r.status, type: r.headers.get('content-type'), cache: r.headers.get('cache-control'), nosniff: r.headers.get('x-content-type-options') })
      .toEqual({ p, status: 200, type: expect.stringContaining(type), cache: 'public, max-age=31536000, immutable', nosniff: 'nosniff' });
    expect(await r.text()).toBe(body);
  }
  for (const p of Object.keys(APP_FONTS)) {
    const r = await get(p);
    expect({ p, status: r.status, type: r.headers.get('content-type'), cache: r.headers.get('cache-control') }).toEqual({ p, status: 200, type: 'font/woff2', cache: 'public, max-age=31536000, immutable' });
    expect(new TextDecoder().decode((await r.arrayBuffer()).slice(0, 4))).toBe('wOF2');
  }
  expect((await get(APP_JS_PATH, 'HEAD')).status).toBe(200);
  // A page from before a deploy may ask for the previous name: it gets today's file, not kept.
  const old = await get('/_app/app.000000000000.js');
  expect({ status: old.status, cache: old.headers.get('cache-control') }).toEqual({ status: 200, cache: 'no-store' });
  for (const p of ['/_app/font.000000000000.woff2', '/_app/app.js', '/_app/../index.js', '/_app/x.123456789abc.js', '/_app/app.123456789abc.html']) expect({ p, status: (await get(p)).status }).toEqual({ p, status: 404 });
  expect(appAsset('/favicon.ico')).toBe(null);
});

test('the CSS points at the font files, not data: URLs (#351)', () => {
  expect(APP_CSS).not.toContain('data:font');
  const used = [...new Set([...APP_CSS.matchAll(/url\((\/_app\/font\.[0-9a-f]{12}\.woff2)\)/g)].map((m) => m[1]))];
  expect(used.sort()).toEqual(Object.keys(APP_FONTS).sort());
});

test('size budget: the page, the app and its fonts stay small (#351)', () => {
  // Measured 2026-11-22: HTML 14.5 KB, JS 511 KB gzip (Astryx core is most of it, already imported per component),
  // CSS 54 KB gzip, fonts 70 KB. A dependency bump that grows these past the budget fails here.
  // JS limit 540 -> 560 KB on 2026-11-26: answer modes, the plugin picker's icons and Astryx chat parts (547 KB now).
  // JS limit 560 -> 580 KB on 2026-11-26: chat row and answer menus, toasts, tooltips with keycaps and hotkeys (568 KB now; main was 557).
  // JS limit 560 -> 565 KB on 2026-11-29: main was at 559.6 KB; the connector check (Slack parser) adds 0.6 KB.
  // JS limit 580 -> 585 KB on 2026-11-30: main was at 579.4 KB; the ask-first shop question (two buttons, create mode in the store dialog) adds 0.8 KB.
  // JS limit stays 585 KB on 2026-11-30 after the review fixes: the shop-state helper, the guest wording and the sign-in button add about 0.5 KB. The ask card and the create-mode dialog are not lazy-loaded: the card is part of the chat answer and the dialog reuses the connect dialog's body, so a split chunk would save under 1 KB and add a request on the first shop.
  // JS limit 585 -> 590 KB on 2026-12-06: the AI login picker row and runner land at 585.0 KB, right on the old limit.
  // JS limit stays 590 KB on 2026-12-06: the vault storage warning (saveSecret, keyPersisted, the session-only notice) adds about 1.5 KB (#851).
  // HTML limit 32 -> 34 KB on 2026-11-24: every page carries the settings dialog's CSS and script inline (33.1 KB now).
  // JS limit 590 -> 600 KB on 2026-12-07: interfaces in answers (docs/adr/0004: loader, button, merge and correction flow)
  // bring the app to 594 KB. The renderer itself is the lazy openui.js, budgeted below.
  const gz = (s) => gzipSync(s).length;
  const fonts = Object.values(APP_FONTS).reduce((n, b) => n + Math.floor((b.length * 3) / 4), 0);
  const html = chatPage({ login: 'ada', models: [{ id: 'm' }] });
  expect({ html: html.length < 34 * 1024, js: gz(APP_JS) < 600 * 1024, css: gz(APP_CSS) < 70 * 1024, fonts: fonts < 100 * 1024 })
    .toEqual({ html: true, js: true, css: true, fonts: true });
});

test('size budget: the lazy interface bundle (docs/adr/0004) stays small and loads nothing from a CDN', async () => {
  const file = (path) => Bun.file(new URL('../public' + path, import.meta.url)).text();
  const [js, css] = await Promise.all([file(OPENUI_JS_PATH), file(OPENUI_CSS_PATH)]);
  expect({ js: gzipSync(js).length < 950 * 1024, css: gzipSync(css).length < 60 * 1024 }).toEqual({ js: true, css: true });
  expect(js).not.toContain('cdn.jsdelivr.net');
  expect(css).not.toContain('data:font');
});

test('Earth dims behind the text and sinks once a chat starts', async () => {
  const css = await Bun.file(new URL('../web/src/app.css', import.meta.url)).text();
  expect(css).toContain('html[data-scheme=earth].chatting');
  expect(css).toContain('text-shadow');
});

test('the home page is the new design, and the previous one stays at /classic', async () => {
  const { default: worker } = await import('../src/index.js');
  const env = { SESSION_SECRET: 'x'.repeat(32) };
  const get = async (p) => (await worker.fetch(new Request('https://chat.test' + p), env)).text();
  for (const p of ['/', '/next']) expect(await get(p)).toContain('<div id="root">');
  expect(await get('/classic')).not.toContain('<div id="root">');
});

test('phones: the starter chips and the + menu stay readable over the Earth', async () => {
  const css = await Bun.file(new URL('../web/src/app.css', import.meta.url)).text();
  expect(css).toContain('.chips button');
  expect(css).toContain('[role=menu]');
});

test('voice talk is wired: the screen listens through /api/talk and speaks through /voice', async () => {
  const src = await Bun.file(new URL('../web/src/Oracle.jsx', import.meta.url)).text();
  expect(src).toContain("'/api/talk'");
  expect(src).toContain("'/voice?l='");
  expect(src).toContain('getUserMedia');
});

test('voice typing sends the recording to /api/transcribe', async () => {
  const src = await Bun.file(new URL('../web/src/App.jsx', import.meta.url)).text();
  expect(src).toContain("'/api/transcribe'");
  expect(src).not.toContain('Voice typing arrives');
});

test('touch screens get 44px tap targets', async () => {
  const css = await Bun.file(new URL('../web/src/app.css', import.meta.url)).text();
  expect(css).toContain('pointer:coarse');
  expect(css).toContain('min-height:44px');
});

test('the computers dialog uses a short key placeholder that fits', async () => {
  const src = await Bun.file(new URL('../web/src/Pickers.jsx', import.meta.url)).text();
  expect(src).toContain('placeholder="Paste key"');
});

test('compressible HTML and /_app/ JS/CSS responses carry Vary: Accept-Encoding while fonts do not (#716)', async () => {
  const { default: worker } = await import('../src/index.js');
  const env = { SESSION_SECRET: 'x'.repeat(32) };
  const get = (p) => worker.fetch(new Request('https://chat.test' + p), env);
  for (const p of ['/', '/ja/', APP_JS_PATH, APP_CSS_PATH]) {
    const r = await get(p);
    expect(r.headers.get('vary')).toBe('Accept-Encoding');
  }
  const firstFont = Object.keys(APP_FONTS)[0];
  if (firstFont) {
    const rf = await get(firstFont);
    expect(rf.headers.get('vary')).toBe(null);
  }
});

test('all locale meta descriptions stay within 160 characters', () => {
  for (const lang of ['en', 'ja', 'zh', 'de', 'hi', 'uk', 'nl', 'ar', 'fr', 'es', 'da', 'tr']) {
    const html = chatPage({ lang });
    const desc = /name="description" content="([^"]+)"/.exec(html)[1];
    const ogDesc = /property="og:description" content="([^"]+)"/.exec(html)[1];
    const twDesc = /name="twitter:description" content="([^"]+)"/.exec(html)[1];
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(ogDesc).toBe(desc);
    expect(twDesc).toBe(desc);
  }
});

test('localized pages emit og:title and twitter:title matching <title>', () => {
  for (const lang of ['en', 'ja', 'zh', 'de', 'hi', 'uk', 'nl', 'ar', 'fr', 'es']) {
    const html = chatPage({ lang });
    const title = /<title>([^<]+)<\/title>/.exec(html)[1];
    const ogTitle = /property="og:title" content="([^"]+)"/.exec(html)[1];
    const twTitle = /name="twitter:title" content="([^"]+)"/.exec(html)[1];
    expect(ogTitle).toBe(title);
    expect(twTitle).toBe(title);
  }
});

// #164: the home page is per visitor (login, models, theme) and stays no-store, so it must stay small; the static CSS and JS
// live in hashed /_app/ files that a returning visitor keeps for a year.
const home = async () => {
  const { default: worker } = await import('../src/index.js');
  const env = { SESSION_SECRET: 'x'.repeat(32) };
  return worker.fetch(new Request('https://chat.test/'), env);
};

test('the home HTML is under 30 KB and its static inline code stays small (#164)', async () => {
  const res = await home();
  const html = await res.text();
  expect(res.status).toBe(200);
  expect(new TextEncoder().encode(html).length).toBeLessThan(30 * 1024);
  const inline = [...html.matchAll(/<(style|script)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[2]);
  // The per-visitor values (login, models, theme, map position) are allowed inline: they change on every visit.
  const staticCode = inline.filter((b) => !b.startsWith('window.__BOOT__='));
  expect(inline.some((b) => b.startsWith('window.__BOOT__='))).toBe(true);
  // What stays inline is small (the bar's few lines, a style); the Earth client and the app are hashed files. This stops static code
  // from growing back toward the old 183 KB.
  expect(staticCode.reduce((n, b) => n + b.length, 0)).toBeLessThan(2 * 1024);
});

test('the home HTML links the hashed app files instead of carrying them (#164)', async () => {
  const html = await (await home()).text();
  expect(html).toContain(`href="${APP_CSS_PATH}"`);
  expect(html).toContain(`src="${APP_JS_PATH}"`);
  expect(html).toContain(`src="${EARTH_PATH}"`);
});

test('the Earth script is served at a name made from its content, kept for a year (#164)', async () => {
  const { EARTH_JS } = await import('../src/earth.js');
  expect(EARTH_PATH).toMatch(/^\/_app\/earth\.[0-9a-f]{12}\.js$/);
  const res = appAsset(EARTH_PATH);
  expect([res.status, res.headers.get('cache-control'), res.headers.get('content-type')]).toEqual([200, 'public, max-age=31536000, immutable', 'text/javascript; charset=utf-8']);
  expect(await res.text()).toBe(EARTH_JS);
  // An old name gets today's file, not kept (never a stale mix); a made-up name is not a file.
  expect(appAsset('/_app/earth.000000000000.js').headers.get('cache-control')).toBe('no-store');
  expect(appAsset('/_app/earth.zzzzzzzzzzzz.js')).toBe(null);
});

test('the per-visitor home HTML stays no-store (#164)', async () => {
  const res = await home();
  expect(res.headers.get('cache-control')).toBe('no-store');
});
