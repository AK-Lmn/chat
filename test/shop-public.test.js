// A PUBLIC Thor store (no token) attached by the shop's owner. Every call goes to an injected fake fetch; no live Thor is contacted.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { handle, publishShop } from '../src/index.js';
import { cartScript, cleanShop } from '../src/shop.js';
import { makeSession } from '../src/session.js';
import { PROTECTED_NOTICE, publicThorSource, thorCheckoutUrl } from '../src/shop-source.js';
import { fakeD1 } from './d1.js';

const SCHEMA = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const ORIGIN = 'https://chat.test';
const mem = () => { const m = new Map(); return { match: async (k) => m.get(String(k.url || k))?.clone(), put: async (k, r) => { m.set(String(k.url || k), r); } }; };
const mkEnv = () => ({ PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', LIMIT_CACHE: mem(), DB: fakeD1(SCHEMA) });
const STORE = { slug: 'hearth-demo', storeId: 'st_1', priceChannelId: 'pc_1', country: 'DE', currency: 'EUR' };
const idOf = (url) => /\/shop\/([a-f0-9]{16})$/.exec(url)[1];
const money = (c) => ({ centAmount: c, currencyCode: 'EUR', fractionDigits: 2 });
const variant = { id: 'v1', name: 'Small', sku: 'S', image: { src: 'https://img.test/a.jpg', altText: 'A candle' }, price: { value: money(2000) }, availability: { availableForSale: true, availableQuantity: 5 } };
const product = { id: 'p1', name: 'Wax Candle', slug: 'wax-candle', description: 'Nice', heroVariant: variant, variants: { nodes: [variant] }, categories: { nodes: [{ id: 'c1', name: 'Candles' }] } };
const cartOf = (checkoutUrl, qty, total) => ({ id: 'cart1', currency: 'EUR', checkoutUrl, subtotal: money(total), total: money(total), lineItems: { nodes: qty ? [{ id: 'l1', productName: 'Wax Candle', variantName: 'Small', quantity: qty, total: money(total), unitPrice: { value: money(2000) }, variant: { image: null } }] : [] } });

function thorFake(mode = 'ok') {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), init, body });
    if (mode === '401') return new Response('no', { status: 401 });
    if (mode === 'gqlother') return Response.json({ errors: [{ message: 'Store not found' }] });
    if (mode === 'gqlauth') return Response.json({ errors: [{ message: 'Storefront access denied', extensions: { code: 'UNAUTHENTICATED' } }] });
    if (body.operationName === 'ProductGrid') return Response.json({ data: { products: { nodes: [product], pageInfo: { hasNextPage: true, endCursor: 'cur1' }, totalCount: 1 }, categories: { nodes: [{ id: 'c1', name: 'Candles' }] } } });
    if (body.operationName === 'ProductDetail' || body.operationName === 'ProductPrice') return Response.json({ data: { product } });
    if (body.operationName === 'CartCreate') return Response.json({ data: { cartCreate: { cart: cartOf(mode === 'http' ? 'http://co.test/c' : 'https://checkout.thorcommerce.io/c/cart1', 0, 0), errors: null } } });
    if (body.operationName === 'CartAddLine') return Response.json({ data: { cartLineItemsAdd: { cart: cartOf('https://checkout.thorcommerce.io/c/cart1', body.variables.input.lineItems[0].quantity, 2000 * body.variables.input.lineItems[0].quantity), errors: null } } });
    return Response.json({ errors: [{ message: 'unknown' }] });
  };
  return { calls, fetchImpl };
}
const cookieOf = async (env, login) => (await makeSession(env, login)).split(';')[0];
const attach = async (env, login, shop, store, extra = {}) => handle(new Request(`${ORIGIN}/api/shop-store`, { method: 'POST', headers: { cookie: await cookieOf(env, login), origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ shop, store, ...extra }) }), env, {});
const get = (env, path, f) => handle(new Request(`${ORIGIN}${path}`), env, { fetchImpl: f.fetchImpl });
const post = (env, path, body, f) => handle(new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, { fetchImpl: f.fetchImpl });
async function liveShop() {
  const env = mkEnv();
  const id = idOf((await publishShop(env, 'ada', cleanShop({ name: 'Hearth', collections: [{ name: 'Candles' }] }), ORIGIN)).url);
  expect((await attach(env, 'ada', id, STORE)).status).toBe(200);
  return { env, id };
}

