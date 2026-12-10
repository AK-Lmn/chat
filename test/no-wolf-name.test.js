// Nobody outside the team knows what "Flisk Wolf" is: a person reads "the free AI". Ids and brand keys keep the word.
import {test, expect} from 'bun:test';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = (dir) => readdirSync(root + dir).flatMap((f) => {
  const p = `${dir}/${f}`;
  return statSync(root + p).isDirectory() ? files(p) : /\.(jsx?|css|html)$/.test(f) ? [p] : [];
}).filter((p) => !p.endsWith('app.generated.js')); // the built bundle is made from web/src

// A person reads "Wolf" as a capitalised word of its own. Ids, brand keys and identifiers (wolfOutUntil, WOLF_REST_MS,
// flisk-wolf-chat, 'wolf') are not that, and a comment is not read by a person.
const WORD = /(?<![A-Za-z_-])Wolf(?![A-Za-z_])/;
const code = (line) => line.replace(/\s\/\/ .*$/, '');
// The short allow-list: a line that may still say it, by file and text.
const ALLOWED = [
  ['src/trace.js', '(?:Flisk Wolf|the free AI), '], // matches what the model says about itself in a useless answer; never shown
];

test('no person-facing string says Wolf in web/src or src', () => {
  const bad = [];
  for (const p of [...files('web/src'), ...files('src')]) {
    readFileSync(root + p, 'utf8').split(/\r?\n/).forEach((line, i) => {
      if (/^\s*\/\//.test(line)) return;
      if (WORD.test(code(line)) && !ALLOWED.some(([f, t]) => f === p && line.includes(t))) bad.push(`${p}:${i + 1}`);
    });
  }
  expect(bad).toEqual([]);
});

test('the check catches a person-facing Wolf', () => {
  expect(WORD.test("label: 'Flisk Wolf'")).toBe(true);
  expect(WORD.test("id: 'flisk-wolf-chat', brand: 'wolf', wolfOutUntil, WOLF_REST_MS")).toBe(false);
});
