// The owner dialog for a public Thor store: pure logic (web/src/shop-store.js), its agreement with the server's cleanPublicStore, and its words in every language.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from '../web/node_modules/react/index.js';
import { renderToString } from '../web/node_modules/react-dom/server.js';
import { EMPTY, MSG, attachStore, connect, create, createShop, detachStore, disconnect, initial, load, normalize, reduce, shopIdOf, shopLinkOf, storeStatus, validateStore } from '../web/src/shop-store.js';
import { BOOT } from '../web/src/api.js';
// Another test file may leave a fake `window` behind, and the UI kit then wants requestAnimationFrame when it loads.
globalThis.requestAnimationFrame ??= () => 0;
const { ShopStoreBody } = await import('../web/src/ShopStore.jsx');
import { SHOP_ASK, cleanPublicStore } from '../src/shop.js';
import { UK } from '../src/i18n.js';
import { JA } from '../src/i18n-ja.js';

const OK = { slug: 'hearth-demo', storeId: 'st_1', priceChannelId: 'pc-1', country: 'DE', currency: 'EUR' };
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('validateStore', () => {
  test('a good store passes; codes are upper-cased and fields trimmed', () => {
    expect(validateStore(OK)).toEqual({ store: OK, errors: {} });
    expect(validateStore({ ...OK, slug: ' hearth-demo ', country: 'de', currency: 'eur' }).store).toEqual(OK);
  });
  test('every empty field has its own message and no store', () => {
    const v = validateStore(EMPTY);
    expect(v.store).toBeNull();
    expect(Object.keys(v.errors).sort()).toEqual(['country', 'currency', 'priceChannelId', 'slug', 'storeId']);
  });
  test('agrees with the server on a table of good and bad values', () => {
    const cases = [OK, { ...OK, slug: 'Evil' }, { ...OK, slug: 'a/../b' }, { ...OK, slug: '-x' }, { ...OK, slug: 'a'.repeat(64) }, { ...OK, storeId: 'x y' }, { ...OK, storeId: 'a'.repeat(65) },
      { ...OK, priceChannelId: '../x' }, { ...OK, country: 'DEU' }, { ...OK, country: 'D1' }, { ...OK, currency: 'EURO' }, { ...OK, currency: '' }, { ...OK, slug: 'a@b' }];
    for (const c of cases) expect(!!validateStore(c).store, JSON.stringify(c)).toBe(!!cleanPublicStore(normalize(c)));
  });
  test('there is no token field, and a token-looking value is rejected as an id', () => {
    expect(Object.keys(EMPTY)).toEqual(['slug', 'storeId', 'priceChannelId', 'country', 'currency']);
    expect(validateStore({ ...OK, storeId: 'Bearer abc' }).errors.storeId).toBeTruthy();
  });
});

describe('shopIdOf', () => {
  test('reads the id from a shop link and nothing else', () => {
    expect(shopIdOf('https://chat.flisk.si/shop/0123456789abcdef')).toBe('0123456789abcdef');
    expect(shopIdOf('/shop/0123456789abcdef/cart')).toBe('0123456789abcdef');
    expect(shopIdOf('https://chat.flisk.si/s/0123456789abcdef')).toBe('');
    expect(shopIdOf('https://chat.flisk.si/shop/xyz')).toBe('');
    expect(shopIdOf('https://chat.flisk.si/shop/0123456789abcdef0')).toBe('');
    expect(shopIdOf('')).toBe('');
  });
  test('the Connect a store button is for same-site /shop/<16 hex> links only', () => {
    const o = 'https://chat.flisk.si';
    expect(shopLinkOf(`${o}/shop/0123456789abcdef`, o)).toBe('0123456789abcdef');
    expect(shopLinkOf('/shop/0123456789abcdef/cart', o)).toBe('0123456789abcdef');
    for (const u of ['https://evil.test/shop/0123456789abcdef', `${o}/s/0123456789abcdef`, `${o}/shop/short`, `${o}/`, 'https://x.test', 'not a url', '', `${o}/shop/0123456789abcdef0`]) expect(shopLinkOf(u, o), u).toBe('');
  });
  test('shopIdOf never throws on odd input, unicode or newlines', () => {
    for (const u of ['\n/shop/0123456789abcdef', '/shop/0123456789abcdef\n', '/shop/０１２３４５６７８９abcdef', '/shop/%0a0123456789abcdef', '\u0000', 'http://[', '/shop/0123456789abcdef%2f..']) expect(() => shopIdOf(u)).not.toThrow();
    expect(shopIdOf('/shop/０１２３４５６７８９abcdef')).toBe('');
  });
});