describe('an owner attaches a public store', () => {
  test('happy path: real products, Thor prices, hosted https checkout, no auth header, fixed host', async () => {
    const { env, id } = await liveShop();
    const f = thorFake();
    const home = await get(env, `/shop/${id}`, f);
    const html = await home.text();
    expect(home.status).toBe(200);
    expect(html).toContain('Wax Candle');
    expect(html).toContain('€20.00');
    expect(html).toContain('data-live="1"');
    expect(html).not.toContain('Preview.');
    const detail = await (await get(env, `/shop/${id}/products/p1`, f)).text();
    expect(detail).toContain('€20.00');
    const made = await (await post(env, `/shop/${id}/api/cart-create`, {}, f)).json();
    expect(made.cart.checkoutUrl).toBe('https://checkout.thorcommerce.io/c/cart1');
    const added = await post(env, `/shop/${id}/api/cart-add-line`, { cartId: 'cart1', variantId: 'v1', quantity: 2 }, f);
    expect((await added.json()).cart.totalText).toBe('€40.00');
    expect(f.calls.length).toBeGreaterThan(3);
    for (const c of f.calls) {
      expect(c.url).toBe('https://api.thorcommerce.io/hearth-demo/storefront/graphql');
      expect(Object.keys(c.init.headers).map((k) => k.toLowerCase())).toEqual(['content-type', 'accept', 'user-agent']);
      expect(c.init.redirect).toBe('manual');
    }
    expect(f.calls[0].body.variables).toMatchObject({ storeId: 'st_1', priceChannelId: 'pc_1', priceCurrency: 'EUR', priceCountry: 'DE' });
  });
  test('an http checkoutUrl is dropped', async () => {
    const { env, id } = await liveShop();
    const out = await (await post(env, `/shop/${id}/api/cart-create`, {}, thorFake('http'))).json();
    expect(out.cart.checkoutUrl).toBe('');
  });
  test('a wrong id (any Thor error that is not auth) is NOT the preview: the shop stays live and shows an error line, cart on', async () => {
    const { env, id } = await liveShop();
    const res = await get(env, `/shop/${id}`, thorFake('gqlother'));
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('data-live="1"');
    expect(html).toContain('The store could not resolve this request for its market.');
    expect(html).not.toContain('This store is protected');
    expect(html).not.toContain('Preview.');
  });
  test('a protected store (401, or an auth error in the body) falls back to the preview with the notice, cart off', async () => {
    for (const mode of ['401', 'gqlauth']) {
      const { env, id } = await liveShop();
      const f = thorFake(mode);
      const res = await get(env, `/shop/${id}`, f);
      const html = await res.text();
      expect(res.status).toBe(200);
      expect(html).toContain('This store is protected; connecting protected stores is not available yet.');
      expect(html).toContain('data-live="0"');
      expect(html).not.toContain('€');
      const cart = await post(env, `/shop/${id}/api/cart-create`, {}, f);
      expect(cart.status).toBe(409);
      expect((await cart.json()).error).toBe(PROTECTED_NOTICE);
      for (const c of f.calls) expect(JSON.stringify(c.init.headers).toLowerCase()).not.toMatch(/authorization|token|api-key/);
    }
  });
  test('a shop with no store stays a preview and calls nothing', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', cleanShop({ name: 'Hearth' }), ORIGIN)).url);
    const f = thorFake();
    expect(await (await get(env, `/shop/${id}`, f)).text()).toContain('Preview.');
    expect(f.calls.length).toBe(0);
  });
});

