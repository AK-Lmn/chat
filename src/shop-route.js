// The /shop/<id> routes (src/shop.js draws the pages, src/shop-source.js reads the products). Returns a Response, or null when there is
// no such shop or page, so the caller answers with its own 404 page.
//   GET  /shop/<id>  /collections/<slug>  /products/<handle>  /cart
//   POST /shop/<id>/api/cart-create | cart-add-line   the cart's only calls to Thor, through this Worker; refused in preview.
// The shop is one row of the sites table with the id "shop-<id>", holding the spec as JSON, so there is no new table. A /s/ page can never
// be a shop and a /shop/ page can never be a site: the ids differ, and each route reads only its own kind.
import { overQuota } from './limits.js';
import { MAX_SHOP_BYTES, cleanShop, renderShopPage, shopCsp, shopRoute } from './shop.js';
import { previewSource, thorSource } from './shop-source.js';

const SHOP_DAYS = 7; // open decision: a shop that lasts is a poor fit for 7 days, see docs/shop.md
const ID = /^[A-Za-z0-9_.:~/-]{1,200}$/;
const CURSOR = /^[\w=+/.:~-]{1,512}$/;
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
  const conn = spec.source === 'thor' && commerceConn ? await commerceConn({ login, spec }, env).catch(() => null) : null;
  const source = conn?.store ? thorSource({ fetchImpl, conn }) : previewSource(spec);
  const visitor = async () => `ip-${[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request.headers.get('cf-connecting-ip') || 'unknown')))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('')}`;

  if (route.page === 'api') {
    if (request.method !== 'POST') return null;
    const site = request.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin') return jsonOut(403, { error: 'this only works from the shop itself' });
    if (!['cart-create', 'cart-add-line'].includes(route.op)) return jsonOut(400, { error: 'unknown operation' });
    if (!source.live) return jsonOut(409, { error: 'Cart and checkout are off in preview.' });
    if (await overQuota(env, 'shop', { anon: true, id: await visitor() })) return jsonOut(429, { error: 'the shop is busy, try again tomorrow' });
    const text = await request.text().catch(() => '');
    if (text.length > 2000) return jsonOut(400, { error: 'that request is too big' });
    let body = {};
    try { body = text ? JSON.parse(text) : {}; } catch { return jsonOut(400, { error: 'that request is not valid' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonOut(400, { error: 'that request is not valid' });
    let out;
    if (route.op === 'cart-create') out = await source.cartCreate();
    else {
      const { cartId, variantId, quantity } = body;
      if (typeof cartId !== 'string' || !ID.test(cartId) || typeof variantId !== 'string' || !ID.test(variantId) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) return jsonOut(400, { error: 'that request is not valid' });
      out = await source.cartAddLine({ cartId, variantId, quantity });
    }
    return jsonOut(out.error ? 502 : 200, out);
  }
  if (request.method !== 'GET') return null;

  const after = url.searchParams.get('after');
  const data = { live: source.live, market: conn?.store?.market || '', nonce: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))) };
  if (source.live && (await overQuota(env, 'shop', { anon: true, id: await visitor() }))) return new Response('<!doctype html><title>Shop busy</title><p>The shop is busy. Try again tomorrow.', { status: 429, headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" } });
  let status = 200;
  if (route.page === 'home') {
    const r = await source.products({ spec: spec.collections });
    data.collections = spec.collections;
    Object.assign(data, r.error ? { error: r.error } : r);
  } else if (route.page === 'collection') {
    if (!spec.collections.some((c) => c.slug === route.slug)) return null;
    const r = await source.products({ collection: route.slug, after: after && CURSOR.test(after) ? after : '', spec: spec.collections });
    data.after = !!after;
    Object.assign(data, r.error ? { error: r.error } : r);
  } else if (route.page === 'product') {
    const r = await source.product(route.handle);
    if (r.error) { data.error = r.error; status = 404; } else data.product = r.product;
  }
  const html = renderShopPage(spec, route, data);
  return new Response(html, { status, headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': shopCsp(data.nonce) } });
}
