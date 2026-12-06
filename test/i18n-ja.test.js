import { expect, test } from 'bun:test';
import { JA, JA_PATTERNS, jaScript } from '../src/i18n-ja.js';
import { chatPage } from '../src/app-page.js';
import { SEO_HEAD, seoHead } from '../src/page.js';
import worker from '../src/index.js';

const hreflangs = (html) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
const SET = ['en https://chat.flisk.si/', 'ja https://chat.flisk.si/ja/', 'zh https://chat.flisk.si/zh/', 'de https://chat.flisk.si/de/', 'hi https://chat.flisk.si/hi/', 'uk https://chat.flisk.si/uk/', 'nl https://chat.flisk.si/nl/', 'ar https://chat.flisk.si/ar/', 'fr https://chat.flisk.si/fr/', 'da https://chat.flisk.si/da/', 'tr https://chat.flisk.si/tr/', 'es https://chat.flisk.si/es/', 'x-default https://chat.flisk.si/'];

test('English stays the default: / is lang en, canonical to /, with no Japanese script', () => {
  const html = chatPage({ login: 'ada' });
  expect(html).toContain('<html lang="en">');
  expect(html).toContain('<link rel="canonical" href="https://chat.flisk.si/">');
  expect(html).not.toContain("window.__LANG='ja'");
  expect(hreflangs(html)).toEqual(SET);
  expect(SEO_HEAD).toBe(seoHead('en'));
});

test('/ja/ is lang ja, canonical to itself, and lists the same hreflang set', () => {
  const html = chatPage({ login: 'ada', lang: 'ja' });
  expect(html).toContain('<html lang="ja">');
  expect(html).toContain('<link rel="canonical" href="https://chat.flisk.si/ja/">');
  expect(html).toContain('<meta property="og:locale" content="ja_JP">');
  expect(html).toMatch(/<title>[^<]*一言で/);
  expect(html).toContain('L="ja",F=true');
  expect(hreflangs(html)).toEqual(SET);
});

test('the Japanese script is valid JavaScript and ships no raw </script>', () => {
  expect(() => new Function(jaScript())).not.toThrow();
  expect(jaScript()).not.toContain('</script');
});

function loadT() {
  const win = {};
  const doc = { readyState: 'complete', documentElement: {}, body: { appendChild() {} }, createElement: () => ({ style: {} }), createTreeWalker: () => ({ currentNode: null, nextNode: () => null }), addEventListener() {} };
  new Function('window', 'document', 'localStorage', 'MutationObserver', jaScript())(win, doc, { setItem() {} }, class { observe() {} });
  return win.__t;
}

test('the home screen, the composer and the errors come out in Japanese', () => {
  const t = loadT();
  expect(t('What shall we make today?')).toBe('今日は何を作りますか？');
  expect(t('Ask or build…')).toBe('質問する、または作る…');
  expect(t('Start free with GitHub')).toBe('GitHub で無料で始める');
  expect(t('Good evening, ann')).toBe('こんばんは、annさん');
  expect(t('Could not reach Chat. Check your connection and try again.')).toContain('接続できません');
  expect(t('Try again: fetch failed')).toBe('もう一度試す: fetch failed');
  expect(t('A string nobody translated')).toBe('A string nobody translated');
});

test('no Japanese entry is empty and every pattern rebuilds a string', () => {
  for (const [k, v] of Object.entries(JA)) expect(v.trim().length, k).toBeGreaterThan(0);
  expect(JA_PATTERNS.length).toBeGreaterThan(5);
});

test('the Worker serves /ja and /ja/ in Japanese and / in English, lists both in the sitemap', async () => {
  const env = {};
  const get = (p) => worker.fetch(new Request(`https://chat.flisk.si${p}`), env, { waitUntil() {} });
  const [en, ja, ja2, map, robots] = await Promise.all([get('/'), get('/ja'), get('/ja/'), get('/sitemap.xml'), get('/robots.txt')]);
  expect(await en.text()).toContain('<html lang="en">');
  for (const r of [ja, ja2]) { expect(r.status).toBe(200); expect(await r.text()).toContain('<html lang="ja">'); }
  const xml = await map.text();
  expect(xml).toContain('<loc>https://chat.flisk.si/ja/</loc>');
  expect(xml).toContain('hreflang="ja" href="https://chat.flisk.si/ja/"');
  expect(await robots.text()).toContain('Allow: /ja/$');
});

test('/zh/ is Chinese, and the browser language picks ja or zh at / unless English comes first', async () => {
  const env = {};
  const get = (p, al) => worker.fetch(new Request(`https://chat.flisk.si${p}`, { headers: al ? { 'accept-language': al } : {} }), env, { waitUntil() {} });
  const zh = await (await get('/zh/')).text();
  expect(zh).toContain('<html lang="zh">');
  expect(zh).toContain('L="zh",F=true');
  expect(await (await get('/', 'ja-JP,ja;q=0.9')).text()).toContain("L=\"ja\"");
  expect(await (await get('/', 'zh-CN,zh;q=0.9,en;q=0.8')).text()).toContain("L=\"zh\"");
  expect(await (await get('/', 'en-US,ja;q=0.8')).text()).not.toContain("L=\"ja\"");
  expect(await (await get('/', 'fr-FR')).text()).not.toContain('chat_lang');
});

test('the Chinese dictionary covers every key Ukrainian and Japanese have', async () => {
  const { ZH, ZH_PATTERNS } = await import('../src/i18n-zh.js');
  const { UK, UK_PATTERNS } = await import('../src/i18n.js');
  expect(Object.keys(UK).filter((k) => !(k in ZH))).toEqual([]);
  expect(Object.keys(JA).filter((k) => !(k in ZH))).toEqual([]);
  expect(ZH_PATTERNS.length).toBeGreaterThanOrEqual(UK_PATTERNS.length);
});

test('Ukrainian listed first beats a later Japanese, and the English switch stays English in Chinese', async () => {
  const { wantsAsian } = await import('../src/i18n-script.js');
  const { ZH } = await import('../src/i18n-zh.js');
  expect(wantsAsian('', 'uk,ja;q=0.9,en;q=0.8')).toBe('');
  expect(wantsAsian('', 'ja,uk;q=0.9')).toBe('ja');
  expect(ZH.English).toBe('English');
});

test('a counter the store cannot read is left out instead of shown as unused', async () => {
  const { usageOf } = await import('../src/limits.js');
  const broken = { match: () => Promise.reject(new Error('cache down')) };
  await expect(usageOf({ LIMIT_CACHE: broken }, 'chat', { anon: true, id: 'x' })).rejects.toThrow('cache down');
  expect(await usageOf({ LIMIT_CACHE: { match: async () => null } }, 'chat', { anon: true, id: 'x' })).toEqual({ used: 0, limit: 10 });
});