describe('who may set the store', () => {
  test('bad ids are rejected and nothing is stored', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', cleanShop({ name: 'Hearth' }), ORIGIN)).url);
    const bad = [
      { ...STORE, slug: 'a/../b' }, { ...STORE, slug: 'Evil' }, { ...STORE, slug: 'evil.com#' }, { ...STORE, slug: 'a@b' }, { ...STORE, slug: 'a:443' }, { ...STORE, slug: '' },
      { ...STORE, storeId: 'x y' }, { ...STORE, priceChannelId: '../x' }, { ...STORE, country: 'de' }, { ...STORE, currency: 'EURO' }, { slug: 'ok' }, 'str', null,
    ];
    for (const b of bad) expect((await attach(env, 'ada', id, b)).status).toBe(400);
    const row = await env.DB.prepare('SELECT html FROM sites WHERE id = ?').bind(`shop-${id}`).first();
    expect(JSON.parse(row.html).publicStore).toBeUndefined();
    expect((await attach(env, 'ada', 'nothex', STORE)).status).toBe(400);
  });
  test("only the owner: another login gets 404 and the row is unchanged; no session is 401; cross-origin is 403", async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', cleanShop({ name: 'Hearth' }), ORIGIN)).url);
    expect((await attach(env, 'eve', id, STORE)).status).toBe(404);
    expect((await handle(new Request(`${ORIGIN}/api/shop-store`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ shop: id, store: STORE }) }), env, {})).status).toBe(401);
    expect((await handle(new Request(`${ORIGIN}/api/shop-store`, { method: 'POST', headers: { cookie: await cookieOf(env, 'ada'), origin: 'https://evil.test', 'content-type': 'application/json' }, body: JSON.stringify({ shop: id, store: STORE }) }), env, {})).status).toBe(403);
    const row = await env.DB.prepare('SELECT html FROM sites WHERE id = ?').bind(`shop-${id}`).first();
    expect(JSON.parse(row.html).publicStore).toBeUndefined();
  });
  test('the model and a visitor cannot set a store: cleanShop ignores publicStore, store and source from input; visitor POSTs on /shop/ cannot', async () => {
    const sneaky = cleanShop({ name: 'Hearth', source: 'thor', publicStore: STORE, store: { slug: 'x', storeId: 'y' } });
    expect(sneaky.publicStore).toBeUndefined();
    expect(sneaky.store).toBeUndefined();
    expect(sneaky.source).toBe('preview');
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', sneaky, ORIGIN)).url);
    const f = thorFake();
    expect((await post(env, `/shop/${id}/api/cart-create`, { publicStore: STORE }, f)).status).toBe(409);
    expect((await post(env, `/shop/${id}/api/store`, { publicStore: STORE }, f)).status).toBe(400);
    expect(f.calls.length).toBe(0);
  });
});

