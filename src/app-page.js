// The new Astryx look of the chat, served at / (the previous page stays at /classic).
// The app itself is built from web/ (see scripts/embed-web.mjs) into app.generated.js; this only wraps it in a page
// and hands it what the server knows about the visitor (the same facts the current page gets).
import { APP_CSS, APP_CSS_PATH, APP_FONTS, APP_JS, APP_JS_PATH, OPENUI_CSS_PATH, OPENUI_JS_PATH } from './app.generated.js';
import { EARTH_JS } from './earth.js';
import { COMPUTERS_URL } from './settings-dialog.js';
import { i18nScript } from './i18n.js';
import { ZH, ZH_PATTERNS, ZH_HELPERS } from './i18n-zh.js';
import { HI, HI_PATTERNS } from './i18n-hi.js';
import { DE, DE_PATTERNS } from './i18n-de.js';
import { UK, UK_PATTERNS } from './i18n-uk.js';
import { NL, NL_PATTERNS } from './i18n-nl.js';
import { AR, AR_PATTERNS } from './i18n-ar.js';
import { FR, FR_PATTERNS } from './i18n-fr.js';
import { ES, ES_PATTERNS } from './i18n-es.js';
import { DA, DA_PATTERNS } from './i18n-da.js';
import { TR, TR_PATTERNS } from './i18n-tr.js';
import { JA, JA_PATTERNS } from './i18n-ja.js';
import { langScript, wantsAsian } from './i18n-script.js';
import { CATS, ICON_HEAD, KEY_PAGES, PROVIDER_CARDS, PROVIDER_NAMES, GITHUB_APP_URL, seoHead, loginHook } from './page.js';

const LS = new RegExp('[\\u2028\\u2029]', 'g');
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(LS, '');

// The shared Flisk bar is mounted first in <body>, in the page flow; the fixed app sits below it, whatever height the bar has.
const BAR_CSS = '.vv-root{top:calc(var(--vv-top,0px) + var(--fbar,0px));height:calc(var(--vv-h,100dvh) - var(--fbar,0px))}';
const BAR_JS = `(function(){var r=document.documentElement,h;function find(){return [].find.call(document.body.children,function(e){return /2147483000/.test(e.style.cssText)})}function set(){r.style.setProperty('--fbar',(h?h.offsetHeight:0)+'px')}function go(){h=find();if(!h)return setTimeout(go,100);set();if(window.ResizeObserver)new ResizeObserver(set).observe(h)}go()})();`;

// The Ukrainian dictionary (about 40 KB) goes only to a visit from Ukraine or from a browser that asks for Ukrainian; everyone else keeps the small page.
export const wantsUk = (geo, acceptLanguage) => geo === 'UA' || /(^|[,;\s])uk\b/i.test(String(acceptLanguage || ''));

const TITLES = { tr: "Flisk Chat: tek cümleyle web sitesi ve uygulama yap", da: "Flisk Chat: byg en hjemmeside og app med én sætning", uk: "Flisk Chat: сайт і застосунок одним реченням", nl: "Flisk Chat: een website en app bouwen met één zin", ar: "Flisk Chat: بناء موقع وتطبيق بجملة واحدة", fr: "Flisk Chat : créer un site et une appli en une phrase", es: "Flisk Chat: crea una web y una app con una frase", de: 'Flisk Chat: Website und App aus einem Satz bauen', hi: 'Flisk Chat: एक वाक्य से वेबसाइट और ऐप बनाएँ', ja: 'Flisk Chat: 一言でウェブサイトとアプリを作る', zh: 'Flisk Chat: 一句话做出网站和应用' };
// The language script a page ships. /ja/ and /zh/ are in that language on purpose; at / the browser language (or, failing that, the
// visitor's country) picks Ukrainian, Japanese or Chinese, and a saved "English" choice turns it off. English visitors get no dictionary.
function pageLangScript(lang, geo, acceptLanguage) {
  if (lang === 'ja') return `\n<script>${langScript('ja', JA, JA_PATTERNS, true)}</script>`;
  if (lang === 'de') return `\n<script>${langScript('de', DE, DE_PATTERNS, true)}</script>`;
  if (lang === 'hi') return `\n<script>${langScript('hi', HI, HI_PATTERNS, true)}</script>`;
  if (lang === 'uk') return `\n<script>${langScript('uk', UK, UK_PATTERNS, true)}</script>`;
  if (lang === 'nl') return `\n<script>${langScript('nl', NL, NL_PATTERNS, true)}</script>`;
  if (lang === 'ar') return `\n<script>${langScript('ar', AR, AR_PATTERNS, true)}</script>`;
  if (lang === 'fr') return `\n<script>${langScript('fr', FR, FR_PATTERNS, true)}</script>`;
  if (lang === 'da') return `\n<script>${langScript('da', DA, DA_PATTERNS, true)}</script>`;
  if (lang === 'tr') return `\n<script>${langScript('tr', TR, TR_PATTERNS, true)}</script>`;
  if (lang === 'es') return `\n<script>${langScript('es', ES, ES_PATTERNS, true)}</script>`;
  if (lang === 'zh') return `\n<script>${langScript('zh', ZH, ZH_PATTERNS, true, ZH_HELPERS)}</script>`;
  const asian = wantsAsian(geo, acceptLanguage);
  if (asian === 'ja') return `\n<script>${langScript('ja', JA, JA_PATTERNS, false)}</script>`;
  if (asian === 'de') return `\n<script>${langScript('de', DE, DE_PATTERNS, false)}</script>`;
  if (asian === 'hi') return `\n<script>${langScript('hi', HI, HI_PATTERNS, false)}</script>`;
  if (asian === 'ar') return `\n<script>${langScript('ar', AR, AR_PATTERNS, false)}</script>`;
  if (asian === 'tr') return `\n<script>${langScript('tr', TR, TR_PATTERNS, false)}</script>`;
  if (asian === 'zh') return `\n<script>${langScript('zh', ZH, ZH_PATTERNS, false, ZH_HELPERS)}</script>`;
  return wantsUk(geo, acceptLanguage) ? `\n<script>${geo === 'UA' ? 'window.__GEO="UA";' : ''}${i18nScript()}</script>` : '';
}

