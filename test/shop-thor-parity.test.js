// Parity with the reference Thor storefront, flisk-sh/flisk-thor-storefront (commit a3cb11bd241e2cf8bb9cfa92707ae249a6510ae0).
// The five documents under test/fixtures/flisk-thor-storefront/ are copied byte for byte from that repository (see SOURCE.md there).
// Nothing here talks to Thor: a fake fetch records what chat sends and answers with a hand-made answer of the documents' shape.
// The expected request bodies below are written out by hand from the reference's thor-bff src/app.ts, not computed by the code under test.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { cleanPublicStore, cleanShop } from '../src/shop.js';
import { MAX_RESPONSE_BYTES, PROTECTED_NOTICE, PUBLIC_DOCUMENTS, THOR_TOKEN_HEADER, moneyText, publicThorSource, readCapped, storefrontHeaders, thorPreflight, thorSource, thorVariables } from '../src/shop-source.js';
import { THOR_DOCUMENTS, THOR_REFERENCE } from '../src/thor-documents.js';

const FIX = new URL('./fixtures/flisk-thor-storefront/', import.meta.url);
const doc = (n) => readFileSync(new URL(`${n}.graphql`, FIX), 'utf8');
const ANSWERS = JSON.parse(readFileSync(new URL('answers.json', FIX), 'utf8'));
const OPS = ['ProductGrid', 'ProductDetail', 'ProductPrice', 'CartCreate', 'CartAddLine'];
const STORE = { slug: 'acme', storeId: 'store_1', priceChannelId: 'chan_1', country: 'NL', currency: 'EUR' };
const URL_ = 'https://api.thorcommerce.io/acme/storefront/graphql';

function fake(answer) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), init, body });
    const a = typeof answer === 'function' ? answer(body) : answer;
    return a instanceof Response ? a : Response.json(a);
  };
  return { calls, fetchImpl };
}
const byOp = (body) => ANSWERS[body.operationName] ?? { data: {} };
const src = (f, extra = {}) => publicThorSource({ fetchImpl: f.fetchImpl, store: STORE, ...extra });

describe('the documents', () => {
  test('are the reference documents, byte for byte', () => {
    expect(THOR_REFERENCE).toEqual({ repo: 'flisk-sh/flisk-thor-storefront', commit: 'a3cb11bd241e2cf8bb9cfa92707ae249a6510ae0' });
    expect(Object.keys(THOR_DOCUMENTS)).toEqual(OPS);
    for (const n of OPS) {
      expect(THOR_DOCUMENTS[n]).toBe(doc(n));
      expect(PUBLIC_DOCUMENTS[n]).toBe(doc(n));
    }
  });
  test('declare the reference variable names and types', () => {
    const vars = (n) => /\(([^)]*)\)/.exec(doc(n))[1].split(',').map((x) => x.trim());
    const ctx = ['$storeId:ID!', '$priceChannelId:ID!', '$priceCountry:String!', '$priceCurrency:String!'];
    expect(vars('ProductGrid')).toEqual([...ctx, '$query:String', '$after:String']);
    expect(vars('ProductDetail')).toEqual([...ctx, '$id:ID!']);
    expect(vars('ProductPrice')).toEqual([...ctx, '$id:ID!']);
    expect(vars('CartCreate')).toEqual(['$input:CartCreateInput!']);
    expect(vars('CartAddLine')).toEqual(['$input:CartLineItemsAddInput!']);
  });
  test('the fixtures hold no secret-looking value', () => {
    for (const n of OPS) expect(doc(n)).not.toMatch(/token|secret|api[-_]?key|bearer/i);
  });
});

