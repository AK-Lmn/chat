import { describe, expect, it } from 'bun:test';
import { parseCommerceCommand } from 'flisk-connectors/client/commerce.js';
import { runConnector } from '../src/connectors.js';
import catalog from '../plugins/catalog.json';

describe('parseCommerceCommand', () => {
  it('parses every voice phrase the catalog lists for commerce', () => {
    const c = catalog.plugins.find((p) => p.id === 'commerce');
    for (const v of c.voice) expect(parseCommerceCommand(v)?.cmd).toBe('products');
  });
  it('parses the three read-only commands', () => {
    expect(parseCommerceCommand('show shop products')).toEqual({ cmd: 'products' });
    expect(parseCommerceCommand('List shop collections')).toEqual({ cmd: 'collections' });
    expect(parseCommerceCommand('open product gid:p-1')).toEqual({ cmd: 'get-product', handle: 'gid:p-1' });
    expect(parseCommerceCommand('Please show shop products!')).toEqual({ cmd: 'products' });
    expect(parseCommerceCommand('could you open product candle-1.')).toEqual({ cmd: 'get-product', handle: 'candle-1' });
  });
  it('ignores questions, code requests and anything that could write', () => {
    for (const t of ['how do I show shop products', 'build me a shop', 'show shop', 'show shop products and prices', 'open product', 'open product a b', 'open product ../../x', 'open product a/b', 'buy shop products', 'checkout', 'pay for product 1', 'create order', '', 'show shop products '.repeat(10)]) expect(parseCommerceCommand(t)).toBeNull();
  });
  it('has no command that pays, orders or adds to a cart', () => {
    for (const t of ['add product 1 to cart', 'order product 1', 'pay now']) expect(parseCommerceCommand(t)).toBeNull();
  });
});

describe('the commerce connector', () => {
  const GRANT = 'grant_SECRET_value_123';
  const conn = { base: 'https://login.test/commerce', grant: GRANT, store: {}, shopUrl: 'https://chat.test/shop/0123456789abcdef' };
  const money = (c) => ({ centAmount: c, currencyCode: 'EUR', fractionDigits: 2 });
  const v = { id: 'v1', name: 'Small <b>', price: { value: money(1250) }, availability: { availableForSale: true } };
  const p = { id: 'p1', name: 'Wax *Candle* [x](https://evil.test)', description: 'Nice <script>', heroVariant: v, variants: { nodes: [v] }, categories: { nodes: [{ id: 'c1', name: 'Candles' }] } };
  const fetchImpl = async (url, init) => {
    const b = JSON.parse(init.body);
    if (b.operation === 'ProductGrid') return Response.json({ data: { products: { nodes: [p], pageInfo: { hasNextPage: true, endCursor: 'c' } } } });
    if (b.operation === 'ProductDetail') return Response.json({ data: { product: b.variables.id === 'p1' ? p : null } });
    return Response.json({ errors: [{ message: 'no' }] });
  };
  it('says not connected, and sends nothing, without a connection', async () => {
    let called = 0;
    for (const cmd of ['products', 'collections', 'get-product']) {
      const r = await runConnector({ id: 'commerce', cmd, handle: 'p1' }, { env: {}, login: 'ada', fetchImpl: async () => (called++, new Response('{}')) });
      expect(r.ok).toBe(false);
      expect(r.text).toMatch(/No Thor store is connected/);
      expect(r.text).toContain('docs/shop.md');
    }
    expect(called).toBe(0);
  });
  it('lists products with Thor prices, escaped, linking to the shop', async () => {
    const r = await runConnector({ id: 'commerce', cmd: 'products' }, { env: {}, login: 'ada', fetchImpl, commerce: conn });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('€12.50');
    expect(r.text).toContain('Wax \\*Candle\\* \\[x\\](https://evil.test)');
    expect(r.text).toContain('(https://chat.test/shop/0123456789abcdef/products/p1)');
    expect(r.text).toContain('more');
    expect(r.text).not.toContain(GRANT);
  });
  it('lists collections and opens one product, and a missing one fails plainly', async () => {
    const c = await runConnector({ id: 'commerce', cmd: 'collections' }, { env: {}, login: 'ada', fetchImpl, commerce: conn });
    expect(c.text).toContain('- Candles');
    const one = await runConnector({ id: 'commerce', cmd: 'get-product', handle: 'p1' }, { env: {}, login: 'ada', fetchImpl, commerce: conn });
    expect(one.text).toContain('Small <b>'.replace(/[<>]/g, (x) => '\\' + x));
    expect(one.text).not.toContain('<script>');
    const gone = await runConnector({ id: 'commerce', cmd: 'get-product', handle: 'nope' }, { env: {}, login: 'ada', fetchImpl, commerce: conn });
    expect(gone.ok).toBe(false);
  });
  it('is read only: an unknown command does nothing', async () => {
    const r = await runConnector({ id: 'commerce', cmd: 'pay' }, { env: {}, login: 'ada', fetchImpl, commerce: conn });
    expect(r.ok).toBe(false);
  });
});
