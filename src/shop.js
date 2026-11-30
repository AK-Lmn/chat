// A real shop, not a one-page site: a home page, collection pages, product pages and a cart, drawn on the Worker from a small spec.
// The model sends words only ({"shop": {...}}: name, tagline, look, accent, collections). It never sends a product, a price, a
// stock level or a link. The pages are drawn on every request from that spec plus whatever the source (src/shop-source.js) reads:
// a preview with placeholder tiles and no prices, or Thor, live, once login can hand the Worker a grant.
// Prices always come from Thor, and checkout is Thor's own hosted page: we only link to the checkoutUrl Thor gave back.
//
// The pages share the two Flisk looks of src/sites.js (cinematic, editorial) and their inlined fonts. Unlike a /s/ page, a shop page
// has one script (the cart), allowed by a nonce in its own CSP; see docs/shop.md.
import { ACCENTS, LOOKS, cinematicCss, editorialCss, str } from './sites.js';
import { cursorOk, idOk } from './shop-source.js';

// Proposals, not agreed numbers: the spec is capped at 32 KB, and a shop has at most 12 collections.
export const MAX_SHOP_BYTES = 32 * 1024;
export const MAX_COLLECTIONS = 12;
export const PREVIEW_NOTICE = 'Preview: not connected to a Thor store. Prices and checkout appear once your store is connected.';

// What the model is told, added to its instructions after SITE_HELP.
export const SHOP_HELP = `- To make a shop or an online store (a catalog with collections, product pages, a cart and checkout: the user says shop, store, e-commerce or "sell things"), send ONE "shop" action. It is not a "site": a "site" is a one-page website that only shows things. Send words only: {"shop": {"name": "<shop name>", "tagline": "<one line>", "look": "<cinematic|editorial>", "accent": "<flisk|graphite|midnight|forest>", "collections": [{"name": "<collection name>", "blurb": "<one sentence>"}]}} with 2 to 8 collections. Never send products, prices, stock, images, links or contact details: chat draws the pages and the prices come from the user's own Thor store. Before the shop is built, chat itself asks the person whether they have a public Thor store to connect, or want a preview; you only send the action, never ask that yourself and never ask for a token. A shop with no store connected is a preview with placeholder tiles, no prices and checkout switched off; say that plainly after you send the link, and never promise a price or an order.`;

// What chat asks, in plain words, before it builds a shop (the loop shows it with two buttons: connect now, or make a preview).
export const SHOP_ASK = 'No store yet? Make a preview first: it shows sample products, no prices, and checkout is off. Or connect a Thor store: Thor is the shop service that holds products, prices and checkout, and the store has to be public, because protected stores are not supported. Never paste a token anywhere: only the public store ids are needed.';

// True when an ASSISTANT message in the history holds a shop link (of this site when `origin` is given): the shop exists, so a later
// shop action is a change to it and is built without asking again. A link a person pasted does not count. The ask is a UX step, not a
// gate: the page also sends `shopState` (made or asked) computed over the whole chat, because this history is only the last 6 messages.
export const hasShopLink = (history, origin = '') => (Array.isArray(history) ? history : []).some((m) => {
  if (m?.role !== 'assistant') return false;
  const c = String(m?.content ?? '');
  return /\/shop\/[a-f0-9]{16}(?![a-f0-9])/.test(c) && (!origin || c.includes(origin + '/shop/'));
});
// Says whether chat already asked about a store: the page sends 'asked' once it holds this question, so a typed answer ("preview",
// "yes", "make it with candles") builds the preview instead of asking again.
export const SHOP_ASKED = /^No store yet\? Make a preview first/;
// Ask only a client that said it draws the buttons (askShop), and only once per chat.
export const shouldAskShop = ({ askShop = false, shopState = '', history = [], origin = '' } = {}) => askShop === true && shopState !== 'made' && shopState !== 'asked'
  && !hasShopLink(history, origin) && !(Array.isArray(history) && history.some((m) => m?.role === 'assistant' && SHOP_ASKED.test(String(m?.content ?? ''))));

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const slugOf = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const pick = (v, allowed, fallback) => {
  const k = String(v || '').toLowerCase().trim();
  return allowed.includes(k) ? k : fallback;
};

