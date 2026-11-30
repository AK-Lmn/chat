// Where a shop's pages get their products, as one small interface:
//   { live, collections(), products({ collection, after, search }), product(handle), cartCreate(), cartAddLine({ cartId, variantId, quantity }) }
// Every method answers a plain object and never throws; a failure is { error: '<one short sentence>' }.
//   previewSource(spec)  collection names from the spec and placeholder tiles. No price, no stock, no cart: live is false.
//   thorSource(...)      Thor, live, through login.flisk.si's /commerce/ proxy (capabilities/commerce.json). Credentials come in only as the
//                        injected conn grant { base, grant, store }; nothing is read from the environment, and the grant is never put in
//                        an answer, an error or a page. Today login cannot give a grant (see docs/shop.md), so the shop runs the preview.
//   publicThorSource(...) Thor's own public Storefront API (https://api.thorcommerce.io/<project>/storefront/graphql), live, with NO token and no
//                        credential of any kind. The store ids are set by the shop's owner (docs/shop.md). A protected project answers with an
//                        auth error and the shop falls back to the preview with a plain notice.
// Thor computes every price and total; this file only formats the numbers Thor sent for display and never adds, multiplies or taxes.

export const TIMEOUT_MS = 12000;
export const MAX_RESPONSE_BYTES = 512 * 1024;
// A proposal, not an agreed number. Thor's grid operation takes no page-size variable in the reference storefront, so Thor decides the
// page and this only bounds what one page shows.
export const MAX_PAGE_ITEMS = 24;
export const OPERATIONS = ['ProductGrid', 'ProductDetail', 'ProductPrice', 'CartCreate', 'CartAddLine'];

const ID = /^[A-Za-z0-9_.:~/-]{1,200}$/;
const CURSOR = /^[\w=+/.:~-]{1,512}$/;
const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const https = (u, allowHttp = false) => {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' || (allowHttp && x.protocol === 'http:') ? x.href : '';
  } catch {
    return '';
  }
};
// The search text in double quotes, so it is one phrase: control characters are dropped and \ and " are escaped.
export const quoteSearch = (s) => `"${String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200).replace(/[\\"]/g, '\\$&')}"`;

// Thor's money is { centAmount, currencyCode, fractionDigits }. This only writes that number down for a person to read.
export function moneyText(m) {
  if (!m || !Number.isSafeInteger(m.centAmount) || typeof m.currencyCode !== 'string') return '';
  const digits = Number.isInteger(m.fractionDigits) && m.fractionDigits >= 0 && m.fractionDigits <= 4 ? m.fractionDigits : 2;
  const amount = m.centAmount / 10 ** digits;
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: m.currencyCode, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
  } catch {
    return `${amount.toFixed(digits)} ${clip(m.currencyCode, 8)}`;
  }
}

// ---- preview ----
export function previewSource(spec) {
  const collections = (spec.collections || []).map((c) => ({ name: c.name, slug: c.slug, blurb: c.blurb || '' }));
  const tile = (i, of) => ({ id: `preview-${i}`, handle: `preview-${i}`, name: of ? `Your product ${i} in ${of}` : `Your product ${i}`, image: '', priceText: '' });
  const off = { error: 'Cart and checkout are off in preview.' };
  return {
    live: false,
    collections: async () => collections,
    products: async ({ collection } = {}) => {
      const of = collections.find((c) => c.slug === collection)?.name || '';
      return { products: [1, 2, 3, 4].map((i) => tile(i, of)), pageInfo: { hasNext: false, endCursor: null } };
    },
    product: async (handle) => {
      const m = /^preview-([1-4])$/.exec(String(handle));
      return m ? { product: { ...tile(Number(m[1]), ''), description: 'A placeholder. Your real products, photos and prices appear here once your store is connected.', variants: [] } } : { error: 'This product is not available.' };
    },
    cartCreate: async () => off,
    cartAddLine: async () => off,
  };
}

// ---- Thor ----
const money = (v) => (v && typeof v === 'object' ? { text: moneyText(v.value ?? v), raw: v.value ?? v } : { text: '', raw: null });

function variantOf(v, allowHttp) {
  if (!v || typeof v.id !== 'string' || !ID.test(v.id)) return null;
  const rule = v.quantityRule;
  return {
    id: v.id,
    name: clip(v.name, 120),
    image: https(v.image?.src, allowHttp),
    imageAlt: clip(v.image?.altText, 120),
    priceText: moneyText(v.price?.value),
    available: v.availability ? v.availability.availableForSale !== false : true,
    ...(rule ? { min: rule.minimum, max: rule.maximum ?? null, step: rule.increment } : {}),
  };
}

