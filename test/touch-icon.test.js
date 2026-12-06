import { expect, test } from 'bun:test';
import worker from '../src/index.js';
import { chatPage } from '../src/app-page.js';
import { FAVICON_SVG, notFoundPage } from '../src/page.js';

const origin = 'https://chat.flisk.si';
const get = (path) => worker.fetch(new Request(`${origin}${path}`), {}, { waitUntil() {} });

const dims = (bytes) => {
  expect(bytes.slice(0, 8)).toEqual(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  return [new DataView(bytes.buffer, bytes.byteOffset).getUint32(16), new DataView(bytes.buffer, bytes.byteOffset).getUint32(20)];
};

test('the home page declares an apple-touch-icon', async () => {
  // Built from chatPage directly: GET / would fill the shared fleet-names cache and break test/fleet-names.test.js.
  const html = chatPage();
  expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
});

test('the touch icon is a cached 180x180 PNG', async () => {
  const res = await get('/apple-touch-icon.png');
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toMatch(/^image\/png/);
  expect(res.headers.get('cache-control')).toContain('max-age=86400');
  expect(dims(new Uint8Array(await res.arrayBuffer()))).toEqual([180, 180]);
});

test('/favicon.ico serves the chat bubble, not an empty 204 (#627)', async () => {
  const res = await get('/favicon.ico');
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('image/svg+xml');
  expect(res.headers.get('cache-control')).toContain('max-age=86400');
  const body = await res.text();
  expect(body).toBe(FAVICON_SVG);
  expect(body).toStartWith('<svg ');
  expect(body).toContain('xmlns="http://www.w3.org/2000/svg"');
  expect(body.length).toBeGreaterThan(0);
  expect(body.length).toBeLessThan(2048);
  // curl -sI (the issue's acceptance check) sends HEAD: same status and type, no body.
  const head = await worker.fetch(new Request(`${origin}/favicon.ico`, { method: 'HEAD' }), {}, { waitUntil() {} });
  expect(head.status).toBe(200);
  expect(head.headers.get('content-type')).toBe('image/svg+xml');
});

test('the 404 page icon and the home page icon are the same picture (#627)', () => {
  // The 404 page stays light (no inline data: image, see not-found.test.js), so it links /favicon.ico, which now serves the bubble.
  expect(notFoundPage()).toContain('<link rel="icon" href="/favicon.ico">');
  expect(chatPage()).toContain(`<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}">`);
});