describe('an owner detaches the public store', () => {
  const detach = async (env, login, shop, extra = {}) => handle(new Request(`${ORIGIN}/api/shop-store`, { method: 'POST', headers: { cookie: await cookieOf(env, login), origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ shop, detach: true, ...extra }) }), env, {});
  const rowOf = async (env, id) => JSON.parse((await env.DB.prepare('SELECT html FROM sites WHERE id = ?').bind(`shop-${id}`).first()).html);
  test('detach removes publicStore, sets the source back to preview, and the shop answers 409 on the cart again', async () => {
    const { env, id } = await liveShop();
    expect((await rowOf(env, id)).publicStore).toEqual(STORE);
    const r = await detach(env, 'ada', id);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, source: 'preview', changed: true, grant: false, store: null });
    const spec = await rowOf(env, id);
    expect(spec.publicStore).toBeUndefined();
    expect(spec.source).toBe('preview');
    expect(spec.name).toBe('Hearth');
    const f = thorFake();
    expect((await post(env, `/shop/${id}/api/cart-create`, {}, f)).status).toBe(409);
    expect(f.calls.length).toBe(0);
    // it can be attached again, and detaching a shop with no store is fine
    expect((await attach(env, 'ada', id, STORE)).status).toBe(200);
    expect((await detach(env, 'ada', id)).status).toBe(200);
    expect((await detach(env, 'ada', id)).status).toBe(200);
  });
  test('detaching a shop with no public store changes nothing and says so; a granted store keeps its thor source', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', cleanShop({ name: 'Plain', collections: [{ name: 'C' }] }), ORIGIN)).url);
    const before = (await env.DB.prepare('SELECT html FROM sites WHERE id = ?').bind(`shop-${id}`).first()).html;
    const r = await detach(env, 'ada', id);
    expect(await r.json()).toEqual({ ok: true, source: 'preview', changed: false, grant: false, store: null });
    expect((await env.DB.prepare('SELECT html FROM sites WHERE id = ?').bind(`shop-${id}`).first()).html).toBe(before);
    // a shop on the older granted-store path (spec.store, source thor)
    const granted = cleanShop({ name: 'Granted', collections: [{ name: 'C' }], source: 'thor', store: { slug: 'acme', storeId: 'st_9' } }, 60000, { trusted: true });
    expect(granted.source).toBe('thor');
    await env.DB.prepare('UPDATE sites SET html = ? WHERE id = ?').bind(JSON.stringify(granted), `shop-${id}`).run();
    const g = await detach(env, 'ada', id);
    expect(await g.json()).toEqual({ ok: true, source: 'thor', changed: false, grant: true, store: null });
    expect(await rowOf(env, id)).toEqual(granted);
    // attach on top, then detach: the public store goes, the grant and thor stay
    expect((await attach(env, 'ada', id, STORE)).status).toBe(200);
    const d = await detach(env, 'ada', id);
    expect(await d.json()).toEqual({ ok: true, source: 'thor', changed: true, grant: true, store: null });
    const spec = await rowOf(env, id);
    expect(spec.publicStore).toBeUndefined();
    expect(spec.store).toEqual(granted.store);
    expect(spec.source).toBe('thor');
  });
  test('status reads what is attached, writes nothing, is owner-only and does not use up the daily attaches', async () => {
    const { env, id } = await liveShop();
    const status = async (login, shop) => handle(new Request(`${ORIGIN}/api/shop-store`, { method: 'POST', headers: { cookie: await cookieOf(env, login), origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ shop, status: true }) }), env, {});
    const before = (await env.DB.prepare('SELECT html FROM sites WHERE id = ?').bind(`shop-${id}`).first()).html;
    for (let i = 0; i < 30; i++) expect((await status('ada', id)).status).toBe(200);
    expect(await (await status('ada', id)).json()).toEqual({ ok: true, source: 'thor', changed: false, grant: false, store: { slug: 'hearth-demo', country: 'DE', currency: 'EUR' } });
    expect((await env.DB.prepare('SELECT html FROM sites WHERE id = ?').bind(`shop-${id}`).first()).html).toBe(before);
    expect((await status('eve', id)).status).toBe(404);
    expect((await status('ada', 'nothex')).status).toBe(400);
    expect((await detach(env, 'ada', id)).status).toBe(200);
  });
  test('only the owner may detach; a store: null alone is not a detach; anonymous gets 403', async () => {
    const { env, id } = await liveShop();
    expect((await detach(env, 'eve', id)).status).toBe(404);
    expect((await attach(env, 'ada', id, null)).status).toBe(400);
    expect((await rowOf(env, id)).publicStore).toEqual(STORE);
    expect((await detach(env, 'anon-0123456789abcdef', id)).status).toBe(403);
    expect((await detach(env, 'ada', 'nothex')).status).toBe(400);
    expect((await rowOf(env, id)).publicStore).toEqual(STORE);
  });
  test('detach counts against the same daily quota as attach', async () => {
    const { env, id } = await liveShop();
    let last = 0;
    for (let i = 0; i < 25 && last !== 429; i++) last = (await detach(env, 'ada', id)).status;
    expect(last).toBe(429);
  });
});