describe('attachStore / detachStore', () => {
  const fake = (status, body) => { const calls = []; return { calls, f: async (u, init) => { calls.push({ u, body: JSON.parse(init.body) }); return new Response(JSON.stringify(body), { status }); } }; };
  test('attach posts the shop and store; detach posts detach: true and no store', async () => {
    const a = fake(200, { ok: true, source: 'thor' });
    expect(await attachStore('0123456789abcdef', OK, a.f)).toEqual({ ok: true, source: 'thor', changed: undefined, grant: false, store: null });
    expect(a.calls[0].u).toBe('/api/shop-store');
    expect(a.calls[0].body).toEqual({ shop: '0123456789abcdef', store: OK });
    const d = fake(200, { ok: true, source: 'preview' });
    expect(await detachStore('0123456789abcdef', d.f)).toEqual({ ok: true, source: 'preview', changed: undefined, grant: false, store: null });
    expect(d.calls[0].body).toEqual({ shop: '0123456789abcdef', detach: true });
  });
  test('a server error is shown as sent; a bad body and a dead network get plain messages', async () => {
    expect(await attachStore('x', OK, fake(404, { error: 'no such shop of yours' }).f)).toEqual({ error: 'no such shop of yours' });
    expect((await attachStore('x', OK, fake(500, 'nope').f)).error).toBe('The store could not be saved. Try again.');
    expect((await attachStore('x', OK, async () => { throw new Error('down'); })).error).toMatch(/Could not reach Chat/);
  });
});


// A fake server for the dialog: the same answers as attachPublicStore, kept in memory per shop.
function server(shops = {}) {
  const calls = [];
  const f = async (u, init) => {
    const b = JSON.parse(init.body); calls.push(b);
    const shop = shops[b.shop];
    if (!shop) return new Response(JSON.stringify({ error: 'no such shop of yours' }), { status: 404 });
    const view = (changed) => new Response(JSON.stringify({ ok: true, source: shop.store ? 'thor' : 'preview', changed, grant: false, store: shop.store }));
    if (b.status) return view(false);
    if (b.detach) { const had = !!shop.store; shop.store = null; return view(had); }
    shop.store = { slug: b.store.slug, country: b.store.country, currency: b.store.currency }; return view(true);
  };
  return { calls, f };
}
const harness = (shop, fetchImpl, now = () => shop) => {
  const h = { state: initial() };
  h.dispatch = (a) => { h.state = reduce(h.state, a); };
  h.connect = () => connect({ shop, state: h.state, dispatch: h.dispatch, current: now, fetchImpl });
  h.disconnect = () => disconnect({ shop, dispatch: h.dispatch, current: now, fetchImpl });
  h.load = () => load({ shop, dispatch: h.dispatch, current: now, fetchImpl });
  h.fill = (f) => { for (const [key, value] of Object.entries(f)) h.dispatch({ type: 'field', key, value }); };
  return h;
};
const A = '0123456789abcdef', B = 'fedcba9876543210';

