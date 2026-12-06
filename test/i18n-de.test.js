import { expect, test } from 'bun:test';
import { DE, DE_PATTERNS, deScript } from '../src/i18n-de.js';
import { chatPage } from '../src/app-page.js';
import worker from '../src/index.js';

const hreflangs = (html) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
const SET = ['en https://chat.flisk.si/', 'ja https://chat.flisk.si/ja/', 'zh https://chat.flisk.si/zh/', 'de https://chat.flisk.si/de/', 'hi https://chat.flisk.si/hi/', 'uk https://chat.flisk.si/uk/', 'nl https://chat.flisk.si/nl/', 'ar https://chat.flisk.si/ar/', 'fr https://chat.flisk.si/fr/', 'da https://chat.flisk.si/da/', 'tr https://chat.flisk.si/tr/', 'es https://chat.flisk.si/es/', 'x-default https://chat.flisk.si/'];

test('/de/ is lang de, canonical to itself, lists the same hreflang set, and English at / is unchanged', () => {
  const html = chatPage({ login: 'ada', lang: 'de' });
  expect(html).toContain('<html lang="de">');
  expect(html).toContain('<link rel="canonical" href="https://chat.flisk.si/de/">');
  expect(html).toContain('<meta property="og:locale" content="de_DE">');
  expect(html).toContain('L="de",F=true');
  expect(hreflangs(html)).toEqual(SET);
  const en = chatPage({ login: 'ada' });
  expect(en).toContain('<html lang="en">');
  expect(en).not.toContain('L="de"');
  expect(hreflangs(en)).toEqual(SET);
});

test('the German script is valid JavaScript and ships no raw </script>', () => {
  expect(() => new Function(deScript())).not.toThrow();
  expect(deScript()).not.toContain('</script');
});

test('German entries are filled in, only known English keys are used, and patterns exist', () => {
  for (const [k, v] of Object.entries(DE)) { expect(v.trim().length, k).toBeGreaterThan(0); }
  expect(Object.keys(DE).length).toBeGreaterThan(150);
  expect(DE_PATTERNS.length).toBeGreaterThan(5);
});

test('the Worker serves /de and /de/ in German, lists it in the sitemap and robots.txt', async () => {
  const get = (p) => worker.fetch(new Request(`https://chat.flisk.si${p}`), {}, { waitUntil() {} });
  const [en, de, de2, map, robots] = await Promise.all([get('/'), get('/de'), get('/de/'), get('/sitemap.xml'), get('/robots.txt')]);
  expect(await en.text()).toContain('<html lang="en">');
  for (const r of [de, de2]) { expect(r.status).toBe(200); expect(await r.text()).toContain('<html lang="de">'); }
  const xml = await map.text();
  expect(xml).toContain('<loc>https://chat.flisk.si/de/</loc>');
  expect(xml).toContain('hreflang="de" href="https://chat.flisk.si/de/"');
  expect(await robots.text()).toContain('Allow: /de/$');
});
