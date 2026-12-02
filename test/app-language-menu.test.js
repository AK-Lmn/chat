// The chat header shows a language pill. Its rows are the languages the chat is written in. Each one is a page the server
// serves, so the pill must list exactly the languages the server knows, with the same paths.
import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';
import { LANG_PAGES, langHref, normPath } from '../web/src/lang-pill.js';

const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/src/app.css', import.meta.url), 'utf8');
const page = readFileSync(new URL('../src/app-page.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');

const pill = app.slice(app.indexOf('function LangPill()'), app.indexOf('function HeaderEnd('));
const served = page.match(/const LANGS = \[([^\]]+)\]/)[1].match(/'([a-z]{2})'/g).map((s) => s.replace(/'/g, ''));

// Behaviour of the row links, run for real (lang-pill.js has no DOM or React imports).
test('the pill lists English plus every language the server serves, English first', () => {
  expect(LANG_PAGES.map(([c]) => c)).toEqual(['en', ...served.filter((c) => c !== 'en')]);
});

test('each row path is the language home page', () => {
  for (const [code, , path] of LANG_PAGES) expect(normPath(path)).toBe(code === 'en' ? '/' : `/${code}`);
});

test('the server routes every non-English home path', () => {
  for (const [code] of LANG_PAGES) if (code !== 'en') expect(index).toContain(`'/${code}'`);
});

test('a row on a home page goes to the same page in that language and keeps the chat hash', () => {
  expect(langHref('/', '/ja/', '#chat=abc')).toBe('/ja/#chat=abc');
  expect(langHref('/ja/', '/de/', '')).toBe('/de/');
  expect(langHref('/ja', '/', '#chat=xyz')).toBe('/#chat=xyz');
});

test('a row on /settings or /reviews falls back to that language home page', () => {
  expect(langHref('/settings', '/de/', '')).toBe('/de/');
  expect(langHref('/reviews', '/fr/', '#chat=abc')).toBe('/fr/');
  expect(langHref('/reviews/', '/', '')).toBe('/');
});

test('the pill is a details/summary with an accessible name, and rows carry hreflang and lang', () => {
  expect(pill).toContain('<details');
  expect(pill).toContain('<summary aria-label="Language">');
  expect(pill).toContain('hrefLang={code}');
  expect(pill).toContain('lang={code}');
  expect(pill).toContain('langHref(here.path, path, here.hash)');
});

test('the current language is marked with aria-current and a check, and still links', () => {
  expect(pill).toContain("aria-current={current ? 'true' : undefined}");
  expect(pill).toContain('✓');
  expect(pill).not.toContain('isDisabled');
});

test('a choice is remembered in chat_lang, which the page scripts read', () => {
  expect(pill).toContain("localStorage.setItem('chat_lang', code)");
});

test('Escape and a click or focus outside close the pill', () => {
  expect(pill).toContain("e.key !== 'Escape'");
  expect(pill).toContain("addEventListener('pointerdown', outside)");
  expect(pill).toContain("addEventListener('focusin', outside)");
});

test('the pill never redirects by browser language', () => {
  expect(pill).not.toMatch(/navigator\.|Accept-Language|accept-language|location\.(href|replace|assign)\s*=/);
});

test('the pill sits in the header at every width: desktop and the phone bar beside More', () => {
  const head = app.slice(app.indexOf('function HeaderEnd('), app.indexOf('export default function App('));
  expect(head.match(/<LangPill \/>/g).length).toBe(2);
  expect(head).not.toContain('langItems');
  expect(app).not.toContain("'Language: '");
});

test('the phone bar moves Sign in into More from 420 px down, so the pill fits beside More', () => {
  expect(app).toContain('const tiny = useNarrow(420);');
});

test('the pill never wraps and keeps its size in the header, and is compact up to 420 px', () => {
  expect(css).toMatch(/\.chat-lang>summary\{[^}]*white-space:nowrap/);
  expect(css).toMatch(/\.chat-lang\{[^}]*flex:none/);
  expect(css).toMatch(/@media \(max-width:420px\)\{\.chat-lang>summary\{padding:0 \.55rem/);
});

test('the menu opens from the pill left edge when the pill sits at the left of a wrapped header, so it is never off screen', () => {
  expect(pill).toContain("dataset.edge = r.right < 220 ? 'start' : 'end'");
  expect(css).toMatch(/\.chat-lang\[data-edge=start\] \.chat-lang-menu\{left:0;right:auto\}/);
});