describe('what chat sends', () => {
  const ctx = { storeId: 'store_1', priceChannelId: 'chan_1', priceCountry: 'NL', priceCurrency: 'EUR' };

  test('ProductGrid: first page, the reference body, variables and headers (anonymous)', async () => {
    const f = fake(byOp);
    await src(f).products({});
    expect(f.calls).toHaveLength(1);
    const c = f.calls[0];
    expect(c.url).toBe(URL_);
    expect(c.init.method).toBe('POST');
    expect(c.init.headers).toEqual({ 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'flisk-chat-shop' });
    expect(c.body).toEqual({ query: doc('ProductGrid'), operationName: 'ProductGrid', variables: { ...ctx, query: null, after: null } });
  });
  test('ProductGrid: search and category are the reference query string, joined with AND, quoted with JSON.stringify', async () => {
    const f = fake(byOp);
    const s = src(f);
    await s.products({ search: 'big "mug" \\ x', after: 'cursor_abc' });
    expect(f.calls[0].body.variables).toEqual({ ...ctx, query: '"big \\"mug\\" \\\\ x"', after: 'cursor_abc' });
    // a collection is matched to a category by name first (the grid also answers categories), then filtered by category_id
    await s.products({ collection: 'candles', search: 'wax', spec: [{ name: 'Candles', slug: 'candles' }] });
    expect(f.calls[1].body.variables).toEqual({ ...ctx, query: null, after: null }); // the categories read
    expect(f.calls[2].body.variables).toEqual({ ...ctx, query: '"wax" AND category_id:"cat_1"', after: null });
    expect(thorVariables('ProductGrid', { storeId: 's', priceChannelId: 'c', country: 'NL', currency: 'EUR' }, { categoryId: 'x' }).query).toBe('category_id:"x"');
  });
  test('ProductDetail and ProductPrice: the product id and the price context', async () => {
    const f = fake(() => ({ data: { product: ANSWERS.ProductGrid.data.products.nodes[0] } }));
    const s = src(f);
    await s.product('prod_1');
    await s.price('prod_1');
    expect(f.calls.map((c) => c.body.operationName)).toEqual(['ProductDetail', 'ProductPrice']);
    expect(f.calls[0].body).toEqual({ query: doc('ProductDetail'), operationName: 'ProductDetail', variables: { ...ctx, id: 'prod_1' } });
    expect(f.calls[1].body).toEqual({ query: doc('ProductPrice'), operationName: 'ProductPrice', variables: { ...ctx, id: 'prod_1' } });
  });
  test('CartCreate: the store and market context, no line items; CartAddLine: cart id and one line', async () => {
    const f = fake(byOp);
    const s = src(f);
    await s.cartCreate();
    await s.cartAddLine({ cartId: 'cart_1', variantId: 'var_2', quantity: 2 });
    expect(f.calls[0].body).toEqual({ query: doc('CartCreate'), operationName: 'CartCreate', variables: { input: { storeId: 'store_1', priceChannelId: 'chan_1', currency: 'EUR', countryCode: 'NL' } } });
    expect(f.calls[1].body).toEqual({ query: doc('CartAddLine'), operationName: 'CartAddLine', variables: { input: { cartId: 'cart_1', lineItems: [{ variantId: 'var_2', quantity: 2 }] } } });
  });
  test('quantity is 1 to 10000 whole numbers, as in the reference schema; nothing is sent otherwise', async () => {
    const f = fake(byOp);
    for (const quantity of [0, 10001, 1.5, '2', NaN]) expect((await src(f).cartAddLine({ cartId: 'c', variantId: 'v', quantity })).error).toBeTruthy();
    expect(f.calls).toHaveLength(0);
    expect((await src(f).cartAddLine({ cartId: 'c', variantId: 'v', quantity: 10000 })).error).toBeUndefined();
  });
});