// The model's words, cleaned and cut to size. null when there is no name. Every other field the model sent (a price, a stock level,
// a sku, a currency, a checkoutUrl, an image or any url) is dropped here, because only the fields below are ever copied.
// By default this is the model's input and it never reads raw.store or raw.source: a model-sent shop is always a preview. Only the
// server, reading back a spec it stored itself (loadShop), passes { trusted: true } to keep the store ids the connect flow set.
// An owner-set PUBLIC Thor store: the project slug (it only ever goes in the URL path), the store id, the price channel id, a country and a
// currency. No token, ever. null when any field is missing or has the wrong shape. Only the owner-scoped attach path and loadShop use it.
export const PUBLIC_SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
export function cleanPublicStore(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { slug, storeId, priceChannelId, country, currency } = raw;
  if (typeof slug !== 'string' || !PUBLIC_SLUG.test(slug)) return null;
  if (typeof storeId !== 'string' || !ID.test(storeId) || typeof priceChannelId !== 'string' || !ID.test(priceChannelId)) return null;
  if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country) || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null;
  return { slug, storeId, priceChannelId, country, currency };
}

export function cleanShop(raw, maxBytes = MAX_SHOP_BYTES, { trusted = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = str(raw.name ?? raw.title, 80);
  if (!name) return null;
  const seen = new Set();
  const collections = (Array.isArray(raw.collections) ? raw.collections : []).slice(0, MAX_COLLECTIONS * 2).map((c, i) => {
    const n = str(typeof c === 'string' ? c : c?.name ?? c?.title, 60);
    if (!n) return null;
    // A name with no Latin letters or digits (Cyrillic, CJK) has no ASCII slug: it gets c<position> so the collection is kept.
    const base = slugOf(n);
    let slug = base;
    if (!slug) { let k = i + 1; while (seen.has(`c${k}`)) k++; slug = `c${k}`; }
    if (seen.has(slug)) return null;
    seen.add(slug);
    return { name: n, slug, blurb: str(c?.blurb ?? c?.text, 200) };
  }).filter(Boolean).slice(0, MAX_COLLECTIONS);
  const spec = {
    name,
    tagline: str(raw.tagline, 160),
    look: pick(raw.look, LOOKS, 'cinematic'),
    accent: pick(raw.accent ?? raw.colour ?? raw.color, Object.keys(ACCENTS), 'midnight'),
    collections,
    source: 'preview',
  };
  // Opaque ids of the store, which come from the connect flow and never from a person typing in chat or from the model (only when trusted). Both slug and storeId are needed.
  const st = trusted ? raw.store : null;
  if (st && typeof st === 'object') {
    const store = {};
    for (const k of ['slug', 'storeId', 'channelId', 'market', 'currency']) if (typeof st[k] === 'string' && ID.test(st[k])) store[k] = st[k];
    if (store.slug && store.storeId) {
      spec.store = store;
      if (String(raw.source).toLowerCase() === 'thor') spec.source = 'thor';
    }
  }
  // A public store set by the owner (never read from model input). It makes the source thor; the grant path is not used for it.
  const pub = trusted ? cleanPublicStore(raw.publicStore) : null;
  if (pub) { spec.publicStore = pub; spec.source = 'thor'; }
  return new TextEncoder().encode(JSON.stringify(spec)).length > maxBytes ? null : spec;
}

// /shop/<16 hex>[/collections/<slug> | /products/<handle> | /cart | /api/<op>] -> { id, page, ... }, or null.
// A product handle is Thor's own product id (opaque), so it keeps the characters an id may have.
export const HANDLE = { test: idOk };
export function shopRoute(pathname) {
  const m = /^\/shop\/([a-f0-9]{16})(?:\/(.*))?$/.exec(String(pathname || '').replace(/\/+$/, ''));
  if (!m) return null;
  const id = m[1];
  const rest = m[2] || '';
  if (rest === '') return { id, page: 'home' };
  if (rest === 'cart') return { id, page: 'cart' };
  let x;
  if ((x = /^collections\/([a-z0-9-]{1,40})$/.exec(rest))) return { id, page: 'collection', slug: x[1] };
  if ((x = /^products\/([^/]{1,300})$/.exec(rest))) {
    let handle = '';
    try { handle = decodeURIComponent(x[1]); } catch { return null; }
    return HANDLE.test(handle) ? { id, page: 'product', handle } : null;
  }
  if ((x = /^api\/([a-z-]{1,30})$/.exec(rest))) return { id, page: 'api', op: x[1] };
  return null;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// Only http(s) links, and only https for a picture.
export const safeUrl = (u, httpsOnly = false) => {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' || (!httpsOnly && x.protocol === 'http:') ? x.href : '';
  } catch {
    return '';
  }
};

// The page's own CSP: one script by nonce, calls only to the shop's own proxy, pictures from https, no form can post anywhere.
export const shopCsp = (nonce) =>
  `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src https: data:; font-src data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;

// The cart in the visitor's browser. It keeps the Thor cart id (and the last cart Thor sent back, shown as received) in
// localStorage under the shop id and the market, so a market change starts from no cart and Thor prices again. It talks only to
// this shop's own /api/ routes. The Checkout button is a plain link to the checkoutUrl Thor returned, and only when that is http(s).
export function cartScript() {
  return `(function(){
var root=document.getElementById('shop-root');if(!root)return;
var id=root.getAttribute('data-shop'),market=root.getAttribute('data-market')||'',live=root.getAttribute('data-live')==='1';
var base='/shop/'+id,K='flisk-shop:'+id+':'+market+':';
function get(k){try{return window.localStorage.getItem(k)}catch(e){return null}}
function put(k,v){try{window.localStorage.setItem(k,v)}catch(e){}}
function del(k){try{window.localStorage.removeItem(k)}catch(e){}}
var MK='flisk-shop-market:'+id,was=get(MK);
if(was!==null&&was!==market){del('flisk-shop:'+id+':'+was+':cart');del('flisk-shop:'+id+':'+was+':last')}
put(MK,market);
function last(){try{return JSON.parse(get(K+'last')||'null')}catch(e){return null}}
function api(op,body){return fetch(base+'/api/'+op,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{}),credentials:'same-origin',redirect:'error'}).then(function(r){return r.json().catch(function(){return{error:'The store did not answer.'}})}).catch(function(){return{error:'The store did not answer.'}})}
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}
function safe(u){try{var x=new URL(u);return x.protocol==='https:'||x.protocol==='http:'?x.href:''}catch(e){return''}}
function count(){var c=document.getElementById('cart-count'),l=last();if(c)c.textContent=l&&l.lines&&l.lines.length?String(l.lines.length):l&&l.count>0?String(l.count):''}
function status(t){var s=document.getElementById('shop-status');if(s)s.textContent=t||''}
function draw(cart){var box=document.getElementById('cart');if(!box)return;box.textContent='';
if(!live){box.appendChild(el('p','dim','Cart and checkout are off in preview. They switch on when your Thor store is connected.'));var d=el('button','btn ghost','Checkout');d.disabled=true;box.appendChild(d);return}
if(!cart||((!cart.lines||!cart.lines.length)&&!cart.count)){box.appendChild(el('p','dim','Your cart is empty.'));return}
var ul=el('ul','lines');if(!(cart.lines||[]).length)box.appendChild(el('p','dim',cart.count+' item'+(cart.count===1?'':'s')+' in your cart.'));(cart.lines||[]).forEach(function(l){var li=el('li','line');li.appendChild(el('b','',l.productName||''));li.appendChild(el('span','dim',[l.variantName,'x '+l.quantity].filter(Boolean).join(' · ')));li.appendChild(el('span','amt',l.totalText||''));ul.appendChild(li)});box.appendChild(ul);
if(cart.subtotalText)box.appendChild(el('p','sum','Subtotal '+cart.subtotalText));if(cart.totalText)box.appendChild(el('p','sum tot','Total '+cart.totalText));
var u=safe(cart.checkoutUrl);if(u){var a=el('a','btn','Checkout');a.href=u;a.rel='noopener';box.appendChild(a);box.appendChild(el('p','dim','You pay on the store\\'s own checkout page.'))}}
function ensure(){var c=get(K+'cart');if(c)return Promise.resolve(c);return api('cart-create',{}).then(function(r){if(r.error||!r.cart||!r.cart.id)throw new Error(r.error||'No cart.');put(K+'cart',r.cart.id);put(K+'last',JSON.stringify(r.cart));return r.cart.id})}
function add(btn){var v=btn.getAttribute('data-variant'),q=document.getElementById('qty'),n=q?parseInt(q.value,10):1;
var sel=document.getElementById('variant');if(sel&&sel.value)v=sel.value;
if(!v||!(n>=1&&n<=10000)){status('Pick a quantity from 1 to 10000.');return}
btn.disabled=true;status('Adding...');
ensure().then(function(cid){return api('cart-add-line',{cartId:cid,variantId:v,quantity:n})}).then(function(r){if(r.error||!r.cart)throw new Error(r.error||'Not added.');put(K+'last',JSON.stringify(r.cart));put(K+'cart',r.cart.id);count();status('Added. ');var a=document.getElementById('to-cart');if(a)a.hidden=false}).catch(function(e){del(K+'cart');status(String(e&&e.message||'Not added.'))}).then(function(){btn.disabled=false})}
document.addEventListener('click',function(e){var b=e.target&&e.target.closest?e.target.closest('[data-add]'):null;if(b&&live&&!b.disabled)add(b)});
count();draw(last());
})();`;
}

// ---- pages ----
const NAV_LABEL = { cart: 'Cart' };
const shopCss = (s) => `
.w{max-width:1200px;margin:0 auto;padding:0 clamp(20px,4vw,40px)}
nav{position:static!important;display:block!important;padding:0!important;border-bottom:1px solid var(--line)}nav .w{display:flex;align-items:center;justify-content:space-between;height:68px}
.navr{display:flex;gap:22px;align-items:center}
main.shop{padding:clamp(28px,5vw,56px) 0 clamp(60px,10vw,110px);min-height:60vh}
.crumbs{font-size:13px;color:var(--dim);margin:0 0 18px}.crumbs a{text-decoration:none}.crumbs a:hover{color:var(--ink)}
.banner{border:1px solid var(--line);padding:12px 16px;margin:0 0 28px;font-size:14px;color:var(--dim)}.banner b{color:var(--ink);font-weight:500}
.sh1{font-weight:300;font-size:clamp(38px,6vw,76px);line-height:1;letter-spacing:-.04em;margin:0 0 14px;max-width:16ch}
.sh2{font-weight:400;font-size:clamp(22px,2.6vw,30px);letter-spacing:-.02em;margin:48px 0 18px}
.dim{color:var(--dim)}.lead2{font-size:clamp(17px,1.8vw,21px);color:var(--dim);max-width:46ch;margin:0 0 30px}
.cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:1px;background:var(--line);border:1px solid var(--line);margin:0}
.col{background:var(--bg);padding:26px 22px;text-decoration:none;display:block}.col:hover{background:var(--sf,rgba(255,255,255,.04))}.col b{display:block;font-weight:400;font-size:20px;margin-bottom:6px}.col span{color:var(--dim);font-size:14px}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr));gap:22px;margin:0;padding:0;list-style:none}
.tile{text-decoration:none;display:block}.tile .art{aspect-ratio:4/5;background:var(--sf,rgba(255,255,255,.04));border:1px solid var(--line);display:flex;align-items:center;justify-content:center;overflow:hidden}
.tile img,.pimg img{width:100%;height:100%;object-fit:cover;display:block}.tile svg,.pimg svg{width:56%;height:auto;opacity:.5}
.tile b{display:block;font-weight:400;font-size:17px;margin-top:12px}.tile .pr{display:block;font-size:15px;margin-top:2px}
.pg{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(24px,5vw,64px);align-items:start}
.pimg{aspect-ratio:1/1;background:var(--sf,rgba(255,255,255,.04));border:1px solid var(--line);display:flex;align-items:center;justify-content:center;overflow:hidden}
.pg h1{font-weight:300;font-size:clamp(30px,4vw,48px);letter-spacing:-.03em;line-height:1.05;margin:0 0 12px}
.pg .price{font-size:26px;margin:0 0 18px}.pg p{max-width:52ch}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:20px 0}
select,input[type=number]{font:inherit;color:inherit;background:transparent;border:1px solid var(--line);padding:10px 12px;border-radius:0}input[type=number]{width:90px}
button.btn{cursor:pointer;font:inherit}button.btn[disabled]{opacity:.45;cursor:not-allowed}
.pager{display:flex;justify-content:space-between;margin-top:34px;font-size:15px}
.lines{list-style:none;margin:0 0 18px;padding:0;border-top:1px solid var(--line)}.line{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1.4fr) auto;gap:16px;padding:16px 0;border-bottom:1px solid var(--line);align-items:baseline}
.sum{margin:6px 0;text-align:right}.tot{font-size:22px}
@media (max-width:720px){.pg{grid-template-columns:1fr}.line{grid-template-columns:1fr auto}.line .dim{grid-column:1}}
`;

// A placeholder picture for a preview tile: a plain outline, no text, no price.
const ART = '<svg viewBox="0 0 100 100" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="22" y="30" width="56" height="48" rx="4"/><path d="M36 30v-6a14 14 0 0 1 28 0v6"/></svg>';
const imgOrArt = (src, alt) => (safeUrl(src, true) ? `<img src="${esc(safeUrl(src, true))}" alt="${esc(clip(alt, 120))}" loading="lazy" referrerpolicy="no-referrer">` : ART);

function tiles(base, products) {
  if (!products?.length) return '<p class="dim">Nothing here just yet.</p>';
  return `<ul class="tiles">${products.map((p) => `<li><a class="tile" href="${base}/products/${encodeURIComponent(p.handle || p.id)}"><div class="art">${imgOrArt(p.image, p.imageAlt || p.name)}</div><b>${esc(clip(p.name, 120))}</b>${p.priceText ? `<span class="pr">${esc(clip(p.priceText, 40))}</span>` : ''}</a></li>`).join('')}</ul>`;
}

// route: { id, page, slug?, handle? }.
// data: { live: bool, collections, products, pageInfo, collection, product, error, after } as read by the source. When live is not true
// (the preview, or a Thor shop with no grant) the page says so, shows no price and switches the cart and checkout off.
export function renderShopPage(spec, route, data = {}) {
  const live = data.live === true;
  const base = `/shop/${route.id}`;
  const market = data.market ?? spec.store?.market ?? '';
  const cols = data.collections || spec.collections || [];
  const col = route.slug ? cols.find((c) => c.slug === route.slug) : null;
  let title = spec.name;
  let body = '';
  const banner = live ? '' : data.notice ? `<p class="banner"><b>Preview.</b> ${esc(clip(data.notice, 200))}</p>` : `<p class="banner"><b>Preview.</b> ${esc(PREVIEW_NOTICE.replace(/^Preview: /, ''))}</p>`;
  const err = data.error ? `<p class="banner">${esc(clip(data.error, 200))}</p>` : '';
  const crumbs = (...parts) => `<p class="crumbs"><a href="${base}">${esc(spec.name)}</a>${parts.map((p) => ` / ${p}`).join('')}</p>`;

  if (route.page === 'home') {
    body = `${banner}${err}<h1 class="sh1">${esc(spec.name)}</h1>${spec.tagline ? `<p class="lead2">${esc(spec.tagline)}</p>` : ''}
