// Where a shop's pages get their products, as one small interface:
//   { live, collections(), products({ collection, after, search }), product(handle), cartCreate(), cartAddLine({ cartId, variantId, quantity }) }
// Every method answers a plain object and never throws; a failure is { error: '<one short sentence>' }.
//   previewSource(spec)  collection names from the spec and placeholder tiles. No price, no stock, no cart: live is false.
//   thorSource(...)      Thor, live, through login.flisk.si's /commerce/ proxy (capabilities/commerce.json). Credentials come in only as the
//                        injected conn grant { base, grant, store }; nothing is read from the environment, and the grant is never put in
//                        an answer, an error or a page. Today login cannot give a grant (see docs/shop.md), so the shop runs the preview.
//   publicThorSource(...) Thor's own Storefront API (https://api.thorcommerce.io/<project>/storefront/graphql), live, with the SAME documents and
//                        variables as the reference storefront flisk-sh/flisk-thor-storefront (src/thor-documents.js, docs/shop.md "Parity").
//                        Anonymous: no token and no credential of any kind. The store ids are set by the shop's owner. A protected project
//                        answers with an auth error and the shop falls back to the preview with a plain notice.
//   Both Thor sources share one reader (sourceOver), so a product, a price and a cart are read the same way whichever way Thor is reached.
// Thor computes every price and total; this file only formats the numbers Thor sent for display and never adds, multiplies or taxes.

import { THOR_DOCUMENTS } from './thor-documents.js';

export const TIMEOUT_MS = 12000;
export const MAX_RESPONSE_BYTES = 512 * 1024;
// A proposal, not an agreed number. The reference ProductGrid document asks for first:24 and takes no page-size variable, so Thor decides the
// page and this only bounds what one page shows.
export const MAX_PAGE_ITEMS = 24;
export const OPERATIONS = ['ProductGrid', 'ProductDetail', 'ProductPrice', 'CartCreate', 'CartAddLine'];

// An id is any non-empty string of up to 200 characters and a cursor one of up to 500, with no control characters (the reference's zod
// z.string().min(1).max(200) and .max(500)). Thor's ids and cursors are opaque (base64 with '=', JSON, '|'), so their characters are never
// judged here: a stricter rule would silently drop a real product or a next page. Where an id goes into a URL path it is encodeURIComponent'ed.
const NO_CONTROL = /^[^\u0000-\u001f\u007f]+$/;
export const idOk = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 200 && NO_CONTROL.test(v);
export const cursorOk = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 500 && NO_CONTROL.test(v);
const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const https = (u, allowHttp = false) => {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' || (allowHttp && x.protocol === 'http:') ? x.href : '';
  } catch {
    return '';
  }
};
// Thor's money is { centAmount, currencyCode, fractionDigits }. This only writes that number down for a person to read, with
// fractionDigits as Thor gave it (0 to 20, Intl's own limit). Any other value gives '' (no price, so the product cannot be bought): a
// wrong price is worse than none, so the digits are never guessed.
export function moneyText(m) {
  if (!m || !Number.isSafeInteger(m.centAmount) || typeof m.currencyCode !== 'string') return '';
  if (!Number.isInteger(m.fractionDigits) || m.fractionDigits < 0 || m.fractionDigits > 20) return '';
  const digits = m.fractionDigits;
  const amount = m.centAmount / 10 ** digits;
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: m.currencyCode, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
  } catch {
    return `${amount.toFixed(digits)} ${clip(m.currencyCode, 8)}`;
  }
}

// Reads an answer body but never more than MAX_RESPONSE_BYTES: the content-length is checked first, then the body is read in pieces and the
// read is cancelled as soon as the cap is passed, so a chunked answer without a length cannot make the Worker buffer a huge body.
// Answers { text } or { error }. Both Thor sources use it.
export async function readCapped(res) {
  const tooBig = { error: 'The store answer was too large.' };
  if (Number(res.headers?.get?.('content-length') || 0) > MAX_RESPONSE_BYTES) return tooBig;
  try {
    if (!res.body || typeof res.body.getReader !== 'function') {
      const text = await res.text();
      return text.length > MAX_RESPONSE_BYTES ? tooBig : { text };
    }
    const reader = res.body.getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) { await reader.cancel().catch(() => {}); return tooBig; }
      parts.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.byteLength; }
    return { text: new TextDecoder().decode(all) };
  } catch { return { error: 'The store answer could not be read.' }; }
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

