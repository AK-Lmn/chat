// Chat's client for connectors.flisk.si: the fa1 app token, the gateway calls, the flag, sign-out and GET /api/connections.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, spyOn, test } from 'bun:test';
import { handle } from '../src/index.js';
import { call, connections, gatewayOn, mintAppToken, revokeAll } from '../src/connectors-gateway.js';
import { makeSession } from '../src/session.js';
import { fakeD1 } from './d1.js';

const ORIGIN = 'https://chat.test';
const SCHEMA = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const APP_SECRET = 'app-secret-for-tests';
const NOW = 1_800_000_000_000;
const on = (extra = {}) => ({ CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET, CONNECTORS_ORIGIN: 'https://connectors.test', ...extra });
const b64d = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const recorder = (reply = { result: { ok: true } }, status = 200) => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push({ url: String(url), init }); return new Response(JSON.stringify(reply), { status, headers: { 'content-type': 'application/json' } }); };
  return { seen, fetchImpl };
};
// The revoke call is fire-and-forget, so give it a moment to be made.
const flush = () => new Promise((r) => setTimeout(r, 100));

test('the token is fa1 with a payload and an HMAC that an independent check accepts', async () => {
  const token = await mintAppToken({ CONNECTORS_APP_SECRET: APP_SECRET }, 'ann', ['read', 'write'], NOW);
  const [prefix, payload, sig] = token.split('.');
  expect(prefix).toBe('fa1');
  expect(payload).not.toMatch(/[+/=]/);
  const expected = createHmac('sha256', APP_SECRET).update(`fa1.${payload}`).digest('base64url');
  expect(sig).toBe(expected);
  expect(JSON.parse(b64d(payload))).toEqual({ app: 'chat', login: 'ann', exp: NOW / 1000 + 120, scopes: ['read', 'write'] });
});

test('the token expires at most 120 seconds ahead and keeps only known scopes', async () => {
  const payload = JSON.parse(b64d((await mintAppToken({ CONNECTORS_APP_SECRET: APP_SECRET }, 'ann', ['read', 'bogus'], NOW)).split('.')[1]));
  expect(payload.exp - NOW / 1000).toBeLessThanOrEqual(300);
  expect(payload.scopes).toEqual(['read']);
});

test('no token for a missing secret, an anonymous or malformed login, or no scopes', async () => {
  expect(await mintAppToken({}, 'ann', ['read'], NOW)).toBeNull();
  expect(await mintAppToken({ CONNECTORS_APP_SECRET: APP_SECRET }, 'anon-0123456789abcdef', ['read'], NOW)).toBeNull();
  expect(await mintAppToken({ CONNECTORS_APP_SECRET: APP_SECRET }, 'bad_login', ['read'], NOW)).toBeNull();
  expect(await mintAppToken({ CONNECTORS_APP_SECRET: APP_SECRET }, 'ann', [], NOW)).toBeNull();
});

test('the gateway is off unless the flag and the secret are both set', async () => {
  expect(gatewayOn({ CONNECTORS_APP_SECRET: APP_SECRET })).toBe(false);
  expect(gatewayOn({ CONNECTORS_GATEWAY: '1' })).toBe(false);
  expect(gatewayOn({ CONNECTORS_GATEWAY: '0', CONNECTORS_APP_SECRET: APP_SECRET })).toBe(false);
  expect(gatewayOn(on())).toBe(true);
  const { seen, fetchImpl } = recorder();
  expect((await connections({ CONNECTORS_APP_SECRET: APP_SECRET }, 'ann', fetchImpl)).status).toBe(404);
  expect((await call({}, 'ann', 'fake', 'read', {}, fetchImpl)).status).toBe(404);
  expect((await revokeAll({ CONNECTORS_GATEWAY: '1' }, 'ann', fetchImpl)).status).toBe(404);
  expect(seen).toHaveLength(0);
});

test('calls go server to server with the app token, to the configured origin', async () => {
  const { seen, fetchImpl } = recorder({ result: { items: 2 } });
  const r = await call(on(), 'ann', 'fake', 'list', { q: 'x' }, fetchImpl, NOW);
  expect(r).toEqual({ status: 200, body: { result: { items: 2 } } });
  expect(seen[0].url).toBe('https://connectors.test/api/call');
  expect(seen[0].init.method).toBe('POST');
  expect(seen[0].init.redirect).toBe('manual');
  expect(seen[0].init.headers.authorization).toMatch(/^App fa1\./);
  expect(JSON.parse(seen[0].init.body)).toEqual({ connector: 'fake', action: 'list', args: { q: 'x' } });
});

test('the default origin is connectors.flisk.si and a failed network call is a 502', async () => {
  const { seen, fetchImpl } = recorder();
  await connections({ CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET }, 'ann', fetchImpl, NOW);
  expect(seen[0].url).toBe('https://connectors.flisk.si/api/connections');
  const down = await connections(on(), 'ann', async () => { throw new Error('offline'); }, NOW);
  expect(down.status).toBe(502);
});

