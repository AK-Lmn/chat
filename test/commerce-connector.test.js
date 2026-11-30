// capabilities/commerce.json is a copy of flisk-sh/connectors connectors/commerce.json (Thor commerce, one grant per store).
// The shop in src/shop-source.js calls only these routes and operations, so an edit that adds a way to pay or to send a price fails here.
import { expect, test } from 'bun:test';
import { CAPABILITIES } from '../src/capabilities.generated.js';

const commerce = CAPABILITIES.find((m) => m.service === 'commerce');
const byId = Object.fromEntries(commerce.capabilities.map((c) => [c.id, c]));

test('the commerce connector goes through login.flisk.si and names its connect', () => {
  expect(commerce.auth).toBe('login.flisk.si');
  expect(commerce.origin).toBe('https://login.flisk.si/commerce');
  expect(commerce.connect).toBe('commerce-storefront');
});

test.each([
  ['categories_list', 'GET /categories', 'read'],
  ['products_list', 'POST /storefront/graphql', 'read'],
  ['product_get', 'POST /storefront/graphql', 'read'],
  ['product_price', 'POST /storefront/graphql', 'read'],
  ['cart_create', 'POST /storefront/graphql', 'write'],
  ['cart_add_line', 'POST /storefront/graphql', 'write'],
  ['checkout_url', 'GET /cart/{id}/checkout-url', 'read'],
])('"%s" is pinned to %s and is %s', (id, http, access) => {
  expect(byId[id].http).toBe(http);
  expect(byId[id].access).toBe(access);
});

test('the Thor operations are the five the shop allows', () => {
  const ops = commerce.capabilities.filter((c) => c.graphql).map((c) => c.input.operation).sort();
  expect(ops).toEqual(['CartAddLine', 'CartCreate', 'ProductDetail', 'ProductGrid', 'ProductPrice']);
});

test('every capability says whether it reads or writes, and none spends', () => {
  for (const c of commerce.capabilities) expect(['read', 'write']).toContain(c.access);
});

test('there is no pay or order capability and no price in any input', () => {
  for (const c of commerce.capabilities) {
    expect(c.id).not.toMatch(/pay|order/i);
    expect(Object.keys(c.input || {}).join(' ')).not.toMatch(/price|amount|total|tax|token|key/i);
  }
});

test('no token, key or store id sits in the file', () => {
  expect(JSON.stringify(commerce)).not.toMatch(/Bearer [A-Za-z0-9]{8,}|sk_|pk_|storeId"\s*:\s*"[A-Za-z0-9]/);
});