describe('publicThorSource', () => {
  test('refuses a bad store or slug without calling out, and allows only its own documents', async () => {
    for (const slug of ['a/../b', 'Evil', 'x.y', 'a@b']) {
      const f = thorFake();
      const s = publicThorSource({ fetchImpl: f.fetchImpl, store: { ...STORE, slug } });
      expect((await s.products({})).error).toBeTruthy();
      expect((await s.cartCreate()).error).toBeTruthy();
      expect(f.calls.length).toBe(0);
    }
    const f = thorFake();
    const s = publicThorSource({ fetchImpl: f.fetchImpl, store: STORE });
    expect((await s.call('Evil', {})).error).toMatch(/not allowed/);
    expect((await s.product('a\nb')).error).toBeTruthy();
    expect((await s.cartAddLine({ cartId: 'c', variantId: 'v', quantity: 0 })).error).toBeTruthy();
    expect(f.calls.length).toBe(0);
  });
  test('an unavailable or unpriced variant is not purchasable', async () => {
    const fetchImpl = async () => Response.json({ data: { products: { nodes: [{ ...product, variants: undefined, heroVariant: { ...variant, availability: { availableForSale: false } } }, { ...product, variants: undefined, id: 'p2', slug: 'b', heroVariant: { ...variant, price: null } }], pageInfo: {} } } });
    const r = await publicThorSource({ fetchImpl, store: STORE }).products({});
    expect(r.products[0].variants[0].available).toBe(false);
    expect(r.products[1].variants[0].available).toBe(false);
    expect(r.products[1].priceText).toBe('');
  });
});

