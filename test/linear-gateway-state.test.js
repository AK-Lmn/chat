// With CONNECTORS_GATEWAY on, a Linear grant at connectors.flisk.si shows as connected, and Disconnect revokes it there too.
import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { makeSession } from '../src/session.js';

const ORIGIN = 'https://chat.flisk.si';
const base = { PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's3' };
const on = { ...base, CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: 'app-secret' };
const named = async (e) => (await makeSession(e, 'octocat')).split(';')[0];

const gateway = (linearStatus) => {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    seen.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (String(url).endsWith('/api/connections')) return Response.json({ connections: [{ name: 'linear', status: linearStatus }, { name: 'thor', status: 'connected' }] });
    if (String(url).endsWith('/api/revoke')) return Response.json({ revoked: 1 });
    return new Response('{}', { status: 404 });
  };
  return { seen, fetchImpl };
};
const settings = async (e, fetchImpl) =>
  (await handle(new Request(`${ORIGIN}/settings/data`, { headers: { cookie: await named(e), 'sec-fetch-site': 'same-origin' } }), e, { fetchImpl })).json();
const disconnect = async (e, fetchImpl) =>
  handle(new Request(`${ORIGIN}/api/connector-key`, { method: 'POST', headers: { cookie: await named(e), origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'linear', delete: true }) }), e, { fetchImpl });

test('a gateway Linear grant shows as connected in settings', async () => {
  expect((await settings(on, gateway('connected').fetchImpl)).linear).toBe(true);
});

test('a gateway Linear row that is not connected stays not connected', async () => {
  expect((await settings(on, gateway('not_connected').fetchImpl)).linear).toBe(false);
  expect((await settings(on, gateway('needs_reconnect').fetchImpl)).linear).toBe(false);
});

test('a connectors outage reads as not connected, never an error', async () => {
  expect((await settings(on, async () => { throw new Error('down'); })).linear).toBe(false);
});

test('with the gateway off, settings never ask connectors', async () => {
  const g = gateway('connected');
  expect((await settings(base, g.fetchImpl)).linear).toBe(false);
  expect(g.seen).toHaveLength(0);
});

test('Disconnect Linear revokes the gateway grant for that connector only', async () => {
  const g = gateway('connected');
  const res = await disconnect(on, g.fetchImpl);
  expect(res.status).toBe(200);
  const revoke = g.seen.find((r) => r.url.endsWith('/api/revoke'));
  expect(revoke).toMatchObject({ method: 'POST', body: { connector: 'linear' } });
  expect(g.seen.some((r) => r.url.endsWith('/api/revoke-all'))).toBe(false);
});

test('with the gateway off, Disconnect does not call connectors', async () => {
  const g = gateway('connected');
  expect((await disconnect(base, g.fetchImpl)).status).toBe(200);
  expect(g.seen).toHaveLength(0);
});
