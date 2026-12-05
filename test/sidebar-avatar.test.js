import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';

const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');

test('the sidebar avatar disables the tooltip that adds a keyboard tab stop', () => {
  const avatar = app.match(/<Avatar\b[^>]*name=\{userLabel\(\)\}[^>]*\/>/)?.[0];
  expect(avatar).toContain('tooltip={false}');
});
