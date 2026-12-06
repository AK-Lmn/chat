import { expect, test } from 'bun:test';
import { DE } from '../src/i18n-de.js';
import { UK, UK_PATTERNS, ukScript } from '../src/i18n-uk.js';
import { NL, NL_PATTERNS, nlScript } from '../src/i18n-nl.js';
import { AR, AR_PATTERNS, arScript } from '../src/i18n-ar.js';
import { FR, FR_PATTERNS, frScript } from '../src/i18n-fr.js';
import { ES, ES_PATTERNS, esScript } from '../src/i18n-es.js';
import { DA, DA_PATTERNS, daScript } from '../src/i18n-da.js';
import { TR, TR_PATTERNS, trScript } from '../src/i18n-tr.js';
import { wantsAsian } from '../src/i18n-script.js';
import { chatPage } from '../src/app-page.js';
import worker from '../src/index.js';

const LANGS = [
  ['uk', UK, UK_PATTERNS, ukScript],
  ['nl', NL, NL_PATTERNS, nlScript],
  ['ar', AR, AR_PATTERNS, arScript],
  ['fr', FR, FR_PATTERNS, frScript],
  ['es', ES, ES_PATTERNS, esScript],
  ['da', DA, DA_PATTERNS, daScript],
  ['tr', TR, TR_PATTERNS, trScript],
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
  for (const c of ['uk', 'nl', 'ar', 'fr', 'es', 'da', 'tr']) {
    expect(xml).toContain(`<loc>https://chat.flisk.si/${c}/</loc>`);
    expect(xml).toContain(`hreflang="${c}" href="https://chat.flisk.si/${c}/"`);
  }
});

test('robots.txt allows the new language pages', async () => {
  const txt = await (await worker.fetch(new Request('https://chat.flisk.si/robots.txt'), {}, { waitUntil() {} })).text();
  for (const c of ['uk', 'nl', 'ar', 'fr', 'es', 'da', 'tr']) expect(txt).toContain(`Allow: /${c}/$`);
});

test('a visit from Egypt or Türkiye, or an Arabic or Turkish browser, gets that language at /', () => {
  expect(wantsAsian('EG', '')).toBe('ar');
  expect(wantsAsian('TR', '')).toBe('tr');
  expect(wantsAsian('', 'ar-EG,ar;q=0.9')).toBe('ar');
  expect(wantsAsian('', 'tr-TR,tr;q=0.9,en;q=0.8')).toBe('tr');
  // The browser language still comes first: an English browser in Egypt keeps English.
  expect(wantsAsian('EG', 'en-US,en;q=0.9')).toBe('');
  expect(wantsAsian('TR', 'en-GB')).toBe('');
  const eg = chatPage({ login: 'ada', geo: 'EG' });
  expect(eg).toContain('<html lang="en">');
  expect(eg).toContain('L="ar",F=false');
  expect(eg).toContain("if(on&&L==='ar')document.documentElement.dir='rtl'");
  expect(chatPage({ login: 'ada', geo: 'TR' })).toContain('L="tr",F=false');
});

test('tr: the page-drawing progress lines are translated, not left in English', () => {
  for (const k of ['Drawing a landing page', 'Drawing a portfolio page', 'Drawing a menu page', 'Drawing an event page', 'Drawing a pricing page', 'Drawing a page']) {
    expect(TR[k], k).toBeString();
    expect(TR[k]).not.toBe(k);
  }
});