describe('anonymous or protected', () => {
  test('the token header is the reference name, sent only when a token is configured', async () => {
    expect(THOR_TOKEN_HEADER).toBe('x-thor-storefront-token');
    expect(storefrontHeaders('')).toEqual({});
    expect(storefrontHeaders(undefined)).toEqual({});
    expect(storefrontHeaders('fake-token-for-test')).toEqual({ 'x-thor-storefront-token': 'fake-token-for-test' });
    const f = fake(byOp);
    await src(f, { token: 'fake-token-for-test' }).products({});
    expect(f.calls[0].init.headers['x-thor-storefront-token']).toBe('fake-token-for-test');
    expect(f.calls[0].init.headers.authorization).toBeUndefined();
    expect(f.calls[0].body).not.toHaveProperty('token');
    expect(JSON.stringify(f.calls[0].body)).not.toContain('fake-token-for-test');
  });
  test('the shop, as built, never has a token: no header on any call', async () => {
    const f = fake(byOp);
    const s = src(f);
    await s.products({}); await s.product('p'); await s.price('p'); await s.cartCreate(); await s.cartAddLine({ cartId: 'c', variantId: 'v', quantity: 1 });
    expect(f.calls).toHaveLength(5);
    for (const c of f.calls) expect(Object.keys(c.init.headers).join(',')).not.toMatch(/token|authorization|api-key/i);
  });
  test('HTTP 401 or 403 means a protected project: the notice, flagged, and no data. Other statuses are a plain failure', async () => {
    for (const status of [401, 403]) {
      const r = await src(fake(() => new Response('no', { status }))).products({});
      expect(r).toEqual({ error: PROTECTED_NOTICE, protected: true });
    }
    const r = await src(fake(() => new Response('no', { status: 500 }))).products({});
    expect(r.error).toMatch(/500/);
    expect(r.protected).toBeUndefined();
  });
  test('a GraphQL error fails the operation with one fixed sentence (the reference never repeats Thor text); an auth-looking one is protected', async () => {
    const r = await src(fake({ errors: [{ message: 'Something internal and secret-ish', extensions: { code: 'X' } }], data: null })).products({});
    expect(r.error).toMatch(/could not resolve/);
    expect(JSON.stringify(r)).not.toMatch(/internal|secret/);
    const p = await src(fake({ errors: [{ message: 'Not allowed', extensions: { code: 'FORBIDDEN' } }] })).products({});
    expect(p.protected).toBe(true);
  });
  test('data that is not an object is an invalid answer; product: null is a valid answer meaning no such product', async () => {
    for (const bad of [null, [], { data: null }, { data: [] }, { data: 'x' }]) expect((await src(fake(bad)).products({})).error).toMatch(/could not be read/);
    expect((await src(fake({ data: { product: null } })).product('gone')).error).toMatch(/no longer available/);
  });
});

