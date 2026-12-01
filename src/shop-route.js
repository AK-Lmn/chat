// The /shop/<id> routes (src/shop.js draws the pages, src/shop-source.js reads the products). Returns a Response, or null when there is
// no such shop or page, so the caller answers with its own 404 page.
//   GET  /shop/<id>  /collections/<slug>  /products/<handle>  /cart
//   POST /shop/<id>/api/cart-create | cart-add-line   the cart's only calls to Thor, through this Worker; refused in preview.
// The shop is one row of the sites table with the id "shop-<id>", holding the spec as JSON, so there is no new table. A /s/ page can never
// be a shop and a /shop/ page can never be a site: the ids differ, and each route reads only its own kind.
import { overQuota } from './limits.js';
import { MAX_SHOP_BYTES, cleanPublicStore, cleanShop, renderShopPage, shopCsp, shopRoute } from './shop.js';
import { PROTECTED_NOTICE, cursorOk, idOk, previewSource, publicThorSource, thorSource } from './shop-source.js';
import { gatewayOn } from './connectors-gateway.js';
import { gatewayThorSource } from './shop-gateway.js';

const SHOP_DAYS = 7; // open decision: a shop that lasts is a poor fit for 7 days, see docs/shop.md
const HEADERS = { 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(), microphone=(), geolocation=()', 'cache-control': 'no-store' };
const jsonOut = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'content-type': 'application/json; charset=utf-8' } });

export async function loadShop(env, id, now = Date.now()) {
  const row = await env.DB.prepare('SELECT * FROM sites WHERE id = ?').bind(`shop-${id}`).first();
  if (!row || now - Date.parse(row.created) > SHOP_DAYS * 86400_000) return null;
  // The row was written by publishShop from a model-cleaned spec or by the connect flow, so its store ids are kept here (and only here).
  try {
    const spec = cleanShop(JSON.parse(row.html), MAX_SHOP_BYTES, { trusted: true });
    return spec ? { spec, login: row.login } : null;
  } catch { return null; }
}

// The owner-scoped way to attach a PUBLIC Thor store (POST /api/shop-store, src/index.js, which has already checked the session and the
// origin). Only the row's own login may do it; the model, the loop and visitors have no path here. The ids are validated (cleanPublicStore)
// and written into the stored spec; the shop's 7 days are not extended. No token is asked for or kept. The ids are format-checked only:
// Thor is not asked, so a protected store shows the preview (see PROTECTED_NOTICE) and a wrong id shows an error line in the live shop.
// { detach: true } removes the public store: only when there is one. A shop with none is left untouched (200, changed: false), and a shop
// that also has a granted store (spec.store) stays 'thor' through it.
// { status: true } changes nothing and answers what is attached now, so the dialog can say so.
// Every answer carries `store` (slug, country, currency of the public store, or null) and `grant` (a granted store is on the shop).
export async function attachPublicStore(env, login, shopId, raw, { detach = false, status = false } = {}) {
  if (typeof shopId !== 'string' || !/^[a-f0-9]{16}$/.test(shopId)) return { status: 400, error: 'that is not a shop id' };
  const store = detach || status ? null : cleanPublicStore(raw);
  if (!detach && !status && !store) return { status: 400, error: 'send the project slug, store id, price channel id, country (2 capitals) and currency (3 capitals)' };
  const row = await env.DB.prepare('SELECT * FROM sites WHERE id = ? AND login = ?').bind(`shop-${shopId}`, login).first();
  if (!row) return { status: 404, error: 'no such shop of yours' };
  let spec;
  try { spec = JSON.parse(row.html); } catch { return { status: 404, error: 'no such shop of yours' }; }
  const view = (s, changed) => ({ status: 200, ok: true, source: s.source, changed, grant: !!s.store, store: s.publicStore ? { slug: s.publicStore.slug, country: s.publicStore.country, currency: s.publicStore.currency } : null });
  const now = cleanShop(spec, MAX_SHOP_BYTES, { trusted: true }) || spec;
  if (status || (detach && !now.publicStore)) return view(now, false);
  const { publicStore: _gone, ...rest } = spec;
  const next = detach ? { ...rest, source: rest.store ? 'thor' : 'preview' } : { ...spec, publicStore: store, source: 'thor' };
  const clean = cleanShop(next, MAX_SHOP_BYTES, { trusted: true });
  if (!clean || (detach ? clean.publicStore : !clean.publicStore)) return { status: 400, error: 'that shop could not be saved' };
  await env.DB.prepare('UPDATE sites SET html = ? WHERE id = ? AND login = ?').bind(JSON.stringify(clean), `shop-${shopId}`, login).run();
  return view(clean, true);
}

// The "ask first" flow (POST /api/shop-create, src/index.js): the spec the person saw in chat comes back from the page and the shop is
// created in one step, ALREADY attached when a public store is sent (no preview step), else as a preview. The words go through
// cleanShop again (price, source and store are dropped), the ids through cleanPublicStore; only this owner-only route may add a store.
export function askedShop(rawSpec, rawStore) {
  const base = cleanShop(rawSpec);
  if (!base) return { status: 400, error: 'that shop has no name' };
  if (rawStore === undefined || rawStore === null) return { status: 200, ok: true, spec: base };
  const store = cleanPublicStore(rawStore);
  if (!store) return { status: 400, error: 'send the project slug, store id, price channel id, country (2 capitals) and currency (3 capitals)' };
  const spec = cleanShop({ ...base, publicStore: store, source: 'thor' }, MAX_SHOP_BYTES, { trusted: true });
  return spec && spec.publicStore ? { status: 200, ok: true, spec } : { status: 400, error: 'that shop could not be saved' };
}