function productOf(p, allowHttp) {
  if (!p || typeof p.id !== 'string' || !ID.test(p.id)) return null;
  const hero = variantOf(p.heroVariant, allowHttp);
  const variants = (p.variants?.nodes || []).map((v) => variantOf(v, allowHttp)).filter(Boolean).slice(0, 50);
  const first = hero || variants[0];
  return {
    id: p.id,
    handle: p.id,
    name: clip(p.name, 160),
    description: clip(p.description, 1200),
    image: first?.image || '',
    imageAlt: first?.imageAlt || '',
    priceText: first?.priceText || '',
    variants: variants.length ? variants : hero ? [hero] : [],
    categories: (p.categories?.nodes || []).map((c) => ({ id: c.id, name: clip(c.name, 60) })).filter((c) => typeof c.id === 'string' && ID.test(c.id)),
  };
}

// The cart exactly as Thor answered it, only written down as text. checkoutUrl must be https (http only when conn.allowHttp is set).
function cartOf(c, allowHttp) {
  if (!c || typeof c.id !== 'string' || !ID.test(c.id)) return null;
  return {
    id: c.id,
    currency: clip(c.currency, 8),
    checkoutUrl: https(c.checkoutUrl, allowHttp),
    totalText: moneyText(c.total),
    subtotalText: moneyText(c.subtotal),
    lines: (c.lineItems?.nodes || []).slice(0, 100).map((l) => ({
      id: clip(l.id, 200),
      productName: clip(l.productName, 160),
      variantName: clip(l.variantName, 120),
      quantity: Number.isSafeInteger(l.quantity) ? l.quantity : 0,
      totalText: moneyText(l.total),
      unitPriceText: moneyText(l.unitPrice?.value),
      image: https(l.variant?.image?.src, allowHttp),
    })),
  };
}

const idOk = (v) => typeof v === 'string' && ID.test(v);
// The variables each operation accepts. Anything else is refused before a request is made.
const VARIABLES = {
  ProductGrid: (v) => {
    const out = {};
    if (v.search !== undefined && v.search !== '') { if (typeof v.search !== 'string' || v.search.length > 200) return null; out.search = quoteSearch(v.search); }
    if (v.categoryId !== undefined && v.categoryId !== '') { if (!idOk(v.categoryId)) return null; out.categoryId = v.categoryId; }
    if (v.after !== undefined && v.after !== '') { if (typeof v.after !== 'string' || !CURSOR.test(v.after)) return null; out.after = v.after; }
    return out;
  },
  ProductDetail: (v) => (idOk(v.id) ? { id: v.id } : null),
  ProductPrice: (v) => (idOk(v.id) ? { id: v.id } : null),
  CartCreate: () => ({}),
  CartAddLine: (v) => (idOk(v.cartId) && idOk(v.variantId) && Number.isSafeInteger(v.quantity) && v.quantity >= 1 && v.quantity <= 10000 ? { cartId: v.cartId, variantId: v.variantId, quantity: v.quantity } : null),
};

