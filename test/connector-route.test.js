// POST /api/connector and /api/connector-key as a visitor with a guest session: who may call, the checks, and the daily cap.
import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { ANON_CONNECTOR_PER_DAY, limitOf } from '../src/limits.js';
import { makeSession, newAnonLogin } from '../src/session.js';

const ORIGIN = 'https://chat.test';
const memCache = () => { const m = new Map(); return { match: async (k) => m.get(String(k.url || k))?.clone(), put: async (k, r) => { m.set(String(k.url || k), r); } }; };
const env = () => ({ PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', LIMIT_CACHE: memCache() });
const mcp = async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [], structuredContent: { results: [{ title: 'Bled', url: 'https://example.com/bled', snippet: 's', source: 'x' }] } } }));
const call = (e, cookie, path, body, { origin = ORIGIN, ip = '9.9.9.9' } = {}) => handle(new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { ...(cookie ? { cookie } : {}), origin, 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify(body) }), e, { fetchImpl: mcp });
const guest = async (e) => (await makeSession(e, newAnonLogin())).split(';')[0];

test('a guest can search the web through the connector', async () => {
  const e = env();
  const res = await call(e, await guest(e), '/api/connector', { id: 'search', cmd: 'web-search', query: 'Bled' });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, text: expect.stringContaining('[Bled](https://example.com/bled)') });
});

test('it needs a session, the chat page as origin and a connector id', async () => {
  const e = env();
  const cookie = await guest(e);
  expect((await call(e, '', '/api/connector', { id: 'search' })).status).toBe(401);
  expect((await call(e, cookie, '/api/connector', { id: 'search' }, { origin: 'https://evil.test' })).status).toBe(403);
  expect((await call(e, cookie, '/api/connector', {})).status).toBe(400);
  expect((await call(e, cookie, '/api/connector', { id: 7 })).status).toBe(400);
});

test('a guest cannot save a Linear key', async () => {
  const e = env();
  const res = await call(e, await guest(e), '/api/connector-key', { id: 'linear', key: 'lin_api_whatever1234' });
  expect(res.status).toBe(403);
});

test('a guest gets a daily cap per network address, then a 429, and another address is not affected', async () => {
  const e = env();
  const cookie = await guest(e);
  expect(limitOf('connector', true)).toBe(ANON_CONNECTOR_PER_DAY);
  for (let i = 0; i < ANON_CONNECTOR_PER_DAY; i++) expect((await call(e, cookie, '/api/connector', { id: 'maps', cmd: 'x' })).status).toBe(200);
  const over = await call(e, cookie, '/api/connector', { id: 'maps', cmd: 'x' });
  expect(over.status).toBe(429);
  expect((await over.json()).error).toBe('connector limit for today');
  expect((await call(e, cookie, '/api/connector', { id: 'maps', cmd: 'x' }, { ip: '8.8.8.8' })).status).toBe(200);
});

test('a guest cannot disconnect GitHub, and a signed-in visitor can', async () => {
  const e = env();
  expect((await call(e, await guest(e), '/api/connector-key', { id: 'github', delete: true })).status).toBe(403);
  const named = (await makeSession(e, 'octocat')).split(';')[0];
  expect((await call(e, named, '/api/connector-key', { id: 'github', delete: true })).status).toBe(200);
});

test('a guest can ask the weather through the connector, counted like the other connectors', async () => {
  const e = env();
  const fetchImpl = async (u) => new Response(JSON.stringify(String(u).includes('geocoding') ? { results: [{ name: 'Bled', country: 'Slovenia', latitude: 46.37, longitude: 14.11 }] } : { current: { temperature_2m: 10, apparent_temperature: 9, weather_code: 0, wind_speed_10m: 3 }, daily: {} }));
  const cookie = await guest(e);
  const res = await handle(new Request(`${ORIGIN}/api/connector`, { method: 'POST', headers: { cookie, origin: ORIGIN, 'content-type': 'application/json', 'cf-connecting-ip': '7.7.7.7' }, body: JSON.stringify({ id: 'weather', cmd: 'forecast', place: 'Bled' }) }), e, { fetchImpl });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, text: expect.stringContaining('**Weather in Bled, Slovenia**') });
});
