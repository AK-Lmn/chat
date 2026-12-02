import { expect, test } from 'bun:test';
import { DE } from '../src/i18n-de.js';
import { UK, UK_PATTERNS, ukScript } from '../src/i18n-uk.js';
import { NL, NL_PATTERNS, nlScript } from '../src/i18n-nl.js';
import { AR, AR_PATTERNS, arScript } from '../src/i18n-ar.js';
import { FR, FR_PATTERNS, frScript } from '../src/i18n-fr.js';
import { ES, ES_PATTERNS, esScript } from '../src/i18n-es.js';
import { DA, DA_PATTERNS, daScript } from '../src/i18n-da.js';
import { chatPage } from '../src/app-page.js';
import worker from '../src/index.js';

const LANGS = [
  ['uk', UK, UK_PATTERNS, ukScript],
  ['nl', NL, NL_PATTERNS, nlScript],
  ['ar', AR, AR_PATTERNS, arScript],
  ['fr', FR, FR_PATTERNS, frScript],
  ['es', ES, ES_PATTERNS, esScript],
  ['da', DA, DA_PATTERNS, daScript],
];

for (const [code, dict, patterns, script] of LANGS) {
  test(`${code}: every German key has a filled-in translation, the same key count, and patterns`, () => {
    expect(Object.keys(dict).length).toBe(Object.keys(DE).length);
    for (const k of Object.keys(DE)) {
      expect(dict[k], `${code} key: ${k}`).toBeString();
      expect(dict[k].trim().length, `${code} empty: ${k}`).toBeGreaterThan(0);
    }
    expect(patterns.length).toBeGreaterThan(5);
  });

  test(`${code}: the script is valid JavaScript and ships no raw </script>`, () => {
    expect(() => new Function(script())).not.toThrow();
    expect(script()).not.toContain('</script');
  });

  test(`${code}: /${code}/ is served in its language with its own canonical link`, async () => {
    const html = chatPage({ login: 'ada', lang: code });
    expect(html).toContain(`<html lang="${code}"`);
    expect(html).toContain(`<link rel="canonical" href="https://chat.flisk.si/${code}/">`);
    const res = await worker.fetch(new Request(`https://chat.flisk.si/${code}/`), {}, { waitUntil() {} });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(`<html lang="${code}"`);
  });
}

test('Arabic is right to left on its page and in no other language', () => {
  expect(chatPage({ login: 'ada', lang: 'ar' })).toContain('<html lang="ar" dir="rtl">');
  expect(chatPage({ login: 'ada', lang: 'fr' })).not.toContain('dir="rtl"');
});

test('the sitemap lists all new languages with the full hreflang set', async () => {
  const xml = await (await worker.fetch(new Request('https://chat.flisk.si/sitemap.xml'), {}, { waitUntil() {} })).text();
  for (const c of ['uk', 'nl', 'ar', 'fr', 'es', 'da']) {
    expect(xml).toContain(`<loc>https://chat.flisk.si/${c}/</loc>`);
    expect(xml).toContain(`hreflang="${c}" href="https://chat.flisk.si/${c}/"`);
  }
});

test('robots.txt allows the new language pages', async () => {
  const txt = await (await worker.fetch(new Request('https://chat.flisk.si/robots.txt'), {}, { waitUntil() {} })).text();
  for (const c of ['uk', 'nl', 'ar', 'fr', 'es', 'da']) expect(txt).toContain(`Allow: /${c}/$`);
});