// Locales that read right-to-left. Only `ar` ships today; he/fa/ur stay listed so a future language page gets dir=rtl without another pass (#731).
export const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur']);

export function chatPage({ login = null, anon = false, connected = [], models = [], names = {}, theme = 'earth', here = null, pod = '', inf = '', embed = false, autoSubmit = false, lang = 'en', geo = '', acceptLanguage = '' } = {}) {
  const boot = { embed, autoSubmit, login, anon, connected, models, names, theme, here, pod, inf, cats: CATS, cards: PROVIDER_CARDS, providerNames: PROVIDER_NAMES, keyPages: KEY_PAGES, appUrl: GITHUB_APP_URL, computersUrl: COMPUTERS_URL, openui: { js: OPENUI_JS_PATH, css: OPENUI_CSS_PATH } };
  const LANGS = ['ja', 'zh', 'hi', 'de', 'uk', 'nl', 'ar', 'fr', 'es', 'da', 'tr'];
  return `<!doctype html><html lang="${LANGS.includes(lang) ? lang : 'en'}"${RTL_LANGS.has(lang) ? ' dir="rtl"' : ''}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<title>${TITLES[lang] || 'Flisk Chat'}</title>${seoHead(lang, TITLES[lang] || 'Flisk Chat')}
${ICON_HEAD}
<script defer data-domain="chat.flisk.si" src="https://flisk.sh/a.js"></script>
${embed ? '' : `<script src="https://flisk.si/assets/bar.js" data-product="Chat" data-icon="chat" data-accent="#2F7D4A" data-free-key data-siblings="Cilytics,Ranker" data-text="Type a task and a computer does it." defer></script>`}
<link rel="modulepreload" href="${APP_JS_PATH}"><link rel="stylesheet" href="${APP_CSS_PATH}">
<style>${embed ? '' : BAR_CSS}</style></head><body>${embed ? '' : '<canvas id="earth" class="earthc" aria-hidden="true"></canvas>'}<div id="root"></div>${loginHook(login, anon)}
<script>window.__BOOT__=${json(boot)}</script>
<script type="module" src="${APP_JS_PATH}"></script>
${embed ? '' : `<script src="${EARTH_PATH}"></script>\n<script>${BAR_JS}</script>`}${pageLangScript(lang, geo, acceptLanguage)}</body></html>`;
}

// The embedded chat can be framed by grow.flisk.si (and analytics, as everywhere); nothing else.
export const embedCsp = (csp) => csp.replace(/frame-ancestors [^;]*/, 'frame-ancestors https://grow.flisk.si https://analytics.flisk.si https://founder.flisk.si');

// The app's own files (JS, CSS, fonts) come from this origin, so the page policy allows 'self' for them.
// The new app also frames studio.flisk.si: the Studio plugin (photo editor) runs there and chat sends it commands with postMessage. /classic does not.
export const STUDIO_ORIGIN = 'https://studio.flisk.si';
export const appCsp = (csp) => csp.replace('script-src ', "script-src 'self' ").replace('style-src ', "style-src 'self' ").replace('font-src ', "font-src 'self' ").replace("frame-src 'self'", `frame-src 'self' ${STUDIO_ORIGIN}`);

// /_app/<name>.<hash>.<ext>: the app's files, kept by browsers for a year because the name changes with the content (#351).
// A page from the version before a deploy can still ask for an old name for a moment; it gets today's file, not kept.
// The Earth script is the same for every visitor, so it is a file of its own at a name made from its content (#164): a returning
// visitor keeps it for a year instead of downloading it inside every page. FNV-1a, twice with different seeds: a cache-busting name, not a secret.
const nameOf = (text) => {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x01000193) >>> 0; }
  return (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')).slice(0, 12);
};
export const EARTH_PATH = `/_app/earth.${nameOf(EARTH_JS)}.js`;
const TYPES = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2' };
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export function appAsset(path) {
  const m = /^\/_app\/(app|font|earth)\.[0-9a-f]{12}\.(js|css|woff2)$/.exec(path);
  if (!m) return null;
  const [, name, ext] = m;
  const now = path === APP_JS_PATH || path === APP_CSS_PATH || path === EARTH_PATH || path in APP_FONTS;
  let body;
  if (path in APP_FONTS) body = b64(APP_FONTS[path]);
  else if (name === 'app' && ext === 'js') body = APP_JS;
  else if (name === 'app' && ext === 'css') body = APP_CSS;
  else if (name === 'earth' && ext === 'js') body = EARTH_JS;
  else return null;
  return new Response(body, { headers: { 'content-type': TYPES[ext], 'cache-control': now ? 'public, max-age=31536000, immutable' : 'no-store', 'x-content-type-options': 'nosniff', ...(ext !== 'woff2' ? { vary: 'Accept-Encoding' } : {}) } });
}
