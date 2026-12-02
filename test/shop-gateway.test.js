// Thor storefront reads and the connect form through connectors.flisk.si, behind CONNECTORS_GATEWAY (ADR 0106).
import { expect, test } from 'bun:test';
import { mintAppToken, mintGuestToken } from '../src/connectors-gateway.js';
import { gatewayThorSource, CART_NOTICE } from '../src/shop-gateway.js';
import { thorGatewayStart } from '../src/connect-thor.js';
import { PROTECTED_NOTICE } from '../src/shop-source.js';

const APP_SECRET = 'app-secret-for-tests';
const NOW = 1_800_000_000_000;
const CONNECTORS = 'https://connectors.test';
const env = { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET, CONNECTORS_ORIGIN: CONNECTORS };
const GUEST = 'anon-0123456789abcdef';
const STORE = { slug: 'demo-store', storeId: 'store_1', priceChannelId: 'pc-1', country: 'SI', currency: 'EUR' };
const b64d = (s) => JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
const payloadOf = (token) => b64d(token.split('.')[1]);

// A fake gateway: records each request and answers with the given status and body.
function gateway(status, body) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url: String(url), init, body: init.body ? JSON.parse(init.body) : undefined });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { seen, fetchImpl };
}

test('a guest may mint a read-only token; anything wider or a signed-in login is refused', async () => {
  const token = await mintGuestToken(env, GUEST, ['read'], NOW);
  expect(token.startsWith('fa1.')).toBe(true);
  expect(payloadOf(token)).toMatchObject({ app: 'chat', login: GUEST, scopes: ['read'] });
  expect(await mintGuestToken(env, GUEST, ['read', 'write'], NOW)).toBeNull();
  expect(await mintGuestToken(env, 'octocat', ['read'], NOW)).toBeNull();
  expect(await mintGuestToken(env, 'anon-XYZ', ['read'], NOW)).toBeNull();
  // The signed-in minting path still refuses every anonymous login.
  expect(await mintAppToken(env, GUEST, ['read'], NOW)).toBeNull();
});

test('a product grid read goes to the thor-storefront connector as a guest and unwraps data', async () => {
  const data = { products: [{ id: 'p1', name: 'Mug' }], pageInfo: { hasNext: false, endCursor: null } };
  const gw = gateway(200, { result: { untrusted: true, source: 'thor-storefront', data } });
  const src = gatewayThorSource({ env, fetchImpl: gw.fetchImpl, store: STORE, login: GUEST, now: NOW });
  const out = await src.products({ spec: [{ name: 'Tea', slug: 'tea', blurb: '' }] });
  expect(out).toEqual(data);
  const call = gw.seen[0];
  expect(call.url).toBe(`${CONNECTORS}/api/call`);
  expect(call.init.redirect).toBe('manual');
  expect(payloadOf(call.init.headers.authorization.replace(/^App /, ''))).toMatchObject({ login: GUEST, scopes: ['read'] });
  expect(call.body).toEqual({ connector: 'thor-storefront', action: 'products_list', args: { ...STORE, spec: [{ name: 'Tea', slug: 'tea', blurb: '' }] } });
  // An empty cursor is not sent: the adapter refuses it.
  expect('after' in call.body.args).toBe(false);
});

test('a refused store read is an error, and the protected notice is flagged', async () => {
  const gw = gateway(502, { error: PROTECTED_NOTICE });
  const src = gatewayThorSource({ env, fetchImpl: gw.fetchImpl, store: STORE, login: GUEST, now: NOW });
  expect(await src.product('p1')).toEqual({ error: PROTECTED_NOTICE, protected: true });
  const other = gatewayThorSource({ env, fetchImpl: gateway(400, { error: 'after is not a valid cursor' }).fetchImpl, store: STORE, login: GUEST, now: NOW });
  expect(await other.products({ after: 'x' })).toEqual({ error: 'after is not a valid cursor' });
});

test('connectors answers { error: code, message: sentence }: the sentence is shown, not the code', async () => {
  // A protected store: connectors answers 502 upstream with the sentence in message. The shop must see the protected flag.
  const protectedGw = gateway(502, { error: 'upstream', message: PROTECTED_NOTICE });
  const src = gatewayThorSource({ env, fetchImpl: protectedGw.fetchImpl, store: STORE, login: GUEST, now: NOW });
  expect(await src.products({})).toEqual({ error: PROTECTED_NOTICE, protected: true });
  // A product that is gone: 404 not_found with a sentence. The word not_found must not reach the page.
  const gone = gatewayThorSource({ env, fetchImpl: gateway(404, { error: 'not_found', message: 'This product is no longer available.' }).fetchImpl, store: STORE, login: GUEST, now: NOW });
  expect(await gone.product('nope')).toEqual({ error: 'This product is no longer available.' });
});

test('cart writes are off on the gateway path and never call the gateway', async () => {
  const gw = gateway(200, { result: { data: {} } });
  const src = gatewayThorSource({ env, fetchImpl: gw.fetchImpl, store: STORE, login: GUEST, now: NOW });
  expect(src.gateway).toBe(true);
  expect(await src.cartCreate()).toEqual({ error: CART_NOTICE });
  expect(await src.cartAddLine({ cartId: 'c', variantId: 'v', quantity: 1 })).toEqual({ error: CART_NOTICE });
  expect(gw.seen.length).toBe(0);
});

test('the connect page POSTs a fresh manage token to connectors, with the chat home as return', async () => {
  const res = await thorGatewayStart(env, 'octocat', 'https://chat.flisk.si', NOW);
  expect(res.status).toBe(200);
  const html = await res.text();
  expect(html).toContain(`action="${CONNECTORS}/connect/thor/start"`);
  expect(html).not.toContain('/connect/commerce/start');
  expect(html).toContain('name="return" value="https://chat.flisk.si/?connected=thor"');
  const token = /name="t" value="([^"]+)"/.exec(html)[1];
  expect(payloadOf(token)).toMatchObject({ login: 'octocat', scopes: ['manage'] });
  expect(res.headers.get('content-security-policy')).toContain(`form-action ${CONNECTORS}`);
  // No secret, no token, no page.
  expect(await thorGatewayStart({ CONNECTORS_GATEWAY: '1' }, 'octocat', 'https://chat.flisk.si', NOW)).toBeNull();
});
