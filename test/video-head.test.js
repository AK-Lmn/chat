import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { handle, saveVideo } from '../src/index.js';
import { fakeD1 } from './d1.js';

const SCHEMA = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const ORIGIN = 'https://chat.test';
const makeEnv = () => ({ DB: fakeD1(SCHEMA), PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's'.repeat(32) });
const b64 = (u) => {
  let s = '';
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s);
};

async function seedVideo(env, size = 2000) {
  const bytes = new Uint8Array(size).map((_, i) => (i * 31) % 256);
  const { url } = await saveVideo(env, 'ann', [b64(bytes.slice(0, 1000)), b64(bytes.slice(1000))], 'Clip', ORIGIN);
  return { url, bytes };
}

describe('HEAD /v/<id>.mp4', () => {
  test('HEAD /v/<id>.mp4 returns the GET headers with no body', async () => {
    const env = makeEnv();
    const { url, bytes } = await seedVideo(env, 2000);

    const get = await handle(new Request(url, { method: 'GET' }), env);
    const head = await handle(new Request(url, { method: 'HEAD' }), env);

    expect(get.status).toBe(200);
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(bytes);

    expect(head.status).toBe(200);
    expect(head.headers.get('content-type')).toBe(get.headers.get('content-type'));
    expect(head.headers.get('accept-ranges')).toBe(get.headers.get('accept-ranges'));
    expect(head.headers.get('content-length')).toBe(String(bytes.length));
    expect(head.headers.get('cache-control')).toBe(get.headers.get('cache-control'));
    expect(head.headers.get('x-content-type-options')).toBe(get.headers.get('x-content-type-options'));
    expect(head.headers.get('x-robots-tag')).toBe(get.headers.get('x-robots-tag'));
    expect((await head.arrayBuffer()).byteLength).toBe(0);
  });

  test('HEAD /v/<id>.mp4 with Range returns 206, content-range, and no body', async () => {
    const env = makeEnv();
    const { url, bytes } = await seedVideo(env, 2000);

    const head = await handle(new Request(url, { method: 'HEAD', headers: { range: 'bytes=0-999' } }), env);
    expect(head.status).toBe(206);
    expect(head.headers.get('content-range')).toBe('bytes 0-999/2000');
    expect(head.headers.get('content-length')).toBe('1000');
    expect((await head.arrayBuffer()).byteLength).toBe(0);

    const get = await handle(new Request(url, { method: 'GET', headers: { range: 'bytes=0-999' } }), env);
    expect(get.status).toBe(206);
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(bytes.slice(0, 1000));

    const bad = await handle(new Request(url, { method: 'HEAD', headers: { range: 'bytes=5000-6000' } }), env);
    expect(bad.status).toBe(416);
    expect(bad.headers.get('content-range')).toBe('bytes */2000');
    expect((await bad.arrayBuffer()).byteLength).toBe(0);
  });

  test('HEAD /v/<unknown>.mp4 returns 404 with no body', async () => {
    const env = makeEnv();

    const missing = await handle(new Request(`${ORIGIN}/v/0000000000000000.mp4`, { method: 'HEAD' }), env);
    expect(missing.status).toBe(404);
    expect((await missing.arrayBuffer()).byteLength).toBe(0);

    const invalid = await handle(new Request(`${ORIGIN}/v/not-a-valid-video`, { method: 'HEAD' }), env);
    expect(invalid.status).toBe(404);
    expect((await invalid.arrayBuffer()).byteLength).toBe(0);
  });
});
