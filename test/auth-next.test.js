// Sign-in comes back to a connect start (?next=/connect/<name>/start), never anywhere else; the connectors origin trims slashes in linear time.
import { beforeAll, expect, test } from 'bun:test';
import { handle, nextPath } from '../src/index.js';
import { connectorsOrigin } from '../src/connectors-gateway.js';
import { makeKeys, signToken } from './login-signer.js';

const ORIGIN = 'https://chat.test';
let env;
beforeAll(async () => {
  const keys = await makeKeys();
  env = { PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's3', LOGIN_PUBLIC_KEY: keys.publicKey, signingKey: keys.signingKey };
});
const get = (path, cookie = '') => handle(new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }), env, {});
const cookieOf = (res, name) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) || '';

test('only a connect start is a next path', () => {
  expect(nextPath('/connect/thor/start')).toBe('/connect/thor/start');
  expect(nextPath('/connect/google-drive/start')).toBe('/connect/google-drive/start');
  for (const bad of ['https://evil.example/', '//evil.example', '/connect/thor/start?x=1', '/settings', '/connect/../start', '', null]) expect(nextPath(bad)).toBe('/');
});

test('sign-in remembers the connect start and goes there after login', async () => {
  const start = await get('/auth/start?next=/connect/thor/start');
  expect(start.status).toBe(302);
  const next = cookieOf(start, '__Host-chat_next');
  expect(next).toContain(encodeURIComponent('/connect/thor/start'));
  const state = /__Host-chat_state=([^;]+)/.exec(cookieOf(start, '__Host-chat_state'))[1];
  const token = await signToken(env.signingKey, { login: 'ann', id: 1, aud: ORIGIN });
  const done = await get(`/auth/done?s=${state}&flisk_token=${encodeURIComponent(token)}`, `__Host-chat_state=${state}; ${next.split(';')[0]}`);
  expect(done.status).toBe(303);
  expect(done.headers.get('location')).toBe('/connect/thor/start');
  expect(cookieOf(done, '__Host-chat_next')).toContain('Max-Age=0');
});

test('a forged next cookie still lands home', async () => {
  const start = await get('/auth/start');
  const state = /__Host-chat_state=([^;]+)/.exec(cookieOf(start, '__Host-chat_state'))[1];
  const token = await signToken(env.signingKey, { login: 'ann', id: 1, aud: ORIGIN });
  const done = await get(`/auth/done?s=${state}&flisk_token=${encodeURIComponent(token)}`, `__Host-chat_state=${state}; __Host-chat_next=${encodeURIComponent('https://evil.example/')}`);
  expect(done.headers.get('location')).toBe('/');
});

test('Thor connect with the gateway on sends a signed-out visitor to sign in and back', async () => {
  const r = await handle(new Request(`${ORIGIN}/connect/thor/start`), { ...env, CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: 'x' }, {});
  expect(new URL(r.headers.get('location'), ORIGIN).pathname + new URL(r.headers.get('location'), ORIGIN).search).toBe('/auth/start?next=/connect/thor/start');
});

test('connectors origin drops trailing slashes, fast on a long run', () => {
  expect(connectorsOrigin({ CONNECTORS_ORIGIN: 'https://c.test///' })).toBe('https://c.test');
  expect(connectorsOrigin({})).toBe('https://connectors.flisk.si');
  const t = performance.now();
  connectorsOrigin({ CONNECTORS_ORIGIN: 'https://c.test' + '/'.repeat(100000) + 'x' });
  expect(performance.now() - t).toBeLessThan(50);
});