// commerceConn({ login, spec }, env) answers the store grant { base, grant, store } for a Thor shop, or null. The grant must belong to
// `login`, the shop's owner (never be looked up from spec.store, which is only a hint), and `store` it returns is the only source of
// store ids when the shop is live: spec.store is never merged in. Nothing hands one out yet: login has no
// connect=commerce-storefront (docs/shop.md), so every shop is a preview.
export async function handleShop(request, env, { fetchImpl = fetch, commerceConn = null, now = Date.now() } = {}) {
  const url = new URL(request.url);
  const route = shopRoute(url.pathname);
  if (!route) return null;
  const loaded = await loadShop(env, route.id, now);
  if (!loaded) return null;
  const { spec, login } = loaded;
  // A public store never spends a grant. Otherwise a grant conn (none exists yet), otherwise the preview.
  const conn = spec.source === 'thor' && !spec.publicStore && commerceConn ? await commerceConn({ login, spec }, env).catch(() => null) : null;
  const preview = previewSource(spec);
  const visitor = async () => `ip-${[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request.headers.get('cf-connecting-ip') || 'unknown')))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  // With CONNECTORS_GATEWAY on, a public store is read through connectors.flisk.si as this visitor's guest login (anon-<hex> of the
  // same 16 hex characters visitor() gives). Off, publicThorSource is the path, as before.
  const gateway = gatewayOn(env) && spec.publicStore && !conn?.store ? gatewayThorSource({ env, fetchImpl, store: spec.publicStore, login: `anon-${(await visitor()).slice(3)}`, now }) : null;
  let source = conn?.store ? thorSource({ fetchImpl, conn }) : gateway || (spec.publicStore ? publicThorSource({ fetchImpl, store: spec.publicStore }) : preview);
  const market = conn?.store?.market || (spec.publicStore ? `${spec.publicStore.country}-${spec.publicStore.currency}` : '');
  // A protected Thor project answers with an auth error: the shop falls back to the preview with a plain notice. Never a token.
  let protectedStore = false;
  const guard = (r) => { if (r?.protected) { protectedStore = true; source = preview; } return r; };

  if (route.page === 'api') {
    if (request.method !== 'POST') return null;
    const site = request.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin') return jsonOut(403, { error: 'this only works from the shop itself' });
    if (!['cart-create', 'cart-add-line'].includes(route.op)) return jsonOut(400, { error: 'unknown operation' });
    if (!source.live) return jsonOut(409, { error: 'Cart and checkout are off in preview.' });
    if (source.gateway) return jsonOut(409, { error: 'Cart and checkout are not on connectors.flisk.si yet.' });
    if (await overQuota(env, 'shop', { anon: true, id: await visitor() })) return jsonOut(429, { error: 'the shop is busy, try again tomorrow' });
    const text = await request.text().catch(() => '');
    if (text.length > 2000) return jsonOut(400, { error: 'that request is too big' });
    let body = {};
    try { body = text ? JSON.parse(text) : {}; } catch { return jsonOut(400, { error: 'that request is not valid' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonOut(400, { error: 'that request is not valid' });
    let out;
    if (route.op === 'cart-create') out = guard(await source.cartCreate());
    else {
      const { cartId, variantId, quantity } = body;
      if (!idOk(cartId) || !idOk(variantId) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) return jsonOut(400, { error: 'that request is not valid' });
      out = guard(await source.cartAddLine({ cartId, variantId, quantity }));
    }
    if (protectedStore) return jsonOut(409, { error: PROTECTED_NOTICE });
    return jsonOut(out.error ? 502 : 200, out);
  }
  if (request.method !== 'GET') return null;

  const after = url.searchParams.get('after');
  const data = { live: source.live, market, nonce: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))) };
  if (source.live && (await overQuota(env, 'shop', { anon: true, id: await visitor() }))) return new Response('<!doctype html><title>Shop busy</title><p>The shop is busy. Try again tomorrow.', { status: 429, headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" } });
  let status = 200;
  if (route.page === 'home') {
    const r = guard(await source.products({ spec: spec.collections }));
    data.collections = spec.collections;
    Object.assign(data, r.error ? { error: r.error } : r);
  } else if (route.page === 'collection') {
    if (!spec.collections.some((c) => c.slug === route.slug)) return null;
    const r = guard(await source.products({ collection: route.slug, after: cursorOk(after) ? after : '', spec: spec.collections }));
    data.after = !!after;
    Object.assign(data, r.error ? { error: r.error } : r);
  } else if (route.page === 'product') {
    const r = guard(await source.product(route.handle));
    if (r.error) { data.error = r.error; status = 404; } else data.product = r.product;
  }
  if (protectedStore) {
    // Redraw as the honest preview: no prices, cart off, and the reason.
    for (const k of ['error', 'products', 'pageInfo', 'product', 'note']) delete data[k];
    data.live = false;
    data.notice = PROTECTED_NOTICE;
    if (route.page === 'home' || route.page === 'collection') Object.assign(data, await preview.products({ collection: route.slug }));
    else if (route.page === 'product') Object.assign(data, await preview.product(route.handle).then((r) => (r.error ? { error: r.error } : { product: r.product })));
    status = data.error ? 404 : 200;
  }
  const html = renderShopPage(spec, route, data);
  return new Response(html, { status, headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': shopCsp(data.nonce) } });
}
