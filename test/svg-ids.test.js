import { describe, expect, it } from 'bun:test';
import { appPage } from '../src/page.js';
import { icon } from '../src/icons.js';

function svgAt() {
  const html = String(appPage({ login: 'x' }));
  const start = html.indexOf('let svgN=');
  const src = html.slice(start, html.indexOf('const tile=', start));
  return new Function(`${src}; return svgAt;`)();
}

const ids = (s) => [...s.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
const refs = (s) => [...s.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);

describe('icons drawn by the page script', () => {
  it('give each copy of the wolf icon its own gradient id', () => {
    const at = svgAt();
    const wolf = icon('wolf', 10);
    const a = at(wolf, 24);
    const b = at(wolf, 28);
    expect(ids(a)).toHaveLength(1);
    expect(ids(a)[0]).not.toBe(ids(b)[0]);
    expect(refs(a).every((r) => r === ids(a)[0])).toBe(true);
    expect(refs(b).every((r) => r === ids(b)[0])).toBe(true);
  });
});
