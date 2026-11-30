// Where a shop's pages get their products, as one small interface:
//   { live, collections(), products({ collection, after, search }), product(handle), cartCreate(), cartAddLine({ cartId, variantId, quantity }) }
// Every method answers a plain object and never throws; a failure is { error: '<one short sentence>' }.
//   previewSource(spec)  collection names from the spec and placeholder tiles. No price, no stock, no cart: live is false.
//   thorSource(...)      Thor, live, through login.flisk.si's /commerce/ proxy (capabilities/commerce.json). Credentials come in only as the
//                        injected conn grant { base, grant, store }; nothing is read from the environment, and the grant is never put in
//                        an answer, an error or a page. Today login cannot give a grant (see docs/shop.md), so the shop runs the preview.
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