describe('what chat reads from a Thor answer', () => {
  test('products: the hero variant leads, prices are Thor text from centAmount and fractionDigits, availability, categories', async () => {
    const r = await src(fake(byOp)).products({});
    const [candle, unpriced] = r.products;
    expect(candle).toMatchObject({ id: 'prod_1', handle: 'prod_1', name: 'Wax Candle', description: 'Slow light.', image: 'https://img.example/large.jpg', imageAlt: 'A large candle', priceText: '€34.50' });
    expect(candle.variants.map((v) => [v.id, v.priceText, v.available])).toEqual([['var_2', '€34.50', true], ['var_1', '€12.00', false]]);
    expect(candle.categories).toEqual([{ id: 'cat_1', name: 'Candles' }]);
    expect(JSON.stringify(candle)).not.toContain('WC-L'); // sku is not carried to the page
    expect(unpriced.priceText).toBe('');
    expect(unpriced.variants[0].available).toBe(false); // no price: it cannot be bought (reference canAdd)
    expect(r.pageInfo).toEqual({ hasNext: true, endCursor: 'cursor_abc' });
  });
  test('money: fractionDigits decides the decimals, nothing is computed', async () => {
    const node = { id: 'p', name: 'Yen', heroVariant: { id: 'v', name: 'v', price: { value: { centAmount: 1500, currencyCode: 'JPY', fractionDigits: 0 } }, availability: { availableForSale: true, availableQuantity: 1 } }, variants: { nodes: [] } };
    const r = await src(fake({ data: { products: { nodes: [node], pageInfo: { hasNextPage: false, endCursor: null } } } })).products({});
    expect(r.products[0].priceText).toMatch(/1,500/);
    expect(r.products[0].priceText).not.toMatch(/15\.00/);
  });
  test('collections: matched to the categories of the grid answer by name', async () => {
    const c = await src(fake(byOp)).collections([{ name: 'candles', slug: 'candles' }, { name: 'Lamps', slug: 'lamps' }]);
    expect(c.map((x) => x.categoryId)).toEqual(['cat_1', null]);
  });
  test('cart create then add line: Thor total, subtotal, lines, and the https Thor checkoutUrl', async () => {
    const f = fake(byOp);
    const s = src(f);
    const made = await s.cartCreate();
    expect(made.cart).toMatchObject({ id: 'cart_1', currency: 'EUR', checkoutUrl: 'https://checkout.thorcommerce.io/c/cart_1', totalText: '€0.00', lines: [] });
    const added = await s.cartAddLine({ cartId: made.cart.id, variantId: 'var_2', quantity: 2 });
    expect(added.cart).toMatchObject({ totalText: '€69.00', subtotalText: '€69.00', checkoutUrl: 'https://checkout.thorcommerce.io/c/cart_1' });
    expect(added.cart.lines[0]).toMatchObject({ productName: 'Wax Candle', variantName: 'Large', quantity: 2, totalText: '€69.00', unitPriceText: '€34.50', image: 'https://img.example/large.jpg' });
  });
  test('a mutation answering UserError messages is an error, with no cart (reference mutationCart)', async () => {
    const r = await src(fake(ANSWERS.CartAddLineUserError)).cartAddLine({ cartId: 'cart_1', variantId: 'var_1', quantity: 1 });
    expect(r).toEqual({ error: 'Not enough stock.' });
    expect((await src(fake({ data: { cartCreate: { cart: null, errors: null } } })).cartCreate()).error).toBeTruthy();
  });
  test('a checkoutUrl that is not https on Thor is dropped (chat is stricter than the reference, which keeps any http or https link)', async () => {
    for (const checkoutUrl of ['http://checkout.thorcommerce.io/c', 'https://evil.test/c', 'javascript:1', '']) {
      const a = JSON.parse(JSON.stringify(ANSWERS.CartCreate));
      a.data.cartCreate.cart.checkoutUrl = checkoutUrl;
      expect((await src(fake(a)).cartCreate()).cart.checkoutUrl).toBe('');
    }
  });
});

describe('the store check (modelled on the reference thor:preflight)', () => {
  test('answers the reference codes and builds the reference endpoint', () => {
    expect(thorPreflight(STORE)).toMatchObject({ ok: true, endpoint: URL_, ctx: { storeId: 'store_1', priceChannelId: 'chan_1', country: 'NL', currency: 'EUR' } });
    const code = (over) => thorPreflight({ ...STORE, ...over }).code;
    expect(code({ slug: '' })).toBe('THOR_STOREFRONT_URL_REQUIRED');
    expect(code({ slug: 'a/../b' })).toBe('THOR_STOREFRONT_URL_INVALID');
    expect(code({ slug: 'Evil.com#' })).toBe('THOR_STOREFRONT_URL_INVALID');
    expect(code({ storeId: '' })).toBe('THOR_STORE_ID_REQUIRED');
    expect(code({ priceChannelId: undefined })).toBe('THOR_CHANNEL_REQUIRED');
    expect(code({ country: 'nl' })).toBe('THOR_CONTEXT_INVALID');
    expect(code({ currency: 'EURO' })).toBe('THOR_CONTEXT_INVALID');
    expect(thorPreflight(null).ok).toBe(false);
  });
  test('a store that fails the check is never called', async () => {
    const f = fake(byOp);
    const s = publicThorSource({ fetchImpl: f.fetchImpl, store: { ...STORE, country: 'nl' } });
    expect((await s.products({})).error).toBeTruthy();
    expect((await s.cartCreate()).error).toBeTruthy();
    expect(f.calls).toHaveLength(0);
  });
  test('what the owner may attach (cleanPublicStore) and what the check accepts agree', () => {
    const cases = [STORE, { ...STORE, slug: 'x' }, { ...STORE, slug: 'A' }, { ...STORE, slug: 'a.b' }, { ...STORE, country: 'N' }, { ...STORE, currency: 'eur' }, { ...STORE, storeId: 'a b' }, { ...STORE, priceChannelId: '' }, { ...STORE, storeId: 'a/b' }];
    for (const c of cases) {
      // a store the owner may attach must pass the check, or the shop would silently be a preview; and the other way round
      expect(thorPreflight(c).ok, JSON.stringify(c)).toBe(!!cleanPublicStore(c));
    }
  });
});

