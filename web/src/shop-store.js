// Pure helpers for the "Connect a public Thor store" dialog. They mirror cleanPublicStore in src/shop.js (the server checks again),
// and are kept free of React so they can be tested directly. No token is ever asked for, kept or sent.
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const FIELDS = ['slug', 'storeId', 'priceChannelId', 'country', 'currency'];
export const EMPTY = { slug: '', storeId: '', priceChannelId: '', country: '', currency: '' };

// The id of a shop from its link (https://host/shop/<16 hex>, any path after it), or '' when the link is not a shop.
export function shopIdOf(url, base = 'https://chat.flisk.si') {
  try {
    const m = /^\/shop\/([a-f0-9]{16})(?:\/|$)/.exec(new URL(String(url), base).pathname);
    return m ? m[1] : '';
  } catch { return ''; }
}

// The shop id of a link in an answer, only when the link is on this site (same origin) and is a shop page; else ''.
export function shopLinkOf(url, origin) {
  try { return new URL(String(url), origin).origin === new URL(origin).origin ? shopIdOf(url, origin) : ''; } catch { return ''; }
}

// Trim every field; the two codes are upper-cased because the server wants capitals (DE, EUR).
export function normalize(f = {}) {
  const t = (k) => String(f[k] ?? '').trim();
  return { slug: t('slug'), storeId: t('storeId'), priceChannelId: t('priceChannelId'), country: t('country').toUpperCase(), currency: t('currency').toUpperCase() };
}

// -> { store, errors }. `errors` maps a field to an English message (translated on the page); `store` is null unless there are none.
export function validateStore(f = {}) {
  const s = normalize(f);
  const errors = {};
  if (!s.slug) errors.slug = 'Enter the project slug.';
  else if (!SLUG.test(s.slug)) errors.slug = 'The slug is lowercase letters, digits and dashes only, and starts with a letter or digit.';
  if (!s.storeId) errors.storeId = 'Enter the store id.';
  else if (!ID.test(s.storeId)) errors.storeId = 'The store id is letters, digits, dashes and underscores only (up to 64).';
  if (!s.priceChannelId) errors.priceChannelId = 'Enter the price channel id.';
  else if (!ID.test(s.priceChannelId)) errors.priceChannelId = 'The price channel id is letters, digits, dashes and underscores only (up to 64).';
  if (!/^[A-Z]{2}$/.test(s.country)) errors.country = 'The country is 2 letters, for example DE.';
  if (!/^[A-Z]{3}$/.test(s.currency)) errors.currency = 'The currency is 3 letters, for example EUR.';
  return { store: Object.keys(errors).length ? null : s, errors };
}

// POST /api/shop-store. Resolves { ok, ...answer } or { error } (an English or server message). Never throws.
export async function sendStore(body, fetchImpl = fetch) {
  try {
    const res = await fetchImpl('/api/shop-store', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.ok) return { ok: true, source: j.source, changed: j.changed, grant: !!j.grant, store: j.store || null };
    return { error: j.error || 'The store could not be saved. Try again.' };
  } catch { return { error: 'Could not reach Chat. Check your connection and try again.' }; }
}

