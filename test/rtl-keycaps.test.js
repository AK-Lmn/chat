// Shortcut keycaps stay left-to-right on RTL pages (#731): ⌘ ⇧ O, not O ⇧ ⌘.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { APP_CSS, APP_CSS_PATH } from '../src/app.generated.js';
import { chatPage, RTL_LANGS } from '../src/app-page.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const css = read('web/src/app.css');
const tip = read('web/src/Tip.jsx');

const LTR_KBD = /\.astryx-kbd\s*\{[^}]*direction:\s*ltr[^}]*unicode-bidi:\s*isolate/;

test('Astryx keycap clusters are isolated as LTR in source CSS and in the served bundle', () => {
  expect(css).toMatch(LTR_KBD);
  expect(APP_CSS).toMatch(/\.astryx-kbd\{[^}]*direction:ltr[^}]*unicode-bidi:isolate/);
});

test('tooltip keycaps (TipKeys) also force LTR order', () => {
  expect(tip).toContain('dir="ltr"');
  expect(tip).toMatch(/unicodeBidi:\s*['"]isolate['"]/);
});

test('snapshot: / and /ar/ share the same keycap CSS; only RTL locales set dir=rtl', () => {
  const en = chatPage({ login: 'ada', lang: 'en' });
  const ar = chatPage({ login: 'ada', lang: 'ar' });
  expect(en).toContain(`href="${APP_CSS_PATH}"`);
  expect(ar).toContain(`href="${APP_CSS_PATH}"`);
  expect(en).not.toContain('dir="rtl"');
  expect(ar).toContain('<html lang="ar" dir="rtl">');
  // The page does not inline CSS; both locales load the same hashed sheet that isolates .astryx-kbd.
  expect(APP_CSS).toContain('.astryx-kbd{direction:ltr;unicode-bidi:isolate}');
});

test('RTL_LANGS covers ar today and he/fa/ur for any later locale page', () => {
  for (const code of ['ar', 'he', 'fa', 'ur']) expect(RTL_LANGS.has(code)).toBe(true);
  for (const code of ['en', 'fr', 'de', 'uk', 'nl', 'es', 'ja', 'zh', 'hi']) {
    expect(RTL_LANGS.has(code)).toBe(false);
    expect(chatPage({ login: 'ada', lang: code })).not.toContain('dir="rtl"');
  }
  // A future he/fa/ur page would get dir=rtl from the same set (even before a dictionary exists).
  for (const code of ['he', 'fa', 'ur']) {
    expect(chatPage({ login: 'ada', lang: code })).toContain(`dir="rtl"`);
  }
});