${cols.length ? `<h2 class="sh2">Collections</h2><div class="cols">${cols.map((c) => `<a class="col" href="${base}/collections/${esc(c.slug)}"><b>${esc(c.name)}</b>${c.blurb ? `<span>${esc(c.blurb)}</span>` : ''}</a>`).join('')}</div>` : ''}
<h2 class="sh2">${live ? 'Products' : 'Sample tiles'}</h2>${tiles(base, data.products)}${pager(base, '', data.pageInfo, data.after)}`;
  } else if (route.page === 'collection') {
    title = `${col?.name || 'Collection'} · ${spec.name}`;
    body = `${crumbs(esc(col?.name || 'Collection'))}${banner}${err}<h1 class="sh1">${esc(col?.name || 'Collection')}</h1>${col?.blurb ? `<p class="lead2">${esc(col.blurb)}</p>` : ''}${data.note ? `<p class="banner">${esc(clip(data.note, 200))}</p>` : ''}${tiles(base, data.products)}${pager(base, `/collections/${esc(route.slug)}`, data.pageInfo, data.after)}`;
  } else if (route.page === 'product') {
    const p = data.product;
    if (!p) {
      body = `${crumbs('Product')}${banner}<h1 class="sh1">Not found</h1><p class="dim">${esc(clip(data.error, 200) || 'This product is not available.')}</p>`;
    } else {
      title = `${p.name} · ${spec.name}`;
      const vs = p.variants || [];
      const first = vs[0];
      const picker = vs.length > 1 ? `<select id="variant" aria-label="Option">${vs.map((v) => `<option value="${esc(v.id)}"${v.available === false ? ' disabled' : ''}>${esc(clip(v.name, 80))}${v.priceText ? ` · ${esc(clip(v.priceText, 40))}` : ''}</option>`).join('')}</select>` : '';
      const price = first?.priceText || p.priceText;
      body = `${crumbs(esc(clip(p.name, 120)))}${banner}${err}<div class="pg"><div class="pimg">${imgOrArt(p.image, p.imageAlt || p.name)}</div><div><h1>${esc(clip(p.name, 160))}</h1>${live && price ? `<p class="price">${esc(clip(price, 40))}</p>` : ''}${p.description ? `<p class="dim">${esc(clip(p.description, 1200))}</p>` : ''}