describe('the dialog: Connect and Disconnect with a fake server', () => {
  test('Connect with an empty form sends nothing and names the first bad field', async () => {
    const sv = server({ [A]: { store: null } });
    const h = harness(A, sv.f);
    expect(await h.connect()).toEqual({ invalid: 'slug' });
    expect(sv.calls.length).toBe(0);
    expect(Object.keys(h.state.errors).length).toBe(5);
  });
  test('Connect posts the cleaned store, says what was saved (not that it works), clears the form and shows the slug', async () => {
    const sv = server({ [A]: { store: null } });
    const h = harness(A, sv.f);
    h.fill({ ...OK, country: 'de' });
    await h.connect();
    expect(sv.calls).toEqual([{ shop: A, store: OK }]);
    expect(h.state.done).toBe(MSG.saved);
    expect(MSG.saved).not.toMatch(/^Connected/);
    expect(h.state.f).toEqual(EMPTY);
    expect(h.state.status).toEqual({ kind: 'public', store: { slug: 'hearth-demo', country: 'DE', currency: 'EUR' } });
  });
  test('Disconnect works with an empty form, and on a shop with nothing connected says so', async () => {
    const sv = server({ [A]: { store: { slug: 'x', country: 'DE', currency: 'EUR' } } });
    const h = harness(A, sv.f);
    await h.disconnect();
    expect(sv.calls).toEqual([{ shop: A, detach: true }]);
    expect(h.state.done).toBe(MSG.detached);
    expect(h.state.status).toEqual({ kind: 'preview' });
    await h.disconnect();
    expect(h.state.done).toBe(MSG.nothing);
  });
  test('a server error is shown and nothing is marked saved; a busy dialog disables the buttons', async () => {
    const h = harness('zzz', server({}).f);
    h.fill(OK);
    h.dispatch({ type: 'busy' });
    expect(h.state.busy).toBe(true);
    await h.connect();
    expect(h.state).toMatchObject({ busy: false, err: 'no such shop of yours', done: '' });
  });
  test('opening for another shop starts clean, and a late answer for the old shop is dropped', async () => {
    const sv = server({ [A]: { store: { slug: 'a-shop', country: 'DE', currency: 'EUR' } }, [B]: { store: null } });
    let shown = A;
    const h = harness(A, sv.f, () => shown);
    h.fill(OK);
    const late = h.load();
    shown = B; // the dialog moved to another shop
    h.dispatch({ type: 'reset' });
    await late;
    expect(h.state).toEqual(initial());
    const hb = harness(B, sv.f);
    await hb.load();
    expect(hb.state.f).toEqual(EMPTY);
    expect(hb.state.status).toEqual({ kind: 'preview' });
    expect((await storeStatus(A, sv.f)).store.slug).toBe('a-shop');
  });
});

describe('ShopStoreBody', () => {
  const props = (over = {}) => ({ s: initial(), signedIn: true, inputs: {}, onField() {}, onConnect() {}, onDisconnect() {}, onClose() {}, ...over });
  const html = (p) => renderToString(createElement(ShopStoreBody, p));
  const buttons = (p) => { const out = {}; (function walk(n) { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach(walk); if (n.props?.label && 'onClick' in (n.props || {})) out[n.props.label] = n.props; walk(n.props?.children); })(ShopStoreBody(p)); return out; };
  test('signed out: says sign-in is needed and offers no form or button to connect', () => {
    const h = html(props({ signedIn: false }));
    expect(h).toContain('needs GitHub sign-in');
    expect(h).toContain('/auth/start');
    expect(h).not.toContain('Connect store');
    expect(h).not.toContain('<input');
  });
  test('signed in: five text fields, no password field, the protected and no-token notes, and an honest status', () => {
    const h = html(props());
    expect((h.match(/<input/g) || []).length).toBe(5);
    expect(h).not.toContain('type="password"');
    expect(h).toContain('Protected stores are not supported');
    expect(h).toContain('Never paste a token here');
    expect(h).toContain('cannot check out');
    expect(h).not.toContain('Prices always come from Thor');
    expect(h).toContain(MSG.checking);
    const preview = html(props({ s: { ...initial(), status: { kind: 'preview' } } }));
    expect(preview).toContain('Preview only');
    const live = html(props({ s: { ...initial(), status: { kind: 'public', store: { slug: 'hearth-demo', country: 'DE', currency: 'EUR' } } } }));
    expect(live).toContain('Store ids saved:');
    expect(live).toContain('Not checked against Thor.');
    expect(live).not.toContain('Connected store');
    expect(live).toContain('hearth-demo');
  });
  test('field errors go through the input status, which is what marks it invalid', () => {
    const h = html(props({ s: { ...initial(), errors: { slug: 'Enter the project slug.' } } }));
    expect(h).toContain('Enter the project slug.');
    expect(h).toMatch(/aria-invalid="true"|aria-describedby/);
  });
  test('Disconnect is enabled only when a public store is attached; both are off while busy', () => {
    expect(buttons(props())['Disconnect store'].isDisabled).toBe(true);
    expect(buttons(props({ s: { ...initial(), status: { kind: 'preview' } } }))['Disconnect store'].isDisabled).toBe(true);
    const on = { ...initial(), status: { kind: 'public', store: { slug: 'x', country: 'DE', currency: 'EUR' } } };
    expect(buttons(props({ s: on }))['Disconnect store'].isDisabled).toBe(false);
    const busy = buttons(props({ s: { ...on, busy: true } }));
    expect(busy['Disconnect store'].isDisabled).toBe(true);
    expect(busy['Connect store'].isDisabled).toBe(true);
  });
  test('the buttons are wired to Connect, Disconnect and Close', () => {
    const hits = [];
    const b = buttons(props({ onConnect: () => hits.push('connect'), onDisconnect: () => hits.push('disconnect'), onClose: () => hits.push('close') }));
    b['Connect store'].onClick(); b['Disconnect store'].onClick(); b.Close.onClick();
    expect(hits).toEqual(['connect', 'disconnect', 'close']);
  });
  test('BOOT.login decides nothing here: the body takes signedIn as given', () => {
    BOOT.login = 'ada';
    try { expect(html(props({ signedIn: false }))).toContain('Sign in with GitHub'); } finally { delete BOOT.login; }
  });
});

