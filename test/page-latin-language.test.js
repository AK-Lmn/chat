import { expect, test } from 'bun:test';
import { detectLang, resolveLang, withPageLang } from '../src/lang.js';
import { cleanSite, renderSite } from '../src/sites.js';

test.each([
  ['de', 'Eine Speisekarte für ein kleines Wiener Café mit Frühstück, Kuchen und Getränken'],
  ['fr', 'Une carte pour un petit café avec des gâteaux et les boissons'],
  ['es', 'Una carta para un pequeño café con los postres y las bebidas'],
  ['nl', 'Een menukaart voor een klein café met het ontbijt en de dranken'],
])('detects %s in page requests and sets the published language', (lang, text) => {
  expect(detectLang(text)).toBe(lang);
  expect(resolveLang({ text })).toBe(lang);
  expect(withPageLang(`<html lang="en"><p>${text}</p></html>`)).toContain(`<html lang="${lang}">`);
  expect(renderSite(cleanSite({ layout: 'menu', title: 'Café', tagline: text }))).toContain(`<html lang="${lang}">`);
});

test('isolated foreign words and product names do not override English', () => {
  const text = 'Show the menu for Café de la Paix with a die-cut logo.';
  expect(detectLang(text)).toBe('');
  expect(resolveLang({ text })).toBe('en');
});
