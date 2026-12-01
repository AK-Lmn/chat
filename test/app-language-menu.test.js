// The chat header and the mobile More menu list the languages the chat is written in. Each entry is a page the server serves,
// so the menu must list exactly the languages the server knows, with the same paths.
import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';

const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
const page = readFileSync(new URL('../src/app-page.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');

const block = app.slice(app.indexOf('const LANG_PAGES = ['), app.indexOf('];', app.indexOf('const LANG_PAGES = [')) + 2);
const menu = [...block.matchAll(/\['([a-z]{2})', '[^']+', '(\/[a-z]{0,2}\/?)'\]/g)].map((m) => [m[1], m[2]]);

test('the menu lists English plus every language the server serves', () => {
  const served = page.match(/const LANGS = \[([^\]]+)\]/)[1].match(/'([a-z]{2})'/g).map((s) => s.replace(/'/g, ''));
  expect(menu.map(([c]) => c).sort()).toEqual(['en', ...served].sort());
});

test('each menu entry points at the page for its language', () => {
  for (const [code, path] of menu) {
    if (code === 'en') expect(path).toBe('/');
    else expect(path).toBe(`/${code}/`);
  }
});

test('the server routes every non-English menu path', () => {
  for (const [code, path] of menu) {
    if (code !== 'en') expect(index).toContain(`'/${code}'`);
    expect(path.endsWith('/') || path === '/').toBe(true);
  }
});

test('a choice is remembered in chat_lang, which the page scripts read', () => {
  expect(app).toContain("localStorage.setItem('chat_lang', code)");
});

test('the current language is disabled rather than linking to itself', () => {
  expect(app).toContain("isDisabled: code === cur");
});