describe('words', () => {
  // Every English string the owner can see: the dialog, its validation, the messages, and every error the route can answer.
  const errorsIn = (src) => [...src.matchAll(/error: '((?:[^'\\]|\\.)+)'/g)].map((m) => m[1].replace(/\\'/g, "'"));
  const serverErrors = () => {
    const idx = read('../src/index.js');
    const at = idx.indexOf("path === '/api/shop-store'");
    // from the checks every /api/ call goes through to the end of the shop-store block
    const block = idx.slice(idx.lastIndexOf("if (path.startsWith('/api/'))", at), idx.indexOf("path === '/api/review-ai'", at));
    const route = read('../src/shop-route.js');
    const fn = route.slice(route.indexOf('export async function attachPublicStore'), route.indexOf('// commerceConn('));
    return [...errorsIn(block), ...errorsIn(fn)];
  };
  test('the error lists are really read from the source', () => {
    const e = serverErrors();
    for (const k of ['sign in first', 'this only works from chat itself', 'that is not a shop id', 'send the store ids', 'attaching a store needs GitHub sign-in', 'store limit for today', 'no such shop of yours']) expect(e, k).toContain(k);
    expect(e.length).toBeGreaterThanOrEqual(9);
  });
  test('every English string of the dialog, its validation and the server errors has Ukrainian and Japanese', () => {
    const strings = new Set(serverErrors());
    for (const f of [{}, { slug: 'A', storeId: '!', priceChannelId: '!', country: '1', currency: '1' }]) for (const e of Object.values(validateStore(f).errors)) strings.add(e);
    for (const m of Object.values(MSG)) strings.add(m);
    const js = read('../web/src/shop-store.js');
    for (const m of js.matchAll(/error: '((?:[^'\\]|\\.)+)'|: '((?:[^'\\]|\\.)+)'\s*\}\s*;?\s*\}/g)) if (m[1]) strings.add(m[1]);
    const jsx = read('../web/src/ShopStore.jsx');
    for (const m of jsx.matchAll(/\['\w+', '([^']+)', '[^']*'\]/g)) strings.add(m[1]);
    for (const m of jsx.matchAll(/label="([^"]+)"/g)) strings.add(m[1]);
    for (const m of jsx.matchAll(/<(?:Heading|Text)[^>]*>([^<{]+)<\/(?:Heading|Text)>/g)) strings.add(m[1].trim());
    for (const m of jsx.matchAll(/<>([^<{]+)<b>/g)) strings.add(m[1].trim());
    // the ask-first card and the shop-link card in App.jsx: buttons, tips and texts
    for (const m of read('../web/src/App.jsx').matchAll(/<Tip text="((?:Use a public Thor|See the shop with sample)[^"]*)"/g)) strings.add(m[1]);
    strings.add('Connect now');
    strings.add('Make a preview');
    strings.add('Saved with your Thor store ids. Products and prices come from Thor if the store is public. A protected store shows the preview; a wrong id shows an error instead of products.');
    strings.add('Sign in to connect');
    strings.add('Connecting a store needs GitHub sign-in. A preview works without it.');
    strings.add('See the shop with sample products. No prices, checkout is off.');
    strings.add(MSG.pending);
    strings.add(SHOP_ASK);
    strings.add('The shop could not be made. Try again.');
    strings.add('that shop has no name');
    strings.add('Shop');
    strings.add('Sample products until a public Thor store is connected. Connecting works on your own shops only.');
    strings.add('Show products from a Thor store, if its project allows anonymous access.');
    for (const s of strings) { expect(UK[s], 'uk: ' + s).toBeTruthy(); expect(JA[s], 'ja: ' + s).toBeTruthy(); }
    expect(strings.size).toBeGreaterThan(30);
  });
  test('the dialog marks its fire-and-forget load as void, so a rejected promise is never silently dropped by accident', () => {
    expect(read('../web/src/ShopStore.jsx')).toMatch(/\bvoid load\(/);
  });
  test('the dialog says no token, protected stores unsupported, and GitHub sign-in', () => {
    const jsx = read('../web/src/ShopStore.jsx');
    expect(jsx).toContain('Protected stores are not supported');
    expect(jsx).toContain('Never paste a token here');
    expect(jsx).toContain('needs GitHub sign-in');
    expect(jsx).not.toMatch(/type="password"/);
  });
});

