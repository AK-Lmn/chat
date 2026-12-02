// Generic connect links: GET /connect/<name> posts a fresh manage token to connectors, behind CONNECTORS_GATEWAY.
import { expect, test } from 'bun:test';
import { handle, nextPath } from '../src/index.js';
import { makeSession, newAnonLogin } from '../src/session.js';

const ORIGIN = 'https://chat.flisk.si';
const CONNECTORS = 'https://connectors.flisk.si';
const base = { PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's3' };
const on = { ...base, CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: 'app-secret' };
// connectors.flisk.si's /api/connections lists the whole catalog (every name, with its status for this login).
const CATALOG = ['linear', 'google-drive', 'notion'];
const catalogFetch = async (url) => {
  if (!String(url).endsWith('/api/connections')) throw new Error(`unexpected ${url}`);
  const connections = CATALOG.map((name) => ({ name, kind: 'oauth', title: name, status: 'not_connected', actions: 1 }));
  return new Response(JSON.stringify({ connections }), { status: 200, headers: { 'content-type': 'application/json' } });
};
const get = (e, path, cookie = '', fetchImpl = catalogFetch) => handle(new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }), e, { fetchImpl });
const named = async (e) => (await makeSession(e, 'octocat')).split(';')[0];
const payloadOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
const formOf = async (res) => {
  const html = await res.text();
  const action = /action="([^"]+)"/.exec(html)?.[1];
  const t = /name="t" value="([^"]+)"/.exec(html)?.[1];
  const ret = /name="return" value="([^"]+)"/.exec(html)?.[1];
  return { html, action, t, ret };
};

test('a signed-in visitor gets an auto-submitting form to the connectors connect start, with a manage token in the body', async () => {
  const res = await get(on, '/connect/linear', await named(on));
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/html');
  expect(res.headers.get('content-security-policy')).toContain(`form-action ${CONNECTORS}`);
  const { html, action, t, ret } = await formOf(res);
  expect(html).toContain('.submit()');
  expect(action).toBe(`${CONNECTORS}/connect/linear/start`);
  expect(ret).toBe(`${ORIGIN}/`);
  expect(t.startsWith('fa1.')).toBe(true);
  expect(payloadOf(t)).toMatchObject({ app: 'chat', login: 'octocat', scopes: ['manage'] });
  expect(action).not.toContain(t); // the token goes in the body, never in a URL
});

test('any connector name in the allowed charset gets the link', async () => {
  const { action } = await formOf(await get(on, '/connect/google-drive', await named(on)));
  expect(action).toBe(`${CONNECTORS}/connect/google-drive/start`);
});

test('a signed-out visitor goes to sign-in and comes back to the connect link', async () => {
  const res = await get(on, '/connect/linear');
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe('/auth/start?next=/connect/linear');
});

test('a guest (anonymous login) is sent to sign-in, never given a token', async () => {
  const guest = (await makeSession(on, newAnonLogin())).split(';')[0];
  const res = await get(on, '/connect/linear', guest);
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe('/auth/start?next=/connect/linear');
});

test('names outside the charset get no connect page', async () => {
  for (const path of ['/connect/Linear', '/connect/has_underscore', `/connect/${'a'.repeat(41)}`]) {
    const res = await get(on, path, await named(on));
    expect(await res.text()).not.toContain('name="t"');
  }
});

test('a name the gateway does not list gets a 404, never a connect form', async () => {
  const res = await get(on, '/connect/nope', await named(on));
  expect(res.status).toBe(404);
  expect(await res.text()).not.toContain('name="t"');
});

test('the name is checked against the catalog the connectors service lists for this login', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push(String(url));
    return catalogFetch(url, init);
  };
  await get(on, '/connect/notion', await named(on), fetchImpl);
  expect(seen).toEqual([`${CONNECTORS}/api/connections`]);
});

test('a catalog that cannot be read gets a 502, not a connect form', async () => {
  const down = async () => new Response('nope', { status: 503 });
  const res = await get(on, '/connect/linear', await named(on), down);
  expect(res.status).toBe(502);
  expect(await res.text()).not.toContain('name="t"');
});

test('with the gateway off there is no generic connect route', async () => {
  const res = await get(base, '/connect/linear', await named(base));
  expect(await res.text()).not.toContain('name="t"');
});

test('the Linear connect start goes to the generic link when the gateway is on', async () => {
  const res = await get(on, '/connect/linear/start', await named(on));
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe('/connect/linear');
});

test('the Linear connect start keeps the chat OAuth path when the gateway is off', async () => {
  const res = await get(base, '/connect/linear/start');
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe('/auth/start');
});

test('sign-in may return to a connect link or a connect start, and nowhere else', () => {
  expect(nextPath('/connect/linear')).toBe('/connect/linear');
  expect(nextPath('/connect/linear/start')).toBe('/connect/linear/start');
  for (const bad of ['/connect/linear/start/x', '/connect/Linear', '/connect/linear/done', '//connect/linear', 'https://evil.example/connect/linear']) {
    expect(nextPath(bad)).toBe('/');
  }
});