describe('review fixes', () => {
  const src = (fetchImpl) => publicThorSource({ fetchImpl, store: STORE });
  const j = (data) => async () => Response.json(data);

  test('the cart badge counts cart.count when a public cart has no lines', () => {
    const store = new Map([['flisk-shop:abc:DE-EUR:last', JSON.stringify({ id: 'c', lines: [], count: 3 })]]);
    const el = { textContent: '' };
    const root = { getAttribute: (k) => ({ 'data-shop': 'abc', 'data-market': 'DE-EUR', 'data-live': '1' })[k] };
    const document = { getElementById: (i) => (i === 'shop-root' ? root : i === 'cart-count' ? el : null), addEventListener() {}, createElement: () => ({ appendChild() {} }) };
    const window = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } };
    new Function('document', 'window', 'fetch', cartScript())(document, window, async () => ({}));
    expect(el.textContent).toBe('3');
  });
  test('pagination: the after cursor is sent, hasNext and endCursor come back, a bad cursor is refused', async () => {
    const f = thorFake();
    const r = await src(f.fetchImpl).products({ after: 'abc123' });
    expect(f.calls[0].body.variables.after).toBe('abc123');
    expect(r.pageInfo).toEqual({ hasNext: true, endCursor: 'cur1' });
    expect((await src(f.fetchImpl).products({ after: 'bad\ncursor' })).error).toBeTruthy();
    expect(f.calls.length).toBe(1);
  });
  test('a collection is matched to a Thor category by name and sent as category_id; product detail sends the id and context', async () => {
    const f = thorFake();
    const r = await src(f.fetchImpl).products({ collection: 'candles', spec: [{ name: 'Candles', slug: 'candles' }] });
    expect(r.products).toHaveLength(1);
    expect(f.calls[1].body.variables.query).toBe('category_id:"c1"');
    expect((await src(f.fetchImpl).products({ collection: 'nope', spec: [{ name: 'Nope', slug: 'nope' }] })).note).toMatch(/No category/);
    expect((await src(f.fetchImpl).product('p1')).product.handle).toBe('p1');
    expect(f.calls.at(-1).body.variables).toEqual({ id: 'p1', storeId: 'st_1', priceChannelId: 'pc_1', priceCurrency: 'EUR', priceCountry: 'DE' });
  });
  test('failure modes: redirect, throw, 500, big body, big content-length, bad JSON, non-auth GraphQL error', async () => {
    expect((await src(async () => new Response('', { status: 302 })).products({})).error).toMatch(/redirect/);
    expect((await src(async () => { throw new Error('x'); }).products({})).error).toMatch(/did not answer/);
    expect((await src(async () => new Response('x', { status: 500 })).products({})).error).toMatch(/500/);
    expect((await src(async () => new Response('x'.repeat(600 * 1024))).products({})).error).toMatch(/too large/);
    expect((await src(async () => new Response('{}', { headers: { 'content-length': String(600 * 1024) } })).products({})).error).toMatch(/too large/);
    expect((await src(async () => new Response('not json')).products({})).error).toMatch(/could not be read/);
    const r = await src(j({ errors: [{ message: 'Field boom' }] })).products({});
    expect(r.error).toMatch(/could not resolve/);
    expect(JSON.stringify(r)).not.toContain('boom');
    expect(r.protected).toBeUndefined();
  });
  test('the request headers are exactly the fixed three, values included, on every path', async () => {
    const f = thorFake();
    const s = src(f.fetchImpl);
    await s.products({}); await s.product('a'); await s.cartCreate(); await s.cartAddLine({ cartId: 'c', variantId: 'v', quantity: 1 });
    expect(f.calls.length).toBe(4);
    for (const c of f.calls) {
      expect(c.url).toBe('https://api.thorcommerce.io/hearth-demo/storefront/graphql');
      expect(c.init.headers).toEqual({ 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'flisk-chat-shop' });
    }
  });
  test('checkout is only Thor hosted: foreign host, lookalike and userinfo are dropped', () => {
    expect(thorCheckoutUrl('https://checkout.thorcommerce.io/c/1')).toContain('thorcommerce.io');
    expect(thorCheckoutUrl('https://thorcommerce.io/c')).toBeTruthy();
    for (const u of ['https://evil.test/c', 'https://thorcommerce.io.evil.test/c', 'https://evilthorcommerce.io/c', 'https://u:p@checkout.thorcommerce.io/c', 'https://a@checkout.thorcommerce.io/c', 'http://checkout.thorcommerce.io/c', 'javascript:1']) expect(thorCheckoutUrl(u)).toBe('');
  });
  test('a foreign checkoutUrl from upstream gives a cart with no Checkout link', async () => {
    const out = await src(j({ data: { cartCreate: { cart: { id: 'c1', checkoutUrl: 'https://evil.test/pay', total: money(0) }, errors: [] } } })).cartCreate();
    expect(out.cart.checkoutUrl).toBe('');
  });
  test('the protected banner shows only the notice, not the contradictory connect promise', async () => {
    const { env, id } = await liveShop();
    const html = await (await get(env, `/shop/${id}`, thorFake('401'))).text();
    expect(html).toContain(PROTECTED_NOTICE);
    expect(html).not.toContain('appear once your store is connected');
    expect(html).not.toContain('Not connected to a Thor store');
  });
  test('attaching a store needs GitHub sign-in: an anonymous session gets 403 and nothing is stored', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'anon-0123456789abcdef', cleanShop({ name: 'Hearth' }), ORIGIN)).url);
    expect((await attach(env, 'anon-0123456789abcdef', id, STORE)).status).toBe(403);
    const row = await env.DB.prepare('SELECT html FROM sites WHERE id = ?').bind(`shop-${id}`).first();
    expect(JSON.parse(row.html).publicStore).toBeUndefined();
  });
  test('attaching a store is rate limited per owner', async () => {
    const env = mkEnv();
    const id = idOf((await publishShop(env, 'ada', cleanShop({ name: 'Hearth' }), ORIGIN)).url);
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await attach(env, 'ada', id, STORE)).status;
    expect(last).toBe(429);
  });
});