// POST /api/shop-create: the "ask first" flow. Makes the shop from the spec chat showed in the question, already attached when `store`
// is given (a public Thor store, ids only), else a preview. Resolves { ok, url, source } or { error }. Never throws; never sends a token.
export async function createShop(spec, store, fetchImpl = fetch) {
  try {
    const res = await fetchImpl('/api/shop-create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(store ? { spec, store } : { spec }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.ok && typeof j.url === 'string') return { ok: true, url: j.url, source: j.source };
    return { error: j.error || 'The shop could not be made. Try again.' };
  } catch { return { error: 'Could not reach Chat. Check your connection and try again.' }; }
}
// What the whole chat (not only the last 6 messages the server sees) says about the shop: 'made' once an assistant message holds a
// shop link of this site, 'asked' once the store question was put, else ''.
export function shopStateOf(msgs, origin = '') {
  let state = '';
  for (const m of Array.isArray(msgs) ? msgs : []) {
    if (!m || m.role !== 'assistant') continue;
    const c = String(m.content || '');
    if (/\/shop\/[a-f0-9]{16}(?![a-f0-9])/.test(c) && (!origin || c.includes(origin + '/shop/'))) return 'made';
    if (/^No store yet\? Make a preview first/.test(c)) state = 'asked';
  }
  return state;
}
export const attachStore = (shop, store, fetchImpl) => sendStore({ shop, store }, fetchImpl);
export const detachStore = (shop, fetchImpl) => sendStore({ shop, detach: true }, fetchImpl);
export const storeStatus = (shop, fetchImpl) => sendStore({ shop, status: true }, fetchImpl);

// What the dialog shows and says. All English here; the page translates each string.
export const MSG = {
  saved: 'Saved. The ids are not checked against Thor. Open the shop link to see: a protected store shows the preview, a wrong id shows an error instead of products.',
  detached: 'Disconnected. Your shop shows the preview again.',
  nothing: 'Nothing was connected, so nothing changed.',
  preview: 'Preview only: this shop shows sample products and cannot check out.',
  grant: 'This shop already has a store connection of its own. A public store you connect here is used instead of it.',
  checking: 'Checking what is connected…',
  pending: 'Your shop is made now and uses this store if it is public. A protected store shows the preview; a wrong id shows an error instead of products.',
  unchecked: 'Not checked against Thor.',
};

// The dialog's state is one object, changed only through `reduce`, so it is the same in the page and in the tests.
export const initial = () => ({ f: { ...EMPTY }, errors: {}, busy: false, err: '', done: '', status: null });
export function reduce(s, a) {
  switch (a.type) {
    case 'reset': return initial();
    case 'field': return { ...s, f: { ...s.f, [a.key]: a.value } };
    case 'invalid': return { ...s, errors: a.errors, err: '', done: '' };
    case 'busy': return { ...s, busy: true, err: '', done: '', errors: {} };
    case 'failed': return { ...s, busy: false, err: a.error };
    case 'saved': return { ...s, busy: false, done: a.message, status: a.status, f: { ...EMPTY } };
    case 'status': return { ...s, status: a.status };
    default: return s;
  }
}

// What is attached, from a server answer: { kind: 'public', store } | { kind: 'grant' } | { kind: 'preview' }.
export const statusOf = (r) => (r && r.ok ? (r.store ? { kind: 'public', store: r.store } : r.grant ? { kind: 'grant' } : { kind: 'preview' }) : null);

// The three actions. Each takes the current state, dispatches, and resolves when done. A server answer for another shop is never applied:
// `current()` says which shop the dialog is on now.
export async function connect({ shop, state, dispatch, current = () => shop, fetchImpl }) {
  const v = validateStore(state.f);
  dispatch({ type: 'invalid', errors: v.errors });
  if (!v.store) return { invalid: Object.keys(v.errors)[0] };
  dispatch({ type: 'busy' });
  const r = await attachStore(shop, v.store, fetchImpl);
  if (current() !== shop) return r;
  dispatch(r.ok ? { type: 'saved', message: MSG.saved, status: statusOf(r) } : { type: 'failed', error: r.error });
  return r;
}
export async function disconnect({ shop, dispatch, current = () => shop, fetchImpl }) {
  dispatch({ type: 'busy' });
  const r = await detachStore(shop, fetchImpl);
  if (current() !== shop) return r;
  dispatch(r.ok ? { type: 'saved', message: r.changed === false ? MSG.nothing : MSG.detached, status: statusOf(r) } : { type: 'failed', error: r.error });
  return r;
}
export async function load({ shop, dispatch, current = () => shop, fetchImpl }) {
  const r = await storeStatus(shop, fetchImpl);
  if (current() === shop && r.ok) dispatch({ type: 'status', status: statusOf(r) });
  return r;
}

// "Connect now" from chat's question: validate, then make the shop already attached (no preview step). `onCreated` gets { url, source }.
export async function create({ spec, state, dispatch, onCreated, fetchImpl }) {
  const v = validateStore(state.f);
  dispatch({ type: 'invalid', errors: v.errors });
  if (!v.store) return { invalid: Object.keys(v.errors)[0] };
  dispatch({ type: 'busy' });
  const r = await createShop(spec, v.store, fetchImpl);
  if (r.ok) { dispatch({ type: 'reset' }); if (onCreated) onCreated(r); } else dispatch({ type: 'failed', error: r.error });
  return r;
}