describe('the model and a visitor cannot change any of this', () => {
  test('model input cannot carry a store, a token, a document or a price', () => {
    const spec = cleanShop({ name: 'S', publicStore: STORE, store: STORE, source: 'thor', token: 'x', query: '{ evil }', price: '1' });
    expect(JSON.stringify(spec)).not.toMatch(/acme|evil|token|"price"/);
    expect(spec.source).toBe('preview');
  });
});

// ---- answers against the documents, edge values, pagination ----
// A tiny GraphQL selection reader: { responseKey: children | null }. Aliases give the response key; inline fragments merge into the parent.
function selectionOf(document) {
  const toks = [...document.matchAll(/\.\.\.|[{}():]|[A-Za-z_$][\w]*/g)].map((m) => m[0]);
  let i = 0;
  const skipParens = () => { let d = 0; do { if (toks[i] === '(') d++; if (toks[i] === ')') d--; i++; } while (d > 0); };
  const sel = () => {
    const out = {};
    i++; // {
    while (toks[i] !== '}') {
      if (toks[i] === '...') { i += 3; Object.assign(out, sel()); continue; } // ... on Type
      let name = toks[i++];
      if (toks[i] === ':') { i++; const real = toks[i++]; name = name || real; }
      if (toks[i] === '(') skipParens();
      out[name] = toks[i] === '{' ? sel() : null;
    }
    i++; // }
    return out;
  };
  while (toks[i] !== '(' && toks[i] !== '{') i++;
  if (toks[i] === '(') skipParens();
  return sel();
}
// Every key of an answer must be selected by the document (a key the document does not select is drift).
function stray(value, selection, path = '') {
  if (Array.isArray(value)) return value.flatMap((v) => stray(v, selection, path));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => {
    if (!(k in selection)) return [`${path}/${k}`];
    return selection[k] ? stray(v, selection[k], `${path}/${k}`) : [];
  });
}

describe('answers.json against the documents', () => {
  test('the selection reader sees aliases, nesting and fragments', () => {
    const g = selectionOf(doc('ProductGrid'));
    expect(Object.keys(g)).toEqual(['products', 'categories']);
    expect(Object.keys(g.products.nodes.heroVariant.availability)).toEqual(['availableForSale', 'availableQuantity']);
    expect(Object.keys(selectionOf(doc('CartAddLine')).cartLineItemsAdd.errors)).toEqual(['__typename', 'message']);
  });
  test('every key of every hand-made answer is selected by its document', () => {
    const top = { ProductGrid: 'ProductGrid', CartCreate: 'CartCreate', CartAddLine: 'CartAddLine', CartAddLineUserError: 'CartAddLine' };
    for (const [name, docName] of Object.entries(top)) {
      expect(stray(ANSWERS[name].data, selectionOf(doc(docName)), name), name).toEqual([]);
    }
  });
  test('the fields chat reads are all selected (a read of an unselected field would be always empty)', () => {
    const g = selectionOf(doc('ProductGrid'));
    for (const k of ['id', 'name', 'description', 'heroVariant', 'variants', 'categories']) expect(g.products.nodes, k).toHaveProperty(k);
    expect(g.products.pageInfo).toHaveProperty('endCursor');
    const c = selectionOf(doc('CartCreate')).cartCreate.cart;
    for (const k of ['id', 'currency', 'checkoutUrl', 'subtotal', 'total', 'lineItems']) expect(c, k).toHaveProperty(k);
  });
});