test('every gateway call carries a timeout signal', async () => {
  const { seen, fetchImpl } = recorder();
  await connections(on(), 'ann', fetchImpl, NOW);
  expect(seen[0].init.signal).toBeInstanceOf(AbortSignal);
});

test('a connectors answer that never comes is cut off and reads as a 502', async () => {
  // Accepts the connection and never answers; only the abort signal can end the call.
  const stalled = (_url, init) => new Promise((_, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal.reason));
  });
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const shortTimeout = spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(5));
  try {
    const r = await connections(on(), 'ann', stalled, NOW);
    expect(shortTimeout).toHaveBeenCalledWith(12000);
    expect(r).toEqual({ status: 502, body: { error: 'connectors are unavailable' } });
  } finally {
    shortTimeout.mockRestore();
  }
});

test('revoke-all uses a manage-scope token', async () => {
  const { seen, fetchImpl } = recorder({ revoked: 2 });
  expect(await revokeAll(on(), 'ann', fetchImpl, NOW)).toEqual({ status: 200, body: { revoked: 2 } });
  expect(seen[0].url).toBe('https://connectors.test/api/revoke-all');
  const payload = JSON.parse(b64d(seen[0].init.headers.authorization.split('.')[1]));
  expect(payload.scopes).toEqual(['manage']);
});

test('sign-out calls revoke-all when the gateway is on', async () => {
  const env = on({ DB: fakeD1(SCHEMA), PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', KEY_SECRET: 'k' });
  const { seen, fetchImpl } = recorder({ revoked: 1 });
  const cookie = (await makeSession(env, 'ann')).split(';')[0];
  const r = await handle(new Request(`${ORIGIN}/auth/signout`, { headers: { cookie, 'sec-fetch-site': 'same-origin' } }), env, { fetchImpl });
  expect(r.status).toBe(303);
  await flush();
  expect(seen.map((s) => s.url)).toEqual(['https://connectors.test/api/revoke-all']);
});

test('sign-out does not call the gateway when it is off', async () => {
  const env = { DB: fakeD1(SCHEMA), PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', KEY_SECRET: 'k' };
  const { seen, fetchImpl } = recorder();
  const cookie = (await makeSession(env, 'ann')).split(';')[0];
  await handle(new Request(`${ORIGIN}/auth/signout`, { headers: { cookie, 'sec-fetch-site': 'same-origin' } }), env, { fetchImpl });
  await flush();
  expect(seen).toHaveLength(0);
});

test('a failing revoke-all does not break sign-out', async () => {
  const env = on({ DB: fakeD1(SCHEMA), PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', KEY_SECRET: 'k' });
  const cookie = (await makeSession(env, 'ann')).split(';')[0];
  const r = await handle(new Request(`${ORIGIN}/auth/signout`, { headers: { cookie, 'sec-fetch-site': 'same-origin' } }), env, { fetchImpl: async () => { throw new Error('down'); } });
  expect(r.status).toBe(303);
});

test('GET /api/connections proxies the list for a signed-in user when the gateway is on', async () => {
  const env = on({ SESSION_SECRET: 's' });
  const cookie = (await makeSession(env, 'ann')).split(';')[0];
  const { seen, fetchImpl } = recorder({ connections: [{ name: 'fake', kind: 'oauth', title: 'Fake', status: 'connected', actions: 1 }] });
  const r = await handle(new Request(`${ORIGIN}/api/connections`, { headers: { cookie } }), env, { fetchImpl });
  expect(r.status).toBe(200);
  expect(r.headers.get('cache-control')).toBe('no-store');
  expect(await r.json()).toEqual({ connections: [{ name: 'fake', kind: 'oauth', title: 'Fake', status: 'connected', actions: 1 }] });
  expect(seen[0].url).toBe('https://connectors.test/api/connections');
  expect(seen[0].url).not.toContain('ann');
});

test('GET /api/connections is 404 when off, 401 without a named session', async () => {
  const env = { SESSION_SECRET: 's' };
  const cookie = (await makeSession(env, 'ann')).split(';')[0];
  const off = await handle(new Request(`${ORIGIN}/api/connections`, { headers: { cookie } }), env, { fetchImpl: recorder().fetchImpl });
  expect(off.status).toBe(404);
  const none = await handle(new Request(`${ORIGIN}/api/connections`), on({ SESSION_SECRET: 's' }), { fetchImpl: recorder().fetchImpl });
  expect(none.status).toBe(401);
});

test('with the CONNECTORS service binding the call goes through the binding, not the public fetch', async () => {
  const seen = [];
  const binding = { fetch: async (url, init) => { seen.push({ url: String(url), auth: init.headers.authorization }); return new Response(JSON.stringify({ connections: [] }), { status: 200 }); } };
  const publicFetch = async () => { throw new Error('the public fetch must not be used when the binding exists'); };
  const r = await connections({ ...on(), CONNECTORS: binding }, 'ann', publicFetch);
  expect(r.status).toBe(200);
  expect(seen).toHaveLength(1);
  expect(seen[0].url).toBe('https://connectors.test/api/connections');
  expect(seen[0].auth).toMatch(/^App fa1\./);
});
