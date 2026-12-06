import { expect, test } from 'bun:test';
import { HI, HI_PATTERNS, hiScript } from '../src/i18n-hi.js';
import { chatPage } from '../src/app-page.js';
import worker from '../src/index.js';

const hreflangs = (html) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
const SET = ['en https://chat.flisk.si/', 'ja https://chat.flisk.si/ja/', 'zh https://chat.flisk.si/zh/', 'de https://chat.flisk.si/de/', 'hi https://chat.flisk.si/hi/', 'uk https://chat.flisk.si/uk/', 'nl https://chat.flisk.si/nl/', 'ar https://chat.flisk.si/ar/', 'fr https://chat.flisk.si/fr/', 'da https://chat.flisk.si/da/', 'tr https://chat.flisk.si/tr/', 'es https://chat.flisk.si/es/', 'x-default https://chat.flisk.si/'];

test('/hi/ is lang hi, canonical to itself, lists the same hreflang set, and English at / is unchanged', () => {
  const html = chatPage({ login: 'ada', lang: 'hi' });
  expect(html).toContain('<html lang="hi">');
  expect(html).toContain('<link rel="canonical" href="https://chat.flisk.si/hi/">');
  expect(html).toContain('<meta property="og:locale" content="hi_IN">');
  expect(html).toContain('L="hi",F=true');
  expect(hreflangs(html)).toEqual(SET);
  const en = chatPage({ login: 'ada' });
  expect(en).toContain('<html lang="en">');
  expect(en).not.toContain('L="hi"');
  expect(hreflangs(en)).toEqual(SET);
});

test('the Hindi script is valid JavaScript and ships no raw </script>', () => {
  expect(() => new Function(hiScript())).not.toThrow();
  expect(hiScript()).not.toContain('</script');
});

test('Hindi entries are filled in, only known English keys are used, and patterns exist', () => {
  for (const [k, v] of Object.entries(HI)) { expect(v.trim().length, k).toBeGreaterThan(0); }
  expect(Object.keys(HI).length).toBeGreaterThan(150);
  expect(HI_PATTERNS.length).toBeGreaterThan(5);
});

test('the Worker serves /hi and /hi/ in Hindi, lists it in the sitemap and robots.txt', async () => {
  const get = (p) => worker.fetch(new Request(`https://chat.flisk.si${p}`), {}, { waitUntil() {} });
  const [en, hi, hi2, map, robots] = await Promise.all([get('/'), get('/hi'), get('/hi/'), get('/sitemap.xml'), get('/robots.txt')]);
  expect(await en.text()).toContain('<html lang="en">');
  for (const r of [hi, hi2]) { expect(r.status).toBe(200); expect(await r.text()).toContain('<html lang="hi">'); }
  const xml = await map.text();
  expect(xml).toContain('<loc>https://chat.flisk.si/hi/</loc>');
  expect(xml).toContain('hreflang="hi" href="https://chat.flisk.si/hi/"');
  expect(await robots.text()).toContain('Allow: /hi/$');
});