// ---- Thor: reading an answer (shared by both Thor sources) ----
// The reference documents select: product { id name slug description heroVariant variants categories }, a variant { id name sku image { src altText }
// price { value } availability { availableForSale availableQuantity } }, and a cart { id currency checkoutUrl subtotal total lineItems }.
// A variant can be bought only with a price and availableForSale not false (the reference storefront's canAdd).
function variantOf(v, allowHttp) {
  if (!v || typeof v.id !== 'string' || !idOk(v.id)) return null;
  const rule = v.quantityRule;
  const priceText = moneyText(v.price?.value);
  return {
    id: v.id,
    name: clip(v.name, 120),
    image: https(v.image?.src, allowHttp),
    imageAlt: clip(v.image?.altText, 120),
    priceText,
    available: !!priceText && v.availability?.availableForSale !== false,
    ...(rule ? { min: rule.minimum, max: rule.maximum ?? null, step: rule.increment } : {}),
  };
}

// The hero variant comes first, as in the reference (it opens the detail on heroVariant, else the first variant), so the price a tile shows
// is the price the product page starts on.
function productOf(p, allowHttp) {
  if (!p || !idOk(p.id)) return null;
  const hero = variantOf(p.heroVariant, allowHttp);
  const rest = (p.variants?.nodes || []).map((v) => variantOf(v, allowHttp)).filter(Boolean);
  const variants = (hero ? [hero, ...rest.filter((v) => v.id !== hero.id)] : rest).slice(0, 100);
  const first = variants[0];
  return {
    id: p.id,
    handle: p.id,
    name: clip(p.name, 160),
    description: clip(p.description, 1200),
    image: first?.image || '',
    imageAlt: first?.imageAlt || '',
    priceText: first?.priceText || '',
    variants,
    categories: (p.categories?.nodes || []).map((c) => ({ id: c.id, name: clip(c.name, 60) })).filter((c) => idOk(c.id)),
  };
}

