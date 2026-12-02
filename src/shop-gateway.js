// Thor storefront reads for a public shop, through connectors.flisk.si (the thor-storefront connector, ADR 0106). Used only when
// CONNECTORS_GATEWAY is on; publicThorSource (src/shop-source.js) stays the path when it is off.
// The visitor is a guest (anon-<16 hex>), so the gateway reads with a read-only guest token. The answer is wrapped as
// {result: {untrusted, source, data}}; this unwraps data and keeps the shapes shop-route.js and the shop page expect.
// Cart writes are not on the gateway yet (the buyer has no grant, and the owner-publish approval is not wired), so this source
// reports them as off and shop-route answers 409 without calling anything.
import { readAction } from './connectors-gateway.js';
import { PROTECTED_NOTICE } from './shop-source.js';

export const CART_NOTICE = 'Cart and checkout are not on connectors.flisk.si yet, so the shop cannot add to a cart.';

// store: { slug, storeId, priceChannelId, country, currency } from the shop's owner. login: the guest login of this visitor.
export function gatewayThorSource({ env, fetchImpl = fetch, store, login, now = Date.now() }) {
  const base = { slug: store.slug, storeId: store.storeId, priceChannelId: store.priceChannelId, country: store.country, currency: store.currency };

  // One read through the gateway. A refusal or upstream error is { error } (a protected store is flagged, as publicThorSource does).
  async function run(action, args = {}) {
    // Empty optional values are left out: the adapter refuses an empty cursor, and undefined is not sent at all.
    const clean = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined && v !== ''));
    let r;
    try {
      r = await readAction(env, login, 'thor-storefront', action, { ...base, ...clean }, fetchImpl, now);
    } catch {
      return { error: 'The store did not answer just now. Try again in a minute.' };
    }
    if (r.status === 200) {
      const data = r.body?.result?.data;
      return data && typeof data === 'object' ? data : { error: 'The store answer could not be read.' };
    }
    // connectors.flisk.si answers { error: '<code>', message: '<the sentence for the person>' } (upstream, not_found, args). The sentence is in message.
    const sentence = typeof r.body?.message === 'string' && r.body.message ? r.body.message : r.body?.error;
    const message = typeof sentence === 'string' && sentence ? sentence.slice(0, 300) : 'The store did not answer just now. Try again in a minute.';
    return message === PROTECTED_NOTICE ? { error: message, protected: true } : { error: message };
  }

  return {
    live: true,
    gateway: true,
    collections: (spec = []) => run('collections', { spec }),
    products: ({ collection, after, search, spec = [] } = {}) => run('products_list', { collection, after, search, spec }),
    product: (handle) => run('product_get', { id: handle }),
    price: (id) => run('product_price', { id }),
    cartCreate: async () => ({ error: CART_NOTICE }),
    cartAddLine: async () => ({ error: CART_NOTICE }),
  };
}
