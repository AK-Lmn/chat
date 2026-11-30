// /shop/<id>: pages from a stored spec, the cart proxy, and the walls between a shop and a one-page site.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import worker, { handle, publishShop, publishSite, SHOPS_PER_LOGIN } from '../src/index.js';
import { cleanShop } from '../src/shop.js';
import { fakeD1 } from './d1.js';

const SCHEMA = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const ORIGIN = 'https://chat.test';
const mem = () => { const m = new Map(); return { match: async (k) => m.get(String(k.url || k))?.clone(), put: async (k, r) => { m.set(String(k.url || k), r); } }; };
const mkEnv = () => ({ PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', LIMIT_CACHE: mem(), DB: fakeD1(SCHEMA) });
const spec = (extra = {}) => cleanShop({ name: 'Hearth', tagline: 'Warm things', collections: [{ name: 'Candles', blurb: 'Slow light' }, { name: 'Bowls' }], ...extra }, undefined, { trusted: true }); // trusted: stands in for the connect flow
const idOf = (url) => /\/shop\/([a-f0-9]{16})$/.exec(url)[1];
const get = (env, path, opts = {}, init = {}) => handle(new Request(`${ORIGIN}${path}`, init), env, opts);
const post = (env, path, body, opts = {}, headers = {}) => handle(new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }), env, opts);

const GRANT = 'grant_SECRET_value_123';
const money = (c) => ({ centAmount: c, currencyCode: 'EUR', fractionDigits: 2 });
const thorCart = (lines = []) => ({ id: 'cart1', currency: 'EUR', checkoutUrl: 'https://checkout.thorcommerce.io/c/cart1', total: money(1250 * lines.length), subtotal: money(1250 * lines.length), lineItems: { nodes: lines } });
function thorFake() {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), body, auth: init.headers.authorization });
    const v = { id: 'v1', name: 'Small', price: { value: money(1250) }, image: null, availability: { availableForSale: true } };
    const p = { id: 'p1', name: 'Wax Candle', description: 'Nice', heroVariant: v, variants: { nodes: [v] }, categories: { nodes: [{ id: 'c1', name: 'Candles' }] } };
    if (body.operation === 'ProductGrid') return Response.json({ data: { products: { nodes: [p], pageInfo: { hasNextPage: true, endCursor: 'cur1' } }, categories: { nodes: [{ id: 'c1', name: 'Candles' }] } } });
    if (body.operation === 'ProductDetail') return Response.json({ data: { product: p } });
    if (body.operation === 'CartCreate') return Response.json({ data: { cartCreate: { cart: thorCart(), errors: null } } });
    if (body.operation === 'CartAddLine') return Response.json({ data: { cartLineItemsAdd: { cart: thorCart([{ id: 'l1', productName: 'Wax Candle', variantName: 'Small', quantity: body.variables.quantity, total: money(1250), unitPrice: { value: money(1250) } }]), errors: null } } });
    return Response.json({ errors: [{ message: 'unknown' }] });
  };
  return { calls, fetchImpl };
}
const thorOpts = (f) => ({ fetchImpl: f.fetchImpl, commerceConn: async (who) => (f.who = who, { base: 'https://login.test/commerce', grant: GRANT, store: { market: 'eu' } }) });
const thorSpec = () => spec({ source: 'thor', store: { slug: 'hearth', storeId: 'st1', market: 'eu' } });