describe('ask first: the dialog makes the shop already attached', () => {
  const spec = { name: 'Hearth', collections: [{ name: 'Candles', slug: 'candles', blurb: '' }], source: 'preview' };
  const okFetch = (calls) => async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ ok: true, url: 'https://chat.flisk.si/shop/0123456789abcdef', source: 'thor' }), { status: 200 }); };
  test('createShop sends the spec and the ids to /api/shop-create, and never anything like a token', async () => {
    const calls = [];
    const r = await createShop(spec, OK, okFetch(calls));
    expect(r).toEqual({ ok: true, url: 'https://chat.flisk.si/shop/0123456789abcdef', source: 'thor' });
    expect(calls[0].url).toBe('/api/shop-create');
    expect(calls[0].body).toEqual({ spec, store: OK });
    const none = [];
    await createShop(spec, null, okFetch(none));
    expect(none[0].body).toEqual({ spec });
  });
  test('create validates first (no call on bad ids), then calls onCreated with the link', async () => {
    const calls = [];
    const seen = [];
    const dispatch = (a) => seen.push(a);
    const bad = await create({ spec, state: { f: { ...EMPTY } }, dispatch, fetchImpl: okFetch(calls) });
    expect(bad.invalid).toBe('slug');
    expect(calls).toHaveLength(0);
    let made = null;
    const good = await create({ spec, state: { f: { ...OK } }, dispatch, onCreated: (r) => { made = r; }, fetchImpl: okFetch(calls) });
    expect(good.ok).toBe(true);
    expect(made.url).toContain('/shop/0123456789abcdef');
    expect(calls).toHaveLength(1);
  });
  test('a server error is shown as sent and the dialog stays open', async () => {
    const dispatch = (a) => dispatch.seen.push(a);
    dispatch.seen = [];
    const r = await create({ spec, state: { f: { ...OK } }, dispatch, fetchImpl: async () => new Response(JSON.stringify({ error: 'attaching a store needs GitHub sign-in' }), { status: 403 }) });
    expect(r.error).toBe('attaching a store needs GitHub sign-in');
    expect(dispatch.seen.at(-1)).toEqual({ type: 'failed', error: 'attaching a store needs GitHub sign-in' });
  });
  test('creating mode: no Disconnect, says the shop is made on connect, a Thor store must exist first, never paste a token; guests see sign-in', () => {
    const props = { s: initial(), inputs: {}, onField() {}, onConnect() {}, onDisconnect() {}, onClose() {} };
    const h = renderToString(createElement(ShopStoreBody, { ...props, signedIn: true, creating: true }));
    expect(h).toContain('Make my shop with this store');
    expect(h).not.toContain('Disconnect store');
    expect(h).toContain(MSG.pending);
    expect(h).toContain('npx create-thor-store');
    expect(h).toContain('Never paste a token here');
    expect(renderToString(createElement(ShopStoreBody, { ...props, signedIn: false, creating: true }))).toContain('Sign in with GitHub');
  });
  test('chat events: shopask puts the spec on the turn, the answer is the question, and nothing else is invented', async () => {
    const { applyEv, newTurn } = await import('../web/src/events.js');
    const t = applyEv(applyEv(newTurn('shop'), { type: 'shopask', spec }), { type: 'answer', text: SHOP_ASK });
    expect(t.shopAsk).toEqual(spec);
    expect(t.answer).toBe(SHOP_ASK);
    expect(applyEv(newTurn('x'), { type: 'shopask', spec: 'nope' }).shopAsk).toBeUndefined();
  });
  test('the question card: an owner can connect, a guest is told to sign in; the finished card no longer shows the question', async () => {
    const { Answer } = await import('../web/src/App.jsx');
    const { newTurn } = await import('../web/src/events.js');
    const asked = { ...newTurn('shop'), answer: SHOP_ASK, shopAsk: spec };
    const draw = (t) => renderToString(createElement(Answer, { t, onShopStore: () => {}, onShopAsk: () => {}, shopBusy: false }));
    BOOT.login = 'ada'; BOOT.anon = false;
    try {
      const owner = draw(asked);
      expect(owner).toContain('Connect now');
      expect(owner).toContain('Make a preview');
      expect(read('../web/src/App.jsx')).toContain("owner ? 'See the shop with sample products. No prices, checkout is off. You can connect a store later.' : 'See the shop with sample products. No prices, checkout is off.'");
      BOOT.anon = true;
      const guest = draw(asked);
      expect(guest).toContain('Sign in to connect');
      expect(guest).not.toContain('Connect now');
      expect(guest).toContain('Make a preview');
      BOOT.anon = false;
      // what shopMade in App.jsx sets: the question is gone, the link card stays
      const made = draw({ ...asked, shopAsk: null, answer: '', link: 'https://chat.test/shop/0123456789abcdef', shopMade: 'thor' });
      expect(made).not.toContain('No store yet');
      expect(made).toContain('/shop/0123456789abcdef');
      expect(made).not.toContain('Connected to your Thor store');
      expect(read('../web/src/App.jsx')).toContain('Products and prices come from Thor if the store is public.');
    } finally { delete BOOT.login; delete BOOT.anon; }
  });
  test('App wires the flow: the page says it draws the buttons, sends the whole-chat shop state, clears old buttons on a new message, and clears the question when the shop is made', () => {
    const src = read('../web/src/App.jsx');
    expect(src).toContain("askShop: true, shopState: shopStateOf(hist.current, location.origin)");
    expect(src).toMatch(/x\.t && x\.t\.shopAsk \? \{\.\.\.x, t: \{\.\.\.x\.t, shopAsk: null\}\}/);
    expect(src).toContain("shopAsk: null, answer: '', link: r.url");
  });
  test('a saved chat that holds the question reopens without buttons, and a typed answer then builds (shopState asked)', async () => {
    const { shopStateOf } = await import('../web/src/shop-store.js');
    // openChat rebuilds turns from the saved messages only: shopAsk is not saved, so there are no buttons, but the question is in the messages
    expect(read('../web/src/App.jsx')).not.toMatch(/msgs: hist\.current\.slice\(-40\)[^\n]*shopAsk/);
    expect(shopStateOf([{ role: 'user', content: 'make a shop' }, { role: 'assistant', content: SHOP_ASK }, { role: 'user', content: 'preview' }])).toBe('asked');
  });
});