// conn: { base: 'https://login.flisk.si/commerce', grant, store: { market?, ... }, allowHttp? }, supplied by whoever holds the grant.
export function thorSource({ fetchImpl = fetch, conn } = {}) {
  const base = https(conn?.base).replace(/\/$/, '');
  const grant = typeof conn?.grant === 'string' ? conn.grant : '';
  const allowHttp = conn?.allowHttp === true;
  const marketId = typeof conn?.store?.market === 'string' && ID.test(conn.store.market) ? conn.store.market : undefined;
  const noConn = { error: 'This shop is not connected to a store yet.' };
  const redact = (s) => (grant ? String(s).split(grant).join('') : String(s));
  let cats = null;

  async function call(operation, variables) {
    if (!base || !grant) return noConn;
    if (!OPERATIONS.includes(operation)) return { error: 'That store action is not allowed.' };
    const vars = VARIABLES[operation](variables || {});
    if (!vars) return { error: 'That request is not valid.' };
    let res;
    try {
      res = await fetchImpl(`${base}/storefront/graphql`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${grant}`, 'user-agent': 'flisk-chat-shop' },
        body: JSON.stringify({ operation, variables: vars, ...(marketId ? { marketId } : {}) }),
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined,
      });
    } catch {
      return { error: 'The store did not answer just now. Try again in a minute.' };
    }
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return { error: 'The store answered with a redirect, which is refused.' };
    if (!res.ok) return { error: res.status === 401 || res.status === 403 ? 'The store connection was refused. Connect the store again.' : `The store could not answer just now (${res.status}).` };
    const len = Number(res.headers?.get?.('content-length') || 0);
    if (len > MAX_RESPONSE_BYTES) return { error: 'The store answer was too large.' };
    let text = '';
    try { text = await res.text(); } catch { return { error: 'The store answer could not be read.' }; }
    if (text.length > MAX_RESPONSE_BYTES) return { error: 'The store answer was too large.' };
    let j;
    try { j = JSON.parse(text); } catch { return { error: 'The store answer could not be read.' }; }
    const { extensions: _dropped, ...rest } = j && typeof j === 'object' ? j : {};
    if (rest.error) return { error: clip(redact(rest.error.message ?? 'The store could not complete this request.'), 120) };
    if (Array.isArray(rest.errors) && rest.errors.length) return { error: clip(redact(rest.errors[0]?.message ?? 'The store could not complete this request.'), 120) };
    return { data: rest.data ?? null };
  }

  async function categories() {
    if (cats) return cats;
    const r = await call('ProductGrid', {});
    if (r.error) return r;
    cats = (r.data?.categories?.nodes || []).filter((c) => idOk(c?.id)).map((c) => ({ id: c.id, name: clip(c.name, 60) }));
    return cats;
  }
  const grid = (r) => {
    const g = r.data?.products;
    const nodes = (g?.nodes || []).map((p) => productOf(p, allowHttp)).filter(Boolean).slice(0, MAX_PAGE_ITEMS);
    const end = typeof g?.pageInfo?.endCursor === 'string' && CURSOR.test(g.pageInfo.endCursor) ? g.pageInfo.endCursor : null;
    return { products: nodes, pageInfo: { hasNext: g?.pageInfo?.hasNextPage === true && !!end, endCursor: end } };
  };
  return {
    live: true,
    // The shop's own collections, each matched by name to one of Thor's categories (the Storefront schema has categories only).
    collections: async (spec = []) => {
      const c = await categories();
      if (c.error) return c;
      return spec.map((x) => ({ ...x, categoryId: c.find((k) => k.name.toLowerCase() === x.name.toLowerCase())?.id || null }));
    },
    products: async ({ collection, after, search, spec = [] } = {}) => {
      const vars = {};
      if (collection) {
        const want = spec.find((x) => x.slug === collection);
        const c = await categories();
        if (c.error) return c;
        const id = want && c.find((k) => k.name.toLowerCase() === want.name.toLowerCase())?.id;
        if (!id) return { products: [], pageInfo: { hasNext: false, endCursor: null }, note: 'No category in this store matches that collection yet.' };
        vars.categoryId = id;
      }
      if (after) vars.after = after;
      if (search) vars.search = search;
      const r = await call('ProductGrid', vars);
      return r.error ? r : grid(r);
    },
    product: async (handle) => {
      const r = await call('ProductDetail', { id: handle });
      if (r.error) return r;
      const p = productOf(r.data?.product, allowHttp);
      return p ? { product: p } : { error: 'This product is no longer available.' };
    },
    cartCreate: async () => {
      const r = await call('CartCreate', {});
      if (r.error) return r;
      const out = r.data?.cartCreate;
      if (out?.errors?.length) return { error: clip(redact(out.errors[0]?.message ?? 'The cart could not be made.'), 120) };
      const cart = cartOf(out?.cart, allowHttp);
      return cart ? { cart } : { error: 'The cart could not be made.' };
    },
    cartAddLine: async (v) => {
      const r = await call('CartAddLine', v || {});
      if (r.error) return r;
      const out = r.data?.cartLineItemsAdd;
      if (out?.errors?.length) return { error: clip(redact(out.errors[0]?.message ?? 'The cart could not be updated.'), 120) };
      const cart = cartOf(out?.cart, allowHttp);
      return cart ? { cart } : { error: 'The cart could not be updated.' };
    },
    // Re-reads the price Thor currently gives for a product (the ProductPrice operation).
    price: async (id) => {
      const r = await call('ProductPrice', { id });
      if (r.error) return r;
      const p = productOf(r.data?.product, allowHttp);
      return p ? { product: p } : { error: 'This product is no longer available.' };
    },
    call, // exposed so a test can prove a disallowed operation is refused
  };
}

// ---- Thor, public Storefront project (no token) ----
export const THOR_HOST = 'https://api.thorcommerce.io';
export const CHECKOUT_HOST = 'thorcommerce.io';
// Only Thor's own hosted checkout: https, no userinfo, host thorcommerce.io or a subdomain of it. Anything else is dropped (no Checkout button).
export function thorCheckoutUrl(u) {
  try {
    const x = new URL(String(u));
    if (x.protocol !== 'https:' || x.username || x.password) return '';
    return x.hostname === CHECKOUT_HOST || x.hostname.endsWith(`.${CHECKOUT_HOST}`) ? x.href : '';
  } catch { return ''; }
}
export const PROTECTED_NOTICE = 'This store is protected; connecting protected stores is not available yet.';
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MONEY = 'centAmount currencyCode fractionDigits';
const VARIANT = `id name sku image { src } price { value { ${MONEY} } discountedPrice { value { ${MONEY} } } } availability { availableForPurchase }`;
const CTX = '$storeId: ID!, $priceChannelId: ID!, $currency: String!, $country: String!';
const CTX_ARGS = 'storeId: $storeId, priceChannelId: $priceChannelId, priceCurrency: $currency, priceCountry: $country';
const CART = `cart { id checkoutUrl state lineItemsQuantity total { ${MONEY} } } errors { __typename ... on UserError { message } }`;
// The only documents this source ever sends (Thor Storefront guides: quickstart, product-pages, cart-and-checkout). Nothing is built from input.
export const PUBLIC_DOCUMENTS = {
  ProductGrid: `query ProductGrid(${CTX}, $after: String) { products(first: 20, after: $after, ${CTX_ARGS}, sortKey: NAME, sortDirection: ASC) { nodes { id name slug heroVariant { ${VARIANT} } } pageInfo { hasNextPage endCursor } } }`,
  ProductDetail: `query ProductDetail($slug: String!, ${CTX}) { product(slug: $slug, ${CTX_ARGS}) { id name slug description variants(first: 100) { nodes { ${VARIANT} } } } }`,
  CartCreate: `mutation StartCart($input: CartCreateInput!) { cartCreate(input: $input) { ${CART} } }`,
  CartAddLine: `mutation AddCartLines($input: CartLineItemsAddInput!) { cartLineItemsAdd(input: $input) { ${CART} } }`,
};
const SLUG_HANDLE = /^[A-Za-z0-9][A-Za-z0-9_.~-]{0,199}$/;
const looksProtected = (errs) => errs.some((e) => /unauthori[sz]|unauthenticat|forbidden|token|protected|permission|access denied/i.test(`${e?.message ?? ''} ${e?.extensions?.code ?? ''}`));
// Current price is the discounted price when there is one, otherwise the price. A variant can be bought only with a price and availableForPurchase.
const nowPrice = (v) => v?.price?.discountedPrice?.value ?? v?.price?.value;
function publicVariant(v) {
  if (!v || !idOk(v.id)) return null;
  const price = moneyText(nowPrice(v));
  return { id: v.id, name: clip(v.name, 120), image: https(v.image?.src), imageAlt: '', priceText: price, available: !!price && v.availability?.availableForPurchase === true };
}
function publicProduct(p) {
  if (!p || !idOk(p.id) || typeof p.slug !== 'string' || !SLUG_HANDLE.test(p.slug)) return null;
  const hero = publicVariant(p.heroVariant);
  const variants = (p.variants?.nodes || []).map(publicVariant).filter(Boolean).slice(0, 50);
  const first = hero || variants[0];
  return { id: p.id, handle: p.slug, name: clip(p.name, 160), description: clip(p.description, 1200), image: first?.image || '', imageAlt: '', priceText: first?.priceText || '', variants: variants.length ? variants : hero ? [hero] : [], categories: [] };
}

// store: { slug, storeId, priceChannelId, country, currency }, set by the shop's owner and validated again here. Never a token.
export function publicThorSource({ fetchImpl = fetch, store } = {}) {
  const ok = store && typeof store.slug === 'string' && SLUG.test(store.slug) && [store.storeId, store.priceChannelId].every((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)) && /^[A-Z]{2}$/.test(store.country) && /^[A-Z]{3}$/.test(store.currency);
  const off = { error: 'This shop is not connected to a store yet.' };
  const ctx = ok ? { storeId: store.storeId, priceChannelId: store.priceChannelId, currency: store.currency, country: store.country } : null;
  const url = ok ? `${THOR_HOST}/${store.slug}/storefront/graphql` : '';

  async function call(operation, variables) {
    if (!ok) return off;
    if (!PUBLIC_DOCUMENTS[operation]) return { error: 'That store action is not allowed.' };
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'flisk-chat-shop' }, // no authorization, no token header
        body: JSON.stringify({ query: PUBLIC_DOCUMENTS[operation], variables }),
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined,
      });
    } catch {
      return { error: 'The store did not answer just now. Try again in a minute.' };
    }
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return { error: 'The store answered with a redirect, which is refused.' };
    if (res.status === 401 || res.status === 403) return { error: PROTECTED_NOTICE, protected: true };
    if (!res.ok) return { error: `The store could not answer just now (${res.status}).` };
    if (Number(res.headers?.get?.('content-length') || 0) > MAX_RESPONSE_BYTES) return { error: 'The store answer was too large.' };
    let j;
    try {
      const text = await res.text();
      if (text.length > MAX_RESPONSE_BYTES) return { error: 'The store answer was too large.' };
      j = JSON.parse(text);
    } catch { return { error: 'The store answer could not be read.' }; }
    if (Array.isArray(j?.errors) && j.errors.length) return looksProtected(j.errors) ? { error: PROTECTED_NOTICE, protected: true } : { error: clip(j.errors[0]?.message ?? 'The store could not complete this request.', 120) };
    return { data: j?.data ?? null };
  }
  const cartOut = (out, fail) => {
    if (!out || (Array.isArray(out.errors) && out.errors.length)) return { error: clip(out?.errors?.[0]?.message ?? fail, 120) };
    const c = out.cart;
    const cart = c && idOk(c.id) ? { ...cartOf({ id: c.id, checkoutUrl: '', total: c.total, currency: c.total?.currencyCode }, false), checkoutUrl: thorCheckoutUrl(c.checkoutUrl), lines: [], count: Number.isSafeInteger(c.lineItemsQuantity) ? c.lineItemsQuantity : 0 } : null;
    return cart ? { cart } : { error: fail };
  };
  return {
    live: true,
    // Collections are not matched to Thor categories here (no confirmed Storefront query): every collection page shows the whole catalog.
    collections: async (spec = []) => spec.map((x) => ({ ...x, categoryId: null })),
    products: async ({ collection, after } = {}) => {
      if (!ok) return off;
      const vars = { ...ctx };
      if (after) { if (typeof after !== 'string' || !CURSOR.test(after)) return { error: 'That request is not valid.' }; vars.after = after; }
      const r = await call('ProductGrid', vars);
      if (r.error) return r;
      const g = r.data?.products;
      const end = typeof g?.pageInfo?.endCursor === 'string' && CURSOR.test(g.pageInfo.endCursor) ? g.pageInfo.endCursor : null;
      return {
        products: (g?.nodes || []).map(publicProduct).filter(Boolean).slice(0, MAX_PAGE_ITEMS),
        pageInfo: { hasNext: g?.pageInfo?.hasNextPage === true && !!end, endCursor: end },
        ...(collection ? { note: 'This store shows every product here; collections are not matched to its categories yet.' } : {}),
      };
    },
    product: async (handle) => {
      if (typeof handle !== 'string' || !SLUG_HANDLE.test(handle)) return { error: 'This product is not available.' };
      const r = await call('ProductDetail', { ...ctx, slug: handle });
      if (r.error) return r;
      const p = publicProduct(r.data?.product);
      return p ? { product: p } : { error: 'This product is no longer available.' };
    },
    cartCreate: async () => {
      const r = await call('CartCreate', { input: { storeId: ctx?.storeId, priceChannelId: ctx?.priceChannelId, currency: ctx?.currency, countryCode: ctx?.country, lineItems: [] } });
      return r.error ? r : cartOut(r.data?.cartCreate, 'The cart could not be made.');
    },
    cartAddLine: async (v = {}) => {
      if (!idOk(v.cartId) || !idOk(v.variantId) || !Number.isSafeInteger(v.quantity) || v.quantity < 1 || v.quantity > 10000) return { error: 'That request is not valid.' };
      const r = await call('CartAddLine', { input: { cartId: v.cartId, lineItems: [{ variantId: v.variantId, quantity: v.quantity }] } });
      return r.error ? r : cartOut(r.data?.cartLineItemsAdd, 'The cart could not be updated.');
    },
    call,
  };
}