describe('a preview shop', () => {
  test('publishShop stores the spec in the sites table under shop-<id> and links /shop/<id>', async () => {
    const env = mkEnv();
    const made = await publishShop(env, 'ada', spec(), ORIGIN);
    expect(made.url).toMatch(/^https:\/\/chat\.test\/shop\/[a-f0-9]{16}$/);
    const row = env.DB.raw.query('SELECT * FROM sites').get();
    expect(row.id).toBe(`shop-${idOf(made.url)}`);
    expect(JSON.parse(row.html)).toMatchObject({ name: 'Hearth', source: 'preview' });
  });
  test('home, collection, product and cart all render, with the banner and no price', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', spec(), ORIGIN)).url);
    for (const [path, needle] of [['', 'Hearth'], ['/collections/candles', 'Slow light'], ['/products/preview-1', 'Your product 1'], ['/cart', 'Your cart']]) {
      const res = await get(env, `/shop/${id}${path}`);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain(needle);
      expect(html).toContain('not connected to a Thor store');
      expect(html).not.toMatch(/[€$£]\s?\d/);
    }
  });
  test('an unknown shop, collection, product or page is a 404', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', spec(), ORIGIN)).url);
    for (const p of ['/shop/0123456789abcdef', `/shop/${id}/collections/nope`, `/shop/${id}/products/real-1`, `/shop/${id}/nothing`, '/shop/xyz']) expect((await get(env, p)).status).toBe(404);
    expect((await handle(new Request(`${ORIGIN}/shop/${id}`, { method: 'POST', body: '{}' }), env)).status).toBe(404);
  });
  test('an expired shop is a 404', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', spec(), ORIGIN)).url);
    const res = await get(env, `/shop/${id}`, { now: Date.now() + 8 * 86400_000 });
    expect(res.status).toBe(404);
  });
  test('the cart proxy: unknown operation 400, cross-site 403, preview 409', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', spec(), ORIGIN)).url);
    expect((await post(env, `/shop/${id}/api/pay`, {})).status).toBe(400);
    expect((await post(env, `/shop/${id}/api/order-create`, {})).status).toBe(400);
    expect((await post(env, `/shop/${id}/api/cart-create`, {}, {}, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    const res = await post(env, `/shop/${id}/api/cart-create`, {});
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/off in preview/);
    expect((await post(env, `/shop/${id}/api/cart-add-line`, { cartId: 'c', variantId: 'v', quantity: 1 })).status).toBe(409);
    expect((await get(env, `/shop/${id}/api/cart-create`)).status).toBe(404);
  });
});

