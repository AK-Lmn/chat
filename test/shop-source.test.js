// The Thor source against a fake fetch: what it asks, what it passes on, and what it refuses.
import { describe, expect, test } from 'bun:test';
import { MAX_PAGE_ITEMS, moneyText, OPERATIONS, previewSource, thorSource } from '../src/shop-source.js';
import { CAPABILITIES } from '../src/capabilities.generated.js';

const GRANT = 'grant_SECRET_value_123';
const money = (c, cur = 'EUR') => ({ centAmount: c, currencyCode: cur, fractionDigits: 2 });
const variant = (id, c = 1250) => ({ id, name: `Var ${id}`, sku: 'SKU-HIDDEN', image: { src: 'https://img.test/a.png', altText: 'alt' }, price: { value: money(c) }, availability: { availableForSale: true, availableQuantity: 4 } });
const product = (id) => ({ id, name: `Product ${id}`, slug: `p-${id}`, description: 'Nice', heroVariant: variant(`${id}v`), variants: { nodes: [variant(`${id}v`), variant(`${id}w`, 999)] }, categories: { nodes: [{ id: 'c1', name: 'Candles' }] } });
const cart = (over = {}) => ({ id: 'cart1', currency: 'EUR', checkoutUrl: 'https://checkout.thorcommerce.io/c/cart1?x=1', total: money(2500), subtotal: money(2300), lineItems: { nodes: [{ id: 'l1', productName: 'Product 1', variantName: 'Var', quantity: 2, total: money(2500), unitPrice: { value: money(1250) }, variant: { image: { src: 'https://img.test/a.png' } } }] }, ...over });

function fake(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    return handler(body, init);
  };
  return { fetchImpl, calls };
}
const ok = (data, extra = {}) => new Response(JSON.stringify({ data, ...extra }));
const conn = { base: 'https://login.test/commerce', grant: GRANT, store: { market: 'eu' } };
const src = (f) => thorSource({ fetchImpl: f.fetchImpl, conn });