<div class="row">${picker}<input id="qty" type="number" min="1" max="10000" value="1" aria-label="Quantity"${live ? '' : ' disabled'}><button class="btn" type="button" data-add data-variant="${esc(first?.id || '')}"${live && vs.some((v) => v.available !== false) ? '' : ' disabled'}>Add to cart</button></div>
<p class="dim" id="shop-status" role="status"></p><p id="to-cart" hidden><a class="btn ghost" href="${base}/cart">View cart</a></p>${live ? '' : '<p class="dim">Adding to the cart is off in preview.</p>'}</div></div>`;
    }
  } else if (route.page === 'cart') {
    title = `Cart · ${spec.name}`;
    body = `${crumbs('Cart')}${banner}<h1 class="sh1">Your cart</h1><div id="cart"><noscript><p class="dim">The cart needs JavaScript.</p></noscript></div><p class="dim" id="shop-status" role="status"></p>`;
  }

  const css = spec.look === 'editorial' ? editorialCss(spec).replace('background:PIC;', 'background:var(--sf);') : cinematicCss(spec, false);
  const theme = spec.look === 'editorial' ? '#EEECE5' : ACCENTS[spec.accent][4];
  const nav = `<nav><div class="w"><a class="mark" href="${base}">${esc(spec.name)}</a><span class="navr"><a class="nl" href="${base}/cart">${NAV_LABEL.cart} <span id="cart-count"></span></a></span></div></nav>`;
  const foot = `<footer><div class="w"><span>© ${esc(spec.name)}</span><span>Made with <a href="https://chat.flisk.si">Flisk Chat</a></span></div></footer>`;
  const script = data.nonce ? `<script nonce="${esc(data.nonce)}">${cartScript()}</script>` : '';
  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="${theme}"><meta name="robots" content="noindex"><title>${esc(clip(title, 120))}</title><style>${css}${shopCss(spec)}</style></head>`;
  return `${head}<body><div id="shop-root" data-shop="${esc(route.id)}" data-market="${esc(market)}" data-live="${live ? '1' : '0'}">${nav}<main class="shop w">${body}</main>${foot}</div>${script}</body></html>`;
}

function pager(base, path, pageInfo, after) {
  if (!pageInfo?.hasNext || !cursorOk(pageInfo.endCursor)) return '';
  return `<div class="pager"><span class="dim">${after ? 'More' : ''}</span><a class="nl" href="${base}${path}?after=${encodeURIComponent(pageInfo.endCursor)}">Next →</a></div>`;
}
