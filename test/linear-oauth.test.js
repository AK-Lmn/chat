// One-click Linear: /connect/linear/start and /callback, the sealed Bearer token, and the settings flag.
import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { linearAuthorizeUrl, linearOauthDone, linearOauthOn, loadLinearKey } from '../src/connectors.js';
import { makeSession, newAnonLogin } from '../src/session.js';

const ORIGIN = 'https://chat.test';
const memCache = () => { const m = new Map(); return { match: async (k) => m.get(String(k.url || k))?.clone(), put: async (k, r) => { m.set(String(k.url || k), r); } }; };
const base = () => ({ PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', LIMIT_CACHE: memCache() });
const on = () => ({ ...base(), LINEAR_CLIENT_ID: 'cid', LINEAR_CLIENT_SECRET: 'csec', KEY_SECRET: 'k'.repeat(32) });
const named = async (e) => (await makeSession(e, 'octocat')).split(';')[0];
const get = (e, path, cookie, fetchImpl) => handle(new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }), e, { fetchImpl });

test('the button only exists when both Linear secrets are set', () => {
  expect(linearOauthOn(base())).toBe(false);
  expect(linearOauthOn(on())).toBe(true);
});

test('the authorize link carries the client, the callback, the scope and the state', () => {
  const u = new URL(linearAuthorizeUrl(on(), ORIGIN, 'abc'));
  expect(u.origin + u.pathname).toBe('https://linear.app/oauth/authorize');
  expect(u.searchParams.get('client_id')).toBe('cid');
  expect(u.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/connect/linear/callback`);
  expect(u.searchParams.get('state')).toBe('abc');
  expect(u.searchParams.get('scope')).toBe('read,write');
});

test('start sends a guest to sign in and a signed-in visitor to Linear with a state cookie', async () => {
  const e = on();
  const guest = await get(e, '/connect/linear/start', (await makeSession(e, newAnonLogin())).split(';')[0]);
  expect(guest.headers.get('location')).toBe('/auth/start');
  const res = await get(e, '/connect/linear/start', await named(e));
  expect(res.status).toBe(302);
  expect(res.headers.get('location')).toStartWith('https://linear.app/oauth/authorize');
  expect(res.headers.get('set-cookie')).toContain('__Host-chat_linear=');
});

test('start says so when the secrets are missing', async () => {
  const e = base();
  expect((await get(e, '/connect/linear/start', await named(e))).status).toBe(503);
});

test('the callback refuses a wrong state and a missing sign-in', async () => {
  const e = on();
  const cookie = await named(e);
  expect((await get(e, '/connect/linear/callback?code=c&state=x', `${cookie}; __Host-chat_linear=y`)).status).toBe(400);
  expect((await get(e, '/connect/linear/callback?code=c&state=x', '__Host-chat_linear=x')).status).toBe(400);
});

test('a good callback swaps the code, checks the token and seals it as a Bearer token', async () => {
  const rows = new Map();
  const e = {
    ...on(),
    DB: { prepare: (sql) => ({ run: async () => ({}), bind: (...a) => ({ run: async () => { if (/INSERT|REPLACE/i.test(sql)) rows.set(a[0], a); return {}; }, first: async () => null }) }) },
  };
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push([String(url), init]);
    if (String(url).includes('/oauth/token')) return new Response(JSON.stringify({ access_token: 'tok123' }), { status: 200 });
    return new Response(JSON.stringify({ data: { viewer: { name: 'Ada' } } }), { status: 200 });
  };
  const r = await linearOauthDone(e, 'octocat', 'code1', ORIGIN, fetchImpl);
  expect(r).toEqual({ ok: true });
  expect(String(seen[0][1].body)).toContain('grant_type=authorization_code');
  expect(seen[1][1].headers.authorization).toBe('Bearer tok123');
  expect(rows.has('octocat')).toBe(true);
});

test('a refused code stores nothing', async () => {
  const fetchImpl = async () => new Response('{}', { status: 400 });
  expect(await linearOauthDone({ ...on(), DB: {} }, 'octocat', 'bad', ORIGIN, fetchImpl)).toEqual({ error: 'Linear did not accept the sign-in' });
  expect(await loadLinearKey({ ...on(), DB: undefined }, 'octocat')).toBeNull();
});

test('settings data tells the page when one-click is available', async () => {
  const e = on();
  const res = await handle(new Request(`${ORIGIN}/settings/data`, { headers: { cookie: await named(e), 'sec-fetch-site': 'same-origin' } }), e, {});
  expect((await res.json()).linearOauth).toBe(true);
});