describe('thorSource', () => {
  test('the operations are exactly the ones the connector file lists', () => {
    const listed = CAPABILITIES.find((m) => m.service === 'commerce').capabilities.filter((c) => c.graphql).map((c) => c.input.operation).sort();
    expect([...OPERATIONS].sort()).toEqual(listed);
  });
  test('reads a product grid: Thor prices as text, next cursor, only https pictures', async () => {
    const f = fake((b) => ok({ products: { nodes: [{ ...product('1'), heroVariant: { ...variant('1v'), image: { src: 'http://img.test/insecure.png' } } }, product('2')], pageInfo: { hasNextPage: true, endCursor: 'cur1' } }, categories: { nodes: [] } }));
    const r = await src(f).products({});
    expect(f.calls[0].url).toBe('https://login.test/commerce/storefront/graphql');
    expect(f.calls[0].body).toEqual({ operation: 'ProductGrid', variables: {}, marketId: 'eu' });
    expect(f.calls[0].init.headers.authorization).toBe(`Bearer ${GRANT}`);
    expect(r.products.map((p) => p.priceText)).toEqual(['€12.50', '€12.50']);
    expect(r.products[0].image).toBe('');
    expect(r.products[1].image).toBe('https://img.test/a.png');
    expect(r.pageInfo).toEqual({ hasNext: true, endCursor: 'cur1' });
    expect(JSON.stringify(r)).not.toContain('SKU-HIDDEN');
  });
  test('bounds one page', async () => {
    const f = fake(() => ok({ products: { nodes: Array.from({ length: 80 }, (_, i) => product(String(i))), pageInfo: { hasNextPage: false } } }));
    expect((await src(f).products({})).products).toHaveLength(MAX_PAGE_ITEMS);
  });
  test('a collection is a category matched by name, and the after cursor is passed', async () => {
    const f = fake((b) => (b.variables.categoryId ? ok({ products: { nodes: [product('1')], pageInfo: { hasNextPage: false } } }) : ok({ products: { nodes: [] }, categories: { nodes: [{ id: 'c9', name: 'candles' }] } })));
    const r = await src(f).products({ collection: 'candles', after: 'abc', spec: [{ name: 'Candles', slug: 'candles' }] });
    expect(f.calls[1].body.variables).toEqual({ categoryId: 'c9', after: 'abc' });
    expect(r.products).toHaveLength(1);
    const none = await src(fake(() => ok({ products: { nodes: [] }, categories: { nodes: [] } }))).products({ collection: 'candles', spec: [{ name: 'Candles', slug: 'candles' }] });
    expect(none.products).toEqual([]);
    expect(none.note).toMatch(/No category/);
  });
  test('search goes to the BFF as plain text: the BFF quotes it (thor-bff app.ts), so it is never quoted twice', async () => {
    const f = fake(() => ok({ products: { nodes: [] } }));
    await src(f).call('ProductGrid', { search: 'big "mug"' });
    expect(f.calls[0].body.variables.search).toBe('big "mug"');
  });
  test('the cart and checkoutUrl pass through as Thor sent them', async () => {
    const f = fake((b) => ok(b.operation === 'CartCreate' ? { cartCreate: { cart: cart({ lineItems: { nodes: [] } }), errors: null } } : { cartLineItemsAdd: { cart: cart(), errors: null } }));
    const s = src(f);
    const made = await s.cartCreate();
    expect(made.cart.id).toBe('cart1');
    const added = await s.cartAddLine({ cartId: 'cart1', variantId: '1v', quantity: 2 });
    expect(f.calls[1].body).toEqual({ operation: 'CartAddLine', variables: { cartId: 'cart1', variantId: '1v', quantity: 2 }, marketId: 'eu' });
    expect(added.cart.checkoutUrl).toBe('https://checkout.thorcommerce.io/c/cart1?x=1');
    expect(added.cart.totalText).toBe('€25.00');
    expect(added.cart.subtotalText).toBe('€23.00');
    expect(added.cart.lines[0]).toMatchObject({ quantity: 2, totalText: '€25.00', unitPriceText: '€12.50' });
  });
  test('a checkoutUrl that is not https, and a picture that is not https, are dropped', async () => {
    for (const url of ['javascript:alert(1)', 'http://pay.test/x', 'data:text/html,x', 'ftp://x/y', '//evil/x', '']) {
      const f = fake(() => ok({ cartCreate: { cart: cart({ checkoutUrl: url }), errors: null } }));
      expect((await src(f).cartCreate()).cart.checkoutUrl).toBe('');
    }
    const dev = thorSource({ fetchImpl: fake(() => ok({ cartCreate: { cart: cart({ checkoutUrl: 'http://localhost/c' }) } })).fetchImpl, conn: { ...conn, allowHttp: true } });
    expect((await dev.cartCreate()).cart.checkoutUrl).toBe('http://localhost/c');
  });
  test('an operation that is not allowed is refused and nothing is sent', async () => {
    const f = fake(() => ok({}));
    const s = src(f);
    for (const op of ['CartCheckout', 'OrderCreate', 'Pay', 'cartCreate', '', 'ProductGrid ', undefined]) expect(await s.call(op, {})).toEqual({ error: 'That store action is not allowed.' });
    expect(f.calls).toHaveLength(0);
  });
  test('variables are validated: quantity, ids, cursor, search length', async () => {
    const f = fake(() => ok({}));
    const s = src(f);
    for (const q of [0, -1, 10001, 1.5, '2', NaN, null]) expect(await s.cartAddLine({ cartId: 'c', variantId: 'v', quantity: q })).toEqual({ error: 'That request is not valid.' });
    expect(await s.cartAddLine({ cartId: 'c\nd', variantId: 'v', quantity: 1 })).toEqual({ error: 'That request is not valid.' });
    expect(await s.cartAddLine({ cartId: 'c', variantId: '', quantity: 1 })).toEqual({ error: 'That request is not valid.' });
    expect(await s.call('ProductGrid', { search: 'x'.repeat(201) })).toEqual({ error: 'That request is not valid.' });
    expect(await s.call('ProductGrid', { after: 'a\tb' })).toEqual({ error: 'That request is not valid.' });
    expect(await s.product('a\u0000b')).toEqual({ error: 'That request is not valid.' });
    expect(f.calls).toHaveLength(0);
    expect((await s.cartAddLine({ cartId: 'c', variantId: 'v', quantity: 10000 })).error).not.toBe('That request is not valid.');
  });
  test('a timeout, a redirect, a big answer and an error body each end as one short message', async () => {
    const withTimeout = thorSource({ fetchImpl: async () => { throw new DOMException('timed out', 'TimeoutError'); }, conn });
    expect((await withTimeout.products({})).error).toMatch(/did not answer/);
    const redirect = thorSource({ fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://evil.test' } }), conn });
    expect((await redirect.products({})).error).toMatch(/redirect/);
    const f = fake(() => new Response('x'.repeat(600 * 1024)));
    expect((await src(f).products({})).error).toMatch(/too large/);
    const big = thorSource({ fetchImpl: async () => new Response('{}', { headers: { 'content-length': '999999999' } }), conn });
    expect((await big.products({})).error).toMatch(/too large/);
    const errs = fake(() => new Response(JSON.stringify({ errors: [{ message: `bad ${GRANT} ${'y'.repeat(500)}`, extensions: { stack: 'trace', token: GRANT } }, { message: 'second' }] })));
    const e = await src(errs).products({});
    expect(e.error.length).toBeLessThanOrEqual(120);
    expect(JSON.stringify(e)).not.toContain(GRANT);
    expect(JSON.stringify(e)).not.toContain('trace');
    expect((await src(fake(() => new Response('nope', { status: 500 }))).products({})).error).toMatch(/500/);
    expect((await src(fake(() => new Response('{}', { status: 401 }))).products({})).error).toMatch(/refused/);
  });
  test('the request carries a timeout and refuses redirects', async () => {
    const f = fake(() => ok({ products: { nodes: [] } }));
    await src(f).products({});
    expect(f.calls[0].init.redirect).toBe('manual');
    expect(f.calls[0].init.signal).toBeDefined();
  });
  test('no token or secret string appears in any output', async () => {
    const f = fake((b) => ok({ products: { nodes: [product('1')], pageInfo: {} }, product: product('1'), cartCreate: { cart: cart() }, cartLineItemsAdd: { cart: cart() } }, { extensions: { token: GRANT } }));
    const s = src(f);
    const all = [await s.products({}), await s.product('1'), await s.cartCreate(), await s.cartAddLine({ cartId: 'c', variantId: 'v', quantity: 1 }), await s.price('1')];
    expect(JSON.stringify(all)).not.toContain(GRANT);
    expect(JSON.stringify(all)).not.toMatch(/extensions|authorization/i);
  });
  test('without a grant or over http it answers not connected and sends nothing', async () => {
    for (const c of [undefined, { base: 'https://login.test/commerce' }, { base: 'http://login.test/commerce', grant: GRANT }, { grant: GRANT }]) {
      const f = fake(() => ok({}));
      const r = await thorSource({ fetchImpl: f.fetchImpl, conn: c }).products({});
      expect(r.error).toMatch(/not connected/);
      expect(f.calls).toHaveLength(0);
    }
  });
  test('a mutation error from Thor becomes one short message', async () => {
    const f = fake(() => ok({ cartLineItemsAdd: { cart: null, errors: [{ message: 'Out of stock' }] } }));
    expect(await src(f).cartAddLine({ cartId: 'c', variantId: 'v', quantity: 1 })).toEqual({ error: 'Out of stock' });
  });
});

describe('moneyText', () => {
  test('writes Thor\'s number down and never computes with it', () => {
    expect(moneyText(money(1250))).toBe('€12.50');
    expect(moneyText({ centAmount: 500, currencyCode: 'JPY', fractionDigits: 0 })).toMatch(/500/);
    expect(moneyText({ centAmount: 100, currencyCode: 'ZZZZ!', fractionDigits: 2 })).toMatch(/1\.00/);
    expect(moneyText(null)).toBe('');
    expect(moneyText({ centAmount: 1.5, currencyCode: 'EUR' })).toBe('');
  });
});

describe('previewSource', () => {
  const spec = { collections: [{ name: 'Candles', slug: 'candles', blurb: '' }] };
  test('has names only: no price, and no cart', async () => {
    const p = previewSource(spec);
    expect(p.live).toBe(false);
    const r = await p.products({ collection: 'candles' });
    expect(r.products.length).toBeGreaterThan(0);
    for (const x of r.products) { expect(x.priceText).toBe(''); expect(x.image).toBe(''); expect(x.name).toContain('Candles'); }
    expect((await p.product('preview-2')).product.variants).toEqual([]);
    expect((await p.product('real-1')).error).toBeDefined();
    expect((await p.cartCreate()).error).toMatch(/off in preview/);
    expect((await p.cartAddLine({})).error).toMatch(/off in preview/);
  });
});