describe('walls between a shop and a site', () => {
  test('a shop row is not served at /s/, and a site row is not served at /shop/', async () => {
    const env = mkEnv();
    const shop = idOf((await publishShop(env, 'ada', spec(), ORIGIN)).url);
    const site = /\/s\/([a-f0-9]{16})$/.exec((await publishSite(env, 'ada', '<html><body><h1>Hi</h1></body></html>', ORIGIN)).url)[1];
    expect((await get(env, `/s/${shop}`)).status).toBe(404);
    expect((await get(env, `/s/shop-${shop}`)).status).toBe(404);
    expect((await get(env, `/s/${site}`)).status).toBe(200);
    expect((await get(env, `/shop/${site}`)).status).toBe(404);
    // Even a row forged with a hex id and spec-like content is not read as a shop.
    env.DB.raw.query("INSERT INTO sites (id, login, html, created) VALUES ('aaaaaaaaaaaaaaaa', 'ada', ?, ?)").run(JSON.stringify(spec()), new Date().toISOString());
    expect((await get(env, '/shop/aaaaaaaaaaaaaaaa')).status).toBe(404);
  });
  test('the CSP with a script nonce exists only under /shop/; /s/ stays sandboxed', async () => {
    const env = mkEnv();
    const shop = idOf((await publishShop(env, 'ada', spec(), ORIGIN)).url);
    await publishSite(env, 'ada', '<html><body><h1>Hi</h1></body></html>', ORIGIN);
    const siteId = env.DB.raw.query('SELECT id FROM sites WHERE id NOT LIKE ?').get('shop-%').id;
    const a = await worker.fetch(new Request(`${ORIGIN}/shop/${shop}`), env);
    const csp = a.headers.get('content-security-policy');
    expect(csp).toMatch(/script-src 'nonce-[A-Za-z0-9+/=]{16,}'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(a.headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()');
    expect(a.headers.get('x-robots-tag')).toMatch(/noindex/);
    const html = await a.text();
    expect(html).toContain(`nonce="${/'nonce-([^']+)'/.exec(csp)[1]}"`);
    const b = await worker.fetch(new Request(`${ORIGIN}/s/${siteId}`), env);
    expect(b.headers.get('content-security-policy')).toMatch(/^sandbox /);
    expect(b.headers.get('content-security-policy')).not.toContain('nonce-');
    const home = await worker.fetch(new Request(`${ORIGIN}/classic`), env);
    expect(home.headers.get('content-security-policy') || '').not.toContain('nonce-');
  });
  test('a /shop/ 404 and an unreachable path still carry a strict CSP and no microphone', async () => {
    const env = mkEnv();
    const res = await worker.fetch(new Request(`${ORIGIN}/shop/0123456789abcdef`), env);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()');
  });
  test('the shop cap holds without touching sites, and sites do not drop shops', async () => {
    const env = mkEnv();
    expect(SHOPS_PER_LOGIN).toBe(2);
    const html = '<html><body><h1>Hi</h1></body></html>';
    for (let i = 0; i < 5; i++) await publishSite(env, 'ada', html, ORIGIN);
    const ids = [];
    for (let i = 0; i < 4; i++) { ids.push(idOf((await publishShop(env, 'ada', spec(), ORIGIN)).url)); await Bun.sleep(3); }
    const count = (like) => env.DB.raw.query(`SELECT COUNT(*) AS n FROM sites WHERE login = 'ada' AND id ${like} 'shop-%'`).get().n;
    expect(count('LIKE')).toBe(SHOPS_PER_LOGIN);
    expect(count('NOT LIKE')).toBe(5);
    expect((await get(env, `/shop/${ids[3]}`)).status).toBe(200);
    expect((await get(env, `/shop/${ids[0]}`)).status).toBe(404);
    await publishSite(env, 'ada', html, ORIGIN);
    expect(count('LIKE')).toBe(SHOPS_PER_LOGIN);
    expect(count('NOT LIKE')).toBe(5);
    // Another login is counted on its own.
    await publishShop(env, 'bob', spec(), ORIGIN);
    expect(env.DB.raw.query("SELECT COUNT(*) AS n FROM sites WHERE login = 'bob'").get().n).toBe(1);
  });
  test('a spec over the size cap is refused', async () => {
    const env = mkEnv();
    expect((await publishShop(env, 'ada', { name: 'x'.repeat(40 * 1024) }, ORIGIN)).error).toMatch(/too big/);
  });
});

describe('a Thor shop with a grant', () => {
  test('commerceConn is asked for the owner, and its store, not the spec\'s, decides the market', async () => {
    const env = mkEnv();
    const f = thorFake();
    const id = idOf((await publishShop(env, 'ada', spec({ source: 'thor', store: { slug: 'x', storeId: 'someone-elses', market: 'zz-evil' } }), ORIGIN)).url);
    const html = await (await get(env, `/shop/${id}`, thorOpts(f))).text();
    expect(f.who.login).toBe('ada');
    expect(html).toContain('data-market="eu"');
    expect(html).not.toContain('zz-evil');
  });
  test('no grant for the owner means a preview, whatever store the spec names', async () => {
    const env = mkEnv();
    const f = thorFake();
    const id = idOf((await publishShop(env, 'ada', thorSpec(), ORIGIN)).url);
    const html = await (await get(env, `/shop/${id}`, { fetchImpl: f.fetchImpl, commerceConn: async ({ login }) => (login === 'ada' ? null : { base: 'https://login.test/commerce', grant: GRANT, store: {} }) })).text();
    expect(html).toContain('data-live="0"');
    expect(f.calls).toHaveLength(0);
  });
  test('pages read Thor live with the grant, prices are Thor\'s, nothing leaks', async () => {
    const env = mkEnv();
    const f = thorFake();
    const id = idOf((await publishShop(env, 'ada', thorSpec(), ORIGIN)).url);
    const home = await get(env, `/shop/${id}`, thorOpts(f));
    const html = await home.text();
    expect(home.status).toBe(200);
    expect(html).toContain('€12.50');
    expect(html).toContain('data-live="1"');
    expect(html).toContain('data-market="eu"');
    expect(html).toContain(`?after=cur1`);
    expect(html).not.toContain('not connected to a Thor store');
    expect(html).not.toContain(GRANT);
    expect(f.calls[0].auth).toBe(`Bearer ${GRANT}`);
    expect(f.calls[0].body.marketId).toBe('eu');
    const col = await (await get(env, `/shop/${id}/collections/candles`, thorOpts(f))).text();
    expect(col).toContain('Wax Candle');
    const prod = await (await get(env, `/shop/${id}/products/p1`, thorOpts(f))).text();
    expect(prod).toContain('€12.50');
    expect(prod).toMatch(/<button[^>]*data-add data-variant="v1">/);
    expect((await get(env, `/shop/${id}/products/missing`, { fetchImpl: async () => Response.json({ data: { product: null } }), commerceConn: thorOpts(f).commerceConn })).status).toBe(404);
  });
  test('a Thor shop with no grant stays a preview', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', thorSpec(), ORIGIN)).url);
    const f = thorFake();
    const html = await (await get(env, `/shop/${id}`, { fetchImpl: f.fetchImpl })).text();
    expect(html).toContain('not connected to a Thor store');
    expect(f.calls).toHaveLength(0);
    expect((await post(env, `/shop/${id}/api/cart-create`, {}, { fetchImpl: f.fetchImpl })).status).toBe(409);
  });
  test('the proxy creates a cart and adds a line, and returns Thor\'s cart with its checkout link', async () => {
    const env = mkEnv();
    const f = thorFake();
    const id = idOf((await publishShop(env, 'ada', thorSpec(), ORIGIN)).url);
    const created = await (await post(env, `/shop/${id}/api/cart-create`, {}, thorOpts(f))).json();
    expect(created.cart.id).toBe('cart1');
    const added = await post(env, `/shop/${id}/api/cart-add-line`, { cartId: 'cart1', variantId: 'v1', quantity: 3 }, thorOpts(f));
    const body = await added.json();
    expect(added.status).toBe(200);
    expect(body.cart.checkoutUrl).toBe('https://checkout.thorcommerce.io/c/cart1');
    expect(body.cart.lines[0].quantity).toBe(3);
    expect(JSON.stringify(body)).not.toContain(GRANT);
  });
  test('the proxy validates the body', async () => {
    const env = mkEnv();
    const f = thorFake();
    const id = idOf((await publishShop(env, 'ada', thorSpec(), ORIGIN)).url);
    const bad = [{ cartId: 'c', variantId: 'v', quantity: 0 }, { cartId: 'c', variantId: 'v', quantity: 10001 }, { cartId: 'c', variantId: 'v', quantity: '2' }, { cartId: 'c\nd', variantId: 'v', quantity: 1 }, { variantId: 'v', quantity: 1 }, []];
    for (const b of bad) expect((await post(env, `/shop/${id}/api/cart-add-line`, b, thorOpts(f))).status).toBe(400);
    expect((await post(env, `/shop/${id}/api/cart-add-line`, 'not json', thorOpts(f))).status).toBe(400);
    expect((await post(env, `/shop/${id}/api/cart-add-line`, 'x'.repeat(3000), thorOpts(f))).status).toBe(400);
    expect(f.calls).toHaveLength(0);
  });
  test('a price sent by the page is never forwarded, and nothing posts to a payment endpoint', async () => {
    const env = mkEnv();
    const f = thorFake();
    const id = idOf((await publishShop(env, 'ada', thorSpec(), ORIGIN)).url);
    await post(env, `/shop/${id}/api/cart-create`, { price: 1 }, thorOpts(f));
    await post(env, `/shop/${id}/api/cart-add-line`, { cartId: 'cart1', variantId: 'v1', quantity: 1, price: 1, total: 1, checkoutUrl: 'https://evil.test' }, thorOpts(f));
    await get(env, `/shop/${id}/cart`, thorOpts(f));
    expect(f.calls.length).toBeGreaterThan(0);
    for (const c of f.calls) {
      expect(c.url).toBe('https://login.test/commerce/storefront/graphql');
      expect(['ProductGrid', 'ProductDetail', 'ProductPrice', 'CartCreate', 'CartAddLine']).toContain(c.body.operation);
      expect(JSON.stringify(c.body)).not.toMatch(/price|total|evil|pay|order/i);
    }
  });
  test('a Thor failure is a short message on the page, not a crash', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', thorSpec(), ORIGIN)).url);
    const res = await get(env, `/shop/${id}`, { fetchImpl: async () => { throw new Error(`boom ${GRANT}`); }, commerceConn: thorOpts(thorFake()).commerceConn });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('did not answer');
    expect(html).not.toContain(GRANT);
  });
});