describe('money: fractionDigits as Thor gave it', () => {
  test('0, 2, 3, 5 and 8 digits are shown with those digits', () => {
    expect(moneyText({ centAmount: 1500, currencyCode: 'JPY', fractionDigits: 0 })).toBe('¥1,500');
    expect(moneyText({ centAmount: 12345, currencyCode: 'EUR', fractionDigits: 2 })).toBe('€123.45');
    expect(moneyText({ centAmount: 12345, currencyCode: 'KWD', fractionDigits: 3 })).toMatch(/12\.345/);
    expect(moneyText({ centAmount: 1500, currencyCode: 'EUR', fractionDigits: 5 })).toBe('€0.01500');
    expect(moneyText({ centAmount: 12345678, currencyCode: 'BTC', fractionDigits: 8 })).toMatch(/0\.12345678/);
    expect(moneyText({ centAmount: 12345678, currencyCode: 'BTC', fractionDigits: 8 })).not.toMatch(/123,456/);
  });
  test('a missing or invalid fractionDigits gives no price at all, never a guess of 2', () => {
    for (const fractionDigits of [undefined, null, -1, 21, 2.5, '2', NaN]) expect(moneyText({ centAmount: 1500, currencyCode: 'EUR', fractionDigits }), String(fractionDigits)).toBe('');
  });
  test('a product whose price has invalid digits shows no price and cannot be bought', async () => {
    const node = { id: 'p', name: 'X', heroVariant: { id: 'v', name: 'v', price: { value: { centAmount: 1500, currencyCode: 'EUR', fractionDigits: 99 } }, availability: { availableForSale: true, availableQuantity: 1 } }, variants: { nodes: [] } };
    const r = await src(fake({ data: { products: { nodes: [node], pageInfo: { hasNextPage: false, endCursor: null } } } })).products({});
    expect(r.products[0].priceText).toBe('');
    expect(r.products[0].variants[0].available).toBe(false);
  });
});

