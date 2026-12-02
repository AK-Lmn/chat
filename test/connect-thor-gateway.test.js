// Thor connect from chat with CONNECTORS_GATEWAY on (ADR 0106): the visitor goes to connectors' thor (admin) connect with a manage token
// in a form body. With the flag off, the old login connect (connect=thor, state cookie, connector_grants) is unchanged.
import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { makeSession } from '../src/session.js';
import { thorGatewayStart, thorGatewayStores } from '../src/connect-thor.js';

const ORIGIN = 'https://chat.test';
const CONNECTORS = 'https://connectors.test';
const APP_SECRET = 'app-secret-for-tests';
const on = { PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's3', CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET, CONNECTORS_ORIGIN: CONNECTORS };
const off = { PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's3', LOGIN_ORIGIN: 'https://login.test' };
const b64d = (s) => JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));

const signedIn = async (env, login = 'octocat') => (await makeSession(env, login)).split(';')[0];

test('flag on: a signed-in visitor gets a page that POSTs to connectors /connect/thor/start', async () => {
  const cookie = await signedIn(on);
  const r = await handle(new Request(`${ORIGIN}/connect/thor/start`, { headers: { cookie } }), on, {});
  expect(r.status).toBe(200);
  expect(r.headers.get('location')).toBeNull();
  const html = await r.text();
  expect(html).toContain(`method="post" action="${CONNECTORS}/connect/thor/start"`);
  expect(html).not.toContain('/connect/commerce/start');
  expect(html).not.toContain('login.flisk.si');
  expect(html).toContain('name="return" value="https://chat.test/?connected=thor"');
  const token = /name="t" value="([^"]+)"/.exec(html)[1];
  expect(b64d(token.split('.')[1])).toMatchObject({ app: 'chat', login: 'octocat', scopes: ['manage'] });
  expect(r.headers.get('content-security-policy')).toContain(`form-action ${CONNECTORS}`);
  // The token is in the body only, never in a redirect or a URL.
  expect(r.headers.get('location')).toBeNull();
});

test('flag on: a signed-out visitor is sent to sign in, and back to the connect start', async () => {
  const r = await handle(new Request(`${ORIGIN}/connect/thor/start`), on, {});
  expect(r.status).toBe(303);
  expect(r.headers.get('location')).toContain('/auth/start?next=/connect/thor/start');
  expect(r.headers.get('location')).not.toContain('login.test');
});

test('flag off: the start still goes to login with connect=thor and a state cookie', async () => {
  const r = await handle(new Request(`${ORIGIN}/connect/thor/start`), off, {});
  expect(r.status).toBe(302);
  const to = new URL(r.headers.get('location'));
  expect(to.origin + to.pathname).toBe('https://login.test/start');
  expect(to.searchParams.get('connect')).toBe('thor');
  expect(new URL(to.searchParams.get('return')).pathname).toBe('/connect/thor/done');
  expect(r.headers.get('set-cookie')).toContain('__Host-chat_thor_state=');
  expect(r.headers.get('location')).not.toContain(CONNECTORS);
});

test('flag off: the gateway commerce connect is never used', async () => {
  const cookie = await signedIn(off);
  const r = await handle(new Request(`${ORIGIN}/connect/thor/start`, { headers: { cookie } }), off, {});
  expect(r.status).toBe(302);
  expect(await r.text()).not.toContain('/connect/commerce/start');
});

test('the connect target and the store reads name the same connector (thor, the admin connector)', async () => {
  const start = await thorGatewayStart(on, 'octocat', ORIGIN);
  const action = /action="([^"]+)"/.exec(await start.text())[1];
  const connectTarget = /\/connect\/([a-z0-9-]+)\/start$/.exec(action)[1];
  const reads = [];
  const fetchImpl = async (url, init) => {
    reads.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ result: { data: { projects: [] } } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  await thorGatewayStores(on, 'octocat', '', fetchImpl);
  await thorGatewayStores(on, 'octocat', 'acme-shop', fetchImpl);
  expect(reads.map((b) => b.connector)).toEqual(['thor', 'thor']);
  expect(connectTarget).toBe('thor');
  expect(new Set([connectTarget, ...reads.map((b) => b.connector)])).toEqual(new Set(['thor']));
});