// The "ask first" flow: chat asks about a Thor store before building; the answer creates the shop in one step (POST /api/shop-create).
describe('ask first: create the shop, already attached or as a preview', () => {
  const create = async (env, login, body, extra = {}) => handle(new Request(`${ORIGIN}/api/shop-create`, { method: 'POST', headers: { cookie: await cookieOf(env, login), origin: ORIGIN, 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) }), env, {});
  const SPEC = { name: 'Hearth', collections: [{ name: 'Candles' }] };
  const stored = async (env, url) => JSON.parse((await env.DB.prepare('SELECT * FROM sites WHERE id = ?').bind(`shop-${idOf(url)}`).first()).html);

  test('connect now: one call makes the shop already attached, so the first visit shows Thor products (no preview step)', async () => {
    const env = mkEnv();
    const r = await create(env, 'ada', { spec: SPEC, store: STORE });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.source).toBe('thor');
    expect(await stored(env, j.url)).toMatchObject({ name: 'Hearth', source: 'thor', publicStore: STORE });
    const f = thorFake();
    const html = await (await get(env, `/shop/${idOf(j.url)}`, f)).text();
    expect(html).toContain('Wax Candle');
    expect(html).toContain('€20.00');
    expect(html).not.toContain('Preview.');
    expect(f.calls.every((c) => c.url === 'https://api.thorcommerce.io/hearth-demo/storefront/graphql')).toBe(true);
  });
  test('make a preview: no store sent, so the shop is a preview with no prices', async () => {
    const env = mkEnv();
    const j = await (await create(env, 'ada', { spec: SPEC })).json();
    expect(j.source).toBe('preview');
    const row = await stored(env, j.url);
    expect(row.publicStore).toBeUndefined();
    const html = await (await get(env, `/shop/${idOf(j.url)}`, thorFake())).text();
    expect(html).not.toContain('€');
  });
  test('the page cannot smuggle a store, source, price or token through the spec', async () => {
    const env = mkEnv();
    const j = await (await create(env, 'ada', { spec: { ...SPEC, source: 'thor', store: { slug: 'x', storeId: 'y' }, publicStore: STORE, price: '$5', token: 'secret-abc' } })).json();
    const row = await stored(env, j.url);
    expect(row.source).toBe('preview');
    expect(row.store).toBeUndefined();
    expect(row.publicStore).toBeUndefined();
    expect(JSON.stringify(row)).not.toMatch(/secret-abc|\$5/);
  });
  test('bad ids, no name and a non-object are 400 and nothing is stored', async () => {
    const env = mkEnv();
    for (const body of [{ spec: SPEC, store: { ...STORE, slug: 'Evil/..' } }, { spec: SPEC, store: { ...STORE, country: 'DEU' } }, { spec: SPEC, store: 'st_1' }, { spec: { tagline: 'x' } }, { store: STORE }, { spec: 'Hearth' }]) {
      expect((await create(env, 'ada', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await env.DB.prepare("SELECT * FROM sites WHERE id LIKE 'shop-%'").all()).results ?? []).toHaveLength(0);
  });
  test('a guest may make a preview but connecting a store needs GitHub sign-in (403, nothing stored)', async () => {
    const env = mkEnv();
    const guest = 'anon-0123456789abcdef';
    expect((await create(env, guest, { spec: SPEC, store: STORE })).status).toBe(403);
    expect((await env.DB.prepare("SELECT * FROM sites WHERE id LIKE 'shop-%'").all()).results ?? []).toHaveLength(0);
    expect((await create(env, guest, { spec: SPEC })).status).toBe(200);
  });
  test('needs a session and the same origin', async () => {
    const env = mkEnv();
    const noSession = await handle(new Request(`${ORIGIN}/api/shop-create`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ spec: SPEC }) }), env, {});
    expect(noSession.status).toBe(401);
    expect((await create(env, 'ada', { spec: SPEC }, { origin: 'https://evil.test' })).status).toBe(403);
  });
  test('only attaching a store counts toward the daily limit of store attaches; previews never use it up', async () => {
    const env = mkEnv();
    for (let i = 0; i < 25; i++) expect((await create(env, 'ada', { spec: SPEC })).status).toBe(200);
    let last = 200;
    for (let i = 0; i < 21 && last === 200; i++) last = (await create(env, 'ada', { spec: SPEC, store: STORE })).status;
    expect(last).toBe(429);
    expect((await create(env, 'ada', { spec: SPEC })).status).toBe(200);
  });
  test('no token field exists anywhere in the ask-first flow', () => {
    const src = ['../web/src/shop-store.js', '../web/src/ShopStore.jsx', '../src/shop-route.js'].map((p) => readFileSync(new URL(p, import.meta.url), 'utf8')).join('\n');
    expect(src).not.toMatch(/type="password"|storefront-token|X-Thor-Storefront-Token\s*[:=]/i);
  });
});
