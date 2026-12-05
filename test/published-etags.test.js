import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';

const id = '0123456789abcdef';
const url = 'https://chat.flisk.si';
const request = (path, init, env) => handle(new Request(url + path, init), env);

for (const path of [`/s/${id}`, '/apple-touch-icon.png']) {
  test(`${path} revalidates for GET and HEAD`, async () => {
    const row = { id, login: 'owner', created: new Date().toISOString(), html: '<p>About us</p>' };
    const env = { DB: { prepare: () => ({ bind: () => ({ first: async () => row }) }) } };
    const first = await request(path, {}, env);
    const etag = first.headers.get('etag');
    expect(etag).toMatch(/^"[a-f0-9]{64}"$/);
    expect(first.headers.get('vary')).toBe('Accept-Encoding');
    expect((await request(path, { method: 'HEAD' }, env)).headers.get('etag')).toBe(etag);
    for (const method of ['GET', 'HEAD']) {
      const cached = await request(path, { method, headers: { 'If-None-Match': `"old", W/${etag}` } }, env);
      expect(cached.status).toBe(304);
      expect(cached.headers.get('etag')).toBe(etag);
      expect(cached.headers.get('cache-control')).toBe(first.headers.get('cache-control'));
      expect(await cached.text()).toBe('');
    }
    expect((await request(path, { headers: { 'If-None-Match': '*' } }, env)).status).toBe(304);
    if (path.startsWith('/s/')) {
      row.html = '<p>Updated about us</p>';
      const updated = await request(path, { headers: { 'If-None-Match': etag } }, env);
      expect(updated.status).toBe(200);
      expect(updated.headers.get('etag')).not.toBe(etag);
      expect(await updated.text()).toContain(row.html);
      row.created = new Date(0).toISOString();
      expect((await request(path, { headers: { 'If-None-Match': '*' } }, env)).status).toBe(404);
    }
  });
}