describe('ids and cursors are opaque', () => {
  const variant = (id) => ({ id, name: 'v', price: { value: { centAmount: 100, currencyCode: 'EUR', fractionDigits: 2 } }, availability: { availableForSale: true, availableQuantity: 1 } });
  const grid = (ids, pageInfo = { hasNextPage: false, endCursor: null }) => ({ data: { products: { nodes: ids.map((id) => ({ id, name: `P ${id}`, heroVariant: variant(`${id}-v`), variants: { nodes: [] }, categories: { nodes: [{ id: `${id}=c`, name: 'C' }] } })), pageInfo }, categories: { nodes: [] } } });
  const odd = ['UHJvZHVjdDox==', 'gid://thor/Product/1', 'a b', '{"o":1}', 'a|b#c%d+e'];

  test('products, variants and categories with any printable id characters are kept', async () => {
    const r = await src(fake(grid(odd))).products({});
    expect(r.products.map((p) => p.id)).toEqual(odd);
    expect(r.products[0].variants[0].id).toBe('UHJvZHVjdDox==-v');
    expect(r.products[0].categories[0].id).toBe('UHJvZHVjdDox===c');
  });
  test('an id with a control character, an empty id and an id over 200 characters are dropped', async () => {
    const r = await src(fake(grid(['ok', 'a\nb', '', 'x'.repeat(201), 'y'.repeat(200)]))).products({});
    expect(r.products.map((p) => p.id)).toEqual(['ok', 'y'.repeat(200)]);
  });
  test('an odd id is sent as given in a detail request, and a product link encodes it', async () => {
    const f = fake((b) => ({ data: { product: { id: b.variables.id, name: 'P', heroVariant: variant('v'), variants: { nodes: [] } } } }));
    const r = await src(f).product('{"o":1}|a b');
    expect(f.calls[0].body.variables.id).toBe('{"o":1}|a b');
    expect(r.product.id).toBe('{"o":1}|a b');
  });
  test('a cart id with =, |, + or a space is kept and can be added to', async () => {
    const id = 'Y2FydDox==|a b+c';
    const f = fake((b) => (b.operationName === 'CartCreate'
      ? { data: { cartCreate: { cart: { id, currency: 'EUR', checkoutUrl: 'https://checkout.thorcommerce.io/c', subtotal: null, total: null, lineItems: { nodes: [] } }, errors: null } } }
      : { data: { cartLineItemsAdd: { cart: { id: b.variables.input.cartId, currency: 'EUR', checkoutUrl: 'https://checkout.thorcommerce.io/c', subtotal: null, total: null, lineItems: { nodes: [] } }, errors: null } } }));
    const s = src(f);
    const made = await s.cartCreate();
    expect(made.cart.id).toBe(id);
    const added = await s.cartAddLine({ cartId: made.cart.id, variantId: 'v=1', quantity: 1 });
    expect(added.cart.id).toBe(id);
    expect(f.calls[1].body.variables.input.cartId).toBe(id);
  });
  test('two pages: the first endCursor, whatever its characters, becomes after on the second request, and the last page ends', async () => {
    for (const cursor of ['abc|def', '{"o":1}', 'a b', 'YWZ0ZXI9==', 'c'.repeat(500)]) {
      const f = fake((b) => (b.variables.after ? grid(['p2'], { hasNextPage: false, endCursor: null }) : grid(['p1'], { hasNextPage: true, endCursor: cursor })));
      const s = src(f);
      const one = await s.products({});
      expect(one.pageInfo, cursor).toEqual({ hasNext: true, endCursor: cursor });
      const two = await s.products({ after: one.pageInfo.endCursor });
      expect(f.calls[0].body.variables.after).toBeNull();
      expect(f.calls[1].body.variables.after).toBe(cursor);
      expect(two.products.map((p) => p.id)).toEqual(['p2']);
      expect(two.pageInfo).toEqual({ hasNext: false, endCursor: null });
    }
  });
  test('a request cursor over 500 characters or with a control character is refused before any call', async () => {
    const f = fake(byOp);
    expect((await src(f).products({ after: 'c'.repeat(501) })).error).toBeTruthy();
    expect((await src(f).products({ after: 'a\u0000b' })).error).toBeTruthy();
    expect(f.calls).toHaveLength(0);
  });
  test('totalCount is selected by the grid document but chat does not read or show it', async () => {
    expect(doc('ProductGrid')).toContain('totalCount');
    expect(JSON.stringify(await src(fake(byOp)).products({}))).not.toContain('totalCount');
  });
});

describe('variants, cart messages and checkout on the grant path', () => {
  test('all 100 variants of a product are kept (the document asks for first:100), the hero once', async () => {
    const v = (n) => ({ id: `v${n}`, name: `V${n}`, price: { value: { centAmount: 100, currencyCode: 'EUR', fractionDigits: 2 } }, availability: { availableForSale: true, availableQuantity: 1 } });
    const node = { id: 'p', name: 'P', heroVariant: v(1), variants: { nodes: Array.from({ length: 100 }, (_, n) => v(n + 1)) }, categories: { nodes: [] } };
    const r = await src(fake({ data: { product: node } })).product('p');
    expect(r.product.variants).toHaveLength(100);
    expect(r.product.variants.map((x) => x.id).filter((x) => x === 'v1')).toHaveLength(1);
  });
  test('every UserError message is shown, joined with a space; a blank one becomes the fallback sentence', async () => {
    const two = fake({ data: { cartCreate: { cart: null, errors: [{ __typename: 'UserError', message: 'Out of stock for size M' }, { message: ' B ' }] } } });
    expect((await src(two).cartCreate()).error).toBe('Out of stock for size M B');
    const blank = fake({ data: { cartCreate: { cart: null, errors: [{ message: 'A' }, { message: '  ' }] } } });
    expect((await src(blank).cartCreate()).error).toBe('A The cart could not be made.');
    const withCart = fake({ data: { cartCreate: { cart: ANSWERS.CartCreate.data.cartCreate.cart, errors: [{ message: 'Nope' }] } } });
    expect(await src(withCart).cartCreate()).toEqual({ error: 'Nope' });
  });
  test('the grant source keeps only a Thor https checkoutUrl, like the public source', async () => {
    const conn = { base: 'https://login.flisk.si/commerce', grant: 'g-test', store: { market: 'eu' } };
    for (const [url, kept] of [['https://evil.example/pay', ''], ['http://checkout.thorcommerce.io/c', ''], ['https://checkout.thorcommerce.io/c/1', 'https://checkout.thorcommerce.io/c/1']]) {
      const a = JSON.parse(JSON.stringify(ANSWERS.CartCreate));
      a.data.cartCreate.cart.checkoutUrl = url;
      const s = thorSource({ fetchImpl: fake(a).fetchImpl, conn });
      expect((await s.cartCreate()).cart.checkoutUrl, url).toBe(kept);
    }
  });
});