// The cart exactly as Thor answered it, only written down as text. checkout() decides which checkoutUrl may be kept ('' drops the button).
function cartOf(c, allowHttp, checkout) {
  if (!c || !idOk(c.id)) return null;
  return {
    id: c.id,
    currency: clip(c.currency, 8),
    checkoutUrl: checkout ? checkout(c.checkoutUrl) : https(c.checkoutUrl, allowHttp),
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

// The variables each operation accepts (the reference BFF's per-operation schemas, a little stricter on cursor and id characters).
// Anything else is refused before a request is made. These are the caller's variables; thorVariables() turns them into Thor's.
const VARIABLES = {
  ProductGrid: (v) => {
    const out = {};
    if (v.search !== undefined && v.search !== '') { if (typeof v.search !== 'string' || v.search.length > 200) return null; out.search = v.search; }
    if (v.categoryId !== undefined && v.categoryId !== '') { if (!idOk(v.categoryId)) return null; out.categoryId = v.categoryId; }
    if (v.after !== undefined && v.after !== '') { if (!cursorOk(v.after)) return null; out.after = v.after; }
    return out;
  },
  ProductDetail: (v) => (idOk(v.id) ? { id: v.id } : null),
  ProductPrice: (v) => (idOk(v.id) ? { id: v.id } : null),
  CartCreate: () => ({}),
  CartAddLine: (v) => (idOk(v.cartId) && idOk(v.variantId) && Number.isSafeInteger(v.quantity) && v.quantity >= 1 && v.quantity <= 10000 ? { cartId: v.cartId, variantId: v.variantId, quantity: v.quantity } : null),
};

// The Thor variables for a checked operation, exactly as the reference BFF builds them (thor-bff src/app.ts). ctx is
// { storeId, priceChannelId, country, currency }. Search text is quoted with JSON.stringify so user text cannot add Thor filter expressions.
export function thorVariables(operation, ctx, v) {
  if (operation === 'CartCreate') return { input: { storeId: ctx.storeId, priceChannelId: ctx.priceChannelId, currency: ctx.currency, countryCode: ctx.country } };
  if (operation === 'CartAddLine') return { input: { cartId: v.cartId, lineItems: [{ variantId: v.variantId, quantity: v.quantity }] } };
  const base = { storeId: ctx.storeId, priceChannelId: ctx.priceChannelId, priceCountry: ctx.country, priceCurrency: ctx.currency };
  if (operation === 'ProductGrid') {
    const query = [v.search ? JSON.stringify(v.search) : '', v.categoryId ? `category_id:${JSON.stringify(v.categoryId)}` : ''].filter(Boolean).join(' AND ');
    return { ...base, query: query || null, after: v.after ?? null };
  }
  return { ...base, id: v.id };
}

// The reader both Thor sources share. call(operation, variables) answers { data } or { error }; it is the only part that differs.
//   checkout: which checkoutUrl to keep. redact: strips a secret from any message. Every method answers a plain object and never throws.
function sourceOver(call, { allowHttp = false, checkout, redact = (s) => String(s) } = {}) {
  let cats = null;
  const categories = async () => {
    if (cats) return cats;
    const r = await call('ProductGrid', {});
    if (r.error) return r;
    cats = (r.data?.categories?.nodes || []).filter((c) => idOk(c?.id)).map((c) => ({ id: c.id, name: clip(c.name, 60) }));
    return cats;
  };
  const grid = (r) => {
    const g = r.data?.products;
    const nodes = (g?.nodes || []).map((p) => productOf(p, allowHttp)).filter(Boolean).slice(0, MAX_PAGE_ITEMS);
    const end = cursorOk(g?.pageInfo?.endCursor) ? g.pageInfo.endCursor : null;
    return { products: nodes, pageInfo: { hasNext: g?.pageInfo?.hasNextPage === true && !!end, endCursor: end } };
  };
  const one = async (operation, id) => {
    const r = await call(operation, { id });
    if (r.error) return r;
    const p = productOf(r.data?.product, allowHttp);
    return p ? { product: p } : { error: 'This product is no longer available.' };
  };
  const cartAnswer = (out, fail) => {
    // Every error message, as the reference mutationCart does: each trimmed (a blank one becomes the fallback sentence) and joined with a space.
    if (out?.errors?.length) return { error: clip(redact(out.errors.map((e) => (typeof e?.message === 'string' && e.message.trim()) || fail).join(' ')), 300) };
    const cart = cartOf(out?.cart, allowHttp, checkout);
    return cart ? { cart } : { error: fail };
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
    // The handle is Thor's product id (ProductDetail takes $id).
    product: (handle) => one('ProductDetail', handle),
    cartCreate: async () => {
      const r = await call('CartCreate', {});
      return r.error ? r : cartAnswer(r.data?.cartCreate, 'The cart could not be made.');
    },
    cartAddLine: async (v) => {
      const r = await call('CartAddLine', v || {});
      return r.error ? r : cartAnswer(r.data?.cartLineItemsAdd, 'The cart could not be updated.');
    },
    // Re-reads the price Thor currently gives for a product (the ProductPrice operation).
    price: (id) => one('ProductPrice', id),
  };
}

// ---- Thor through login.flisk.si's /commerce/ proxy (a grant) ----
// conn: { base: 'https://login.flisk.si/commerce', grant, store: { market?, ... }, allowHttp? }, supplied by whoever holds the grant.
// The proxy speaks the reference BFF's protocol: { operation, variables, marketId } in, { data } out (thor-bff POST /storefront/graphql).
export function thorSource({ fetchImpl = fetch, conn } = {}) {
  const base = https(conn?.base).replace(/\/$/, '');
  const grant = typeof conn?.grant === 'string' ? conn.grant : '';
  const allowHttp = conn?.allowHttp === true;
  const marketId = idOk(conn?.store?.market) ? conn.store.market : undefined;
  const noConn = { error: 'This shop is not connected to a store yet.' };
  const redact = (s) => (grant ? String(s).split(grant).join('') : String(s));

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
    const body = await readCapped(res);
    if (body.error) return { error: body.error };
    let j;
    try { j = JSON.parse(body.text); } catch { return { error: 'The store answer could not be read.' }; }
    const { extensions: _dropped, ...rest } = j && typeof j === 'object' ? j : {};
    if (rest.error) return { error: clip(redact(rest.error.message ?? 'The store could not complete this request.'), 120) };
    if (Array.isArray(rest.errors) && rest.errors.length) return { error: clip(redact(rest.errors[0]?.message ?? 'The store could not complete this request.'), 120) };
    return { data: rest.data ?? null };
  }
  // The grant path keeps the same checkout rule as the public path (https on thorcommerce.io); only a local dev grant (allowHttp) may keep a plain http link.
  return { ...sourceOver(call, { allowHttp, checkout: allowHttp ? (u) => https(u, true) : thorCheckoutUrl, redact }), call }; // call is exposed so a test can prove a disallowed operation is refused
}

// ---- Thor's own Storefront API, same documents as the reference storefront ----
export const THOR_HOST = 'https://api.thorcommerce.io';
export const CHECKOUT_HOST = 'thorcommerce.io';
// Only Thor's own hosted checkout: https, no userinfo, host thorcommerce.io or a subdomain of it. Anything else is dropped (no Checkout button).
// The reference storefront (checkoutLink) keeps any http or https link; this is stricter on purpose.
export function thorCheckoutUrl(u) {
  try {
    const x = new URL(String(u));
    if (x.protocol !== 'https:' || x.username || x.password) return '';
    return x.hostname === CHECKOUT_HOST || x.hostname.endsWith(`.${CHECKOUT_HOST}`) ? x.href : '';
  } catch { return ''; }
}
export const PROTECTED_NOTICE = 'This store is protected; connecting protected stores is not available yet.';
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
// Kept under this name for callers that read the documents; they are the reference documents, verbatim (src/thor-documents.js).
export const PUBLIC_DOCUMENTS = THOR_DOCUMENTS;
export const THOR_TOKEN_HEADER = 'x-thor-storefront-token';
// The reference's storefrontHeaders(): the token header only when a token is configured; with none the request is anonymous.
// Nothing in chat hands a token to publicThorSource (no UI, no storage); this is here so the one decision is the reference's.
export const storefrontHeaders = (token) => (token ? { [THOR_TOKEN_HEADER]: token } : {});

// Modelled on the reference's thor:preflight (readConfig in thor-bff src/config.ts), for one store: the endpoint is the https Storefront URL for the
// project slug, the store id, price channel, country and currency are all required, country is two capitals and currency three.
// Codes follow the reference's, plus _INVALID for a value that is present but malformed (chat is stricter on format). { ok: true, endpoint, ctx } or { ok: false, code, message }.
export function thorPreflight(store) {
  const bad = (code, message) => ({ ok: false, code, message });
  if (!store || typeof store !== 'object') return bad('THOR_STOREFRONT_URL_REQUIRED', 'Set the Thor project slug.');
  if (typeof store.slug !== 'string' || !SLUG.test(store.slug)) return bad(store.slug ? 'THOR_STOREFRONT_URL_INVALID' : 'THOR_STOREFRONT_URL_REQUIRED', 'The Thor project slug must be lower-case letters, digits and dashes.');
  let endpoint = '';
  try {
    const u = new URL(`${THOR_HOST}/${store.slug}/storefront/graphql`);
    if (u.protocol !== 'https:' || u.hostname !== new URL(THOR_HOST).hostname || u.username || u.password || u.search || u.hash) throw new Error();
    endpoint = u.toString();
  } catch { return bad('THOR_STOREFRONT_URL_INVALID', 'The Storefront URL must be an HTTPS GraphQL endpoint.'); }
  const id = /^[A-Za-z0-9_-]{1,64}$/;
  if (typeof store.storeId !== 'string' || !store.storeId) return bad('THOR_STORE_ID_REQUIRED', 'Set the Thor store id.');
  if (!id.test(store.storeId)) return bad('THOR_STORE_ID_INVALID', 'The store id may hold letters, digits, dashes and underscores only (up to 64).');
  if (typeof store.priceChannelId !== 'string' || !store.priceChannelId) return bad('THOR_CHANNEL_REQUIRED', 'Set the Thor price channel id.');
  if (!id.test(store.priceChannelId)) return bad('THOR_CHANNEL_INVALID', 'The price channel id may hold letters, digits, dashes and underscores only (up to 64).');
  if (typeof store.country !== 'string' || !/^[A-Z]{2}$/.test(store.country) || typeof store.currency !== 'string' || !/^[A-Z]{3}$/.test(store.currency)) return bad('THOR_CONTEXT_INVALID', 'The country must be two capital letters and the currency three.');
  return { ok: true, endpoint, ctx: { storeId: store.storeId, priceChannelId: store.priceChannelId, country: store.country, currency: store.currency } };
}

// store: { slug, storeId, priceChannelId, country, currency }, set by the shop's owner and validated again here (thorPreflight). Never a token
// from chat: `token` exists only so storefrontHeaders() is the reference's one decision, and nothing passes it.
export function publicThorSource({ fetchImpl = fetch, store, token = '' } = {}) {
  const pre = thorPreflight(store);
  const off = { error: 'This shop is not connected to a store yet.' };
  const secret = typeof token === 'string' ? token : '';
  const redact = (s) => (secret ? String(s).split(secret).join('') : String(s));
  // Only a machine-readable auth code counts (and HTTP 401/403 above). The error text is never read for words like "token" or "permission":
  // an ordinary error such as "Invalid cursor token" is not a protected store.
  const looksProtected = (errs) => errs.some((e) => /^(UNAUTHENTICATED|UNAUTHORI[SZ]ED|FORBIDDEN)$/i.test(String(e?.extensions?.code ?? '')));

  async function call(operation, variables) {
    if (!pre.ok) return off;
    if (!THOR_DOCUMENTS[operation]) return { error: 'That store action is not allowed.' };
    const vars = VARIABLES[operation](variables || {});
    if (!vars) return { error: 'That request is not valid.' };
    let res;
    try {
      res = await fetchImpl(pre.endpoint, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'flisk-chat-shop', ...storefrontHeaders(secret) },
        body: JSON.stringify({ query: THOR_DOCUMENTS[operation], operationName: operation, variables: thorVariables(operation, pre.ctx, vars) }),
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined,
      });
    } catch {
      return { error: 'The store did not answer just now. Try again in a minute.' };
    }
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return { error: 'The store answered with a redirect, which is refused.' };
    if (res.status === 401 || res.status === 403) return { error: PROTECTED_NOTICE, protected: true };
    if (!res.ok) return { error: `The store could not answer just now (${res.status}).` };
    const body = await readCapped(res);
    if (body.error) return { error: body.error };
    let j;
    try { j = JSON.parse(body.text); } catch { return { error: 'The store answer could not be read.' }; }
    if (!j || typeof j !== 'object' || Array.isArray(j)) return { error: 'The store answer could not be read.' };
    // Like the reference (requestThor): any GraphQL error fails the operation with one fixed sentence, and extensions never get through.
    if (Array.isArray(j.errors) && j.errors.length) return looksProtected(j.errors) ? { error: PROTECTED_NOTICE, protected: true } : { error: 'The store could not resolve this request for its market.' };
    if (!j.data || typeof j.data !== 'object' || Array.isArray(j.data)) return { error: 'The store answer could not be read.' };
    return { data: j.data };
  }
  return { ...sourceOver(call, { allowHttp: false, checkout: thorCheckoutUrl, redact }), call };
}
