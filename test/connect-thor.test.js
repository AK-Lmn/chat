// Connecting Thor from chat: start goes to login with a state cookie; login's form post stores an opaque grant, sealed here.
import { beforeAll, describe, expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { loadConnectorGrant, saveConnectorGrant, CONNECTORS } from '../src/connector-grants.js';
import { makeKeys, signToken } from './login-signer.js';
import { makeSession } from '../src/session.js';

const ORIGIN = 'https://chat.test';
let keys, other, env, rows;
// A tiny D1 stand-in: enough for the one table these routes touch.
function fakeDb() {
  return {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            run: async () => { if (sql.startsWith('INSERT')) rows.set(`${args[0]}|${args[1]}`, { grant_enc: args[2] }); if (sql.startsWith('DELETE')) rows.delete(`${args[0]}|${args[1]}`); return {}; },
            first: async () => rows.get(`${args[0]}|${args[1]}`) || null,
          };
        },
      };
    },
  };
}
beforeAll(async () => {
  keys = await makeKeys();
  other = await makeKeys();
  rows = new Map();
  env = { PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's3', LOGIN_PUBLIC_KEY: keys.publicKey, KEY_SECRET: 'k3', DB: fakeDb() };
});

const start = () => handle(new Request(`${ORIGIN}/connect/thor/start`), env, {});
const stateOf = (res) => new URL(new URL(res.headers.get('location')).searchParams.get('return')).searchParams.get('s');
const doneReq = (s, { token, grant, cookie }) => {
  const form = new FormData();
  if (token !== undefined) form.set('flisk_token', token);
  if (grant !== undefined) form.set('flisk_thor_grant', grant);
  return new Request(`${ORIGIN}/connect/thor/done?s=${s}`, { method: 'POST', body: form, headers: cookie ? { cookie } : {} });
};

describe('start', () => {
  test('sends the visitor to login for Thor, with the state set in this browser', async () => {
    const res = await start();
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get('location'));
    expect(to.origin + to.pathname).toBe('https://login.flisk.si/start');
    expect(to.searchParams.get('connect')).toBe('thor');
    const s = stateOf(res);
    expect(new URL(to.searchParams.get('return')).pathname).toBe('/connect/thor/done');
    const cookie = res.headers.get('set-cookie');
    expect(cookie).toContain(`__Host-chat_thor_state=${s}`);
    expect(cookie).toContain('SameSite=None');
  });
});

describe('done', () => {
  test('stores the opaque grant sealed, signs the visitor in, and clears the state', async () => {
    const s = stateOf(await start());
    const token = await signToken(keys.signingKey, { login: 'ann', id: 1, aud: ORIGIN });
    const grant = 't1.iv123.ct456';
    const r = await handle(doneReq(s, { token, grant, cookie: `__Host-chat_thor_state=${s}` }), env, {});
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe('/?connected=thor');
    const cookies = r.headers.getSetCookie().join(';');
    expect(cookies).toContain('chat_sess=');
    expect(cookies).toContain('__Host-chat_thor_state=; ');
    const stored = [...rows.values()][0];
    expect(stored.grant_enc).not.toContain('t1.iv123');
    expect(await loadConnectorGrant(env, 'ann', 'thor')).toBe(grant);
  });

  test.each([
    ['no state cookie', (s) => ({ token: 'x', grant: 't1.a', cookie: '' })],
    ['a different state cookie', () => ({ token: 'x', grant: 't1.a', cookie: '__Host-chat_thor_state=other' })],
  ])('refuses %s', async (_, make) => {
    const s = stateOf(await start());
    expect((await handle(doneReq(s, make(s)), env, {})).status).toBe(400);
  });

  test.each([
    ['another site', () => signToken(keys.signingKey, { login: 'ann', id: 1, aud: 'https://learn.flisk.si' })],
    ['another key', () => signToken(other.signingKey, { login: 'ann', id: 1, aud: ORIGIN })],
    ['an anonymous login', () => signToken(keys.signingKey, { login: 'anon-0123456789abcdef', id: 1, aud: ORIGIN })],
  ])('refuses a login token from %s', async (_, make) => {
    const s = stateOf(await start());
    const r = await handle(doneReq(s, { token: await make(), grant: 't1.a', cookie: `__Host-chat_thor_state=${s}` }), env, {});
    expect(r.status).toBe(400);
  });

  test('refuses a grant that is not a Thor grant', async () => {
    const s = stateOf(await start());
    const token = await signToken(keys.signingKey, { login: 'ann', id: 1, aud: ORIGIN });
    const r = await handle(doneReq(s, { token, grant: 'g1.not-thor', cookie: `__Host-chat_thor_state=${s}` }), env, {});
    expect(r.status).toBe(400);
  });
});

describe('connector grants', () => {
  test('only known connectors are stored', async () => {
    expect(CONNECTORS.has('thor')).toBe(true);
    expect(await saveConnectorGrant(env, 'ann', 'unknown', 't1.a')).toBe(false);
  });
  test('a missing key or database stores nothing', async () => {
    expect(await saveConnectorGrant({ ...env, KEY_SECRET: '' }, 'ann', 'thor', 't1.a')).toBe(false);
    expect(await loadConnectorGrant({ ...env, DB: null }, 'ann', 'thor')).toBeNull();
  });
});

describe('sign-out', () => {
  test('signing out removes the saved Thor grant', async () => {
    await saveConnectorGrant(env, 'ann', 'thor', 't1.keep-me-out');
    expect(await loadConnectorGrant(env, 'ann', 'thor')).toBe('t1.keep-me-out');
    const session = await makeSession(env, 'ann');
    const r = await handle(new Request(`${ORIGIN}/auth/signout`, { headers: { cookie: session.split(';')[0], 'sec-fetch-site': 'same-origin' } }), env, {});
    expect(r.status).toBe(303);
    expect(await loadConnectorGrant(env, 'ann', 'thor')).toBeNull();
  });
});

describe('/connect/thor/stores', () => {
  const { thorStores } = require('../src/connect-thor.js');
  test('reads through login with the saved grant and stores a renewed one', async () => {
    rows.clear();
    await saveConnectorGrant(env, 'octo', 'thor', 't1.old.grant');
    const sent = [];
    const fetchImpl = async (u, init) => {
      sent.push({ u: String(u), auth: init.headers.authorization, body: JSON.parse(init.body) });
      return Response.json({ status: 200, tools: [{ name: 'list_projects' }], results: [{ name: 'list_projects', result: { content: [] } }], grant: 't1.new.grant' });
    };
    const r = await thorStores(env, 'octo', fetchImpl);
    expect(r.status).toBe(200);
    expect(sent[0].u).toBe('https://login.flisk.si/thor/read');
    expect(sent[0].auth).toBe('Bearer t1.old.grant');
    expect(sent[0].body.calls[0].name).toBe('list_projects');
    expect(r.body.tools[0].name).toBe('list_projects');
    expect(JSON.stringify(r.body)).not.toContain('t1.');
    expect(await loadConnectorGrant(env, 'octo', 'thor')).toBe('t1.new.grant');
  });
  test('no grant, signed out, and a refused grant', async () => {
    rows.clear();
    expect((await thorStores(env, 'nobody', async () => { throw new Error('no call'); })).status).toBe(404);
    expect((await handle(new Request(`${ORIGIN}/connect/thor/stores`), env, {})).status).toBe(401);
    await saveConnectorGrant(env, 'octo', 'thor', 't1.old.grant');
    expect((await thorStores(env, 'octo', async () => new Response('no', { status: 401 }))).status).toBe(401);
  });
});