describe('the answer size cap', () => {
  const chunked = (chunks, pulled) => {
    let n = 0;
    return new Response(new ReadableStream({ pull(c) { if (n >= chunks) return c.close(); n++; pulled.n = n; c.enqueue(new Uint8Array(64 * 1024)); } }));
  };
  test('a body with no content-length is cut off once it passes the cap, without reading it all', async () => {
    const pulled = { n: 0 };
    const r = await readCapped(chunked(1000, pulled));
    expect(r.error).toMatch(/too large/);
    expect(pulled.n).toBeLessThan(20);
    expect(pulled.n * 64 * 1024).toBeGreaterThan(MAX_RESPONSE_BYTES);
  });
  test('both sources refuse it, and a small answer is read whole', async () => {
    const pulled = { n: 0 };
    expect((await src(fake(() => chunked(1000, pulled))).products({})).error).toMatch(/too large/);
    const conn = { base: 'https://login.flisk.si/commerce', grant: 'g-test', store: {} };
    expect((await thorSource({ fetchImpl: async () => chunked(1000, { n: 0 }), conn }).products({})).error).toMatch(/too large/);
    expect(await readCapped(new Response('{"a":1}'))).toEqual({ text: '{"a":1}' });
  });
});

describe('what counts as a protected store', () => {
  test('only an auth error code does; words like token or permission in an ordinary error do not', async () => {
    for (const message of ['Invalid cursor token', 'Unknown price channel: no permission for channel', 'protected price rule', 'Unknown token in query']) {
      const r = await src(fake({ errors: [{ message }] })).products({});
      expect(r.protected, message).toBeUndefined();
      expect(r.error).toMatch(/could not resolve/);
    }
    for (const code of ['UNAUTHENTICATED', 'FORBIDDEN', 'unauthorized']) {
      expect((await src(fake({ errors: [{ message: 'x', extensions: { code } }] })).products({})).protected, code).toBe(true);
    }
  });
});

describe('the store check says malformed when a value is present but malformed', () => {
  test('an id with a dot is _INVALID, an empty one is _REQUIRED', () => {
    expect(thorPreflight({ ...STORE, storeId: 'a.b' }).code).toBe('THOR_STORE_ID_INVALID');
    expect(thorPreflight({ ...STORE, priceChannelId: 'a b' }).code).toBe('THOR_CHANNEL_INVALID');
    expect(thorPreflight({ ...STORE, storeId: '' }).code).toBe('THOR_STORE_ID_REQUIRED');
    expect(thorPreflight({ ...STORE, priceChannelId: undefined }).code).toBe('THOR_CHANNEL_REQUIRED');
  });
});

describe('the docs say it plainly', () => {
  test('docs/shop.md has the parity section and says nothing has run against a real Thor store', () => {
    const md = readFileSync(new URL('../docs/shop.md', import.meta.url), 'utf8');
    expect(md).toContain('## Parity with flisk-thor-storefront');
    expect(md).toContain('Nothing has run against a real Thor store yet');
    expect(md).toContain(THOR_REFERENCE.commit);
  });
});
