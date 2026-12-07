// Thor commerce through connectors.flisk.si: with CONNECTORS_GATEWAY=1 a signed-in visitor reads the store through the gateway
// (the vault holds the grant), never login.flisk.si, and a not-connected store is a connect prompt.
import { describe, expect, it } from 'bun:test';
import { runConnector } from '../src/connectors.js';

const APP_SECRET = 'a'.repeat(40);
const gwOn = { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET, CONNECTORS_ORIGIN: 'https://connectors.flisk.si' };

// Records every outgoing request and answers each with the given status and body.
function fake(status, body) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url: String(url), init, sent: init?.body ? JSON.parse(init.body) : undefined });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetchImpl, seen };
}
const result = (data) => ({ result: { untrusted: true, source: 'commerce', data } });
const signedIn = (env, fetchImpl) => ({ env, login: 'ada', anon: false, fetchImpl });

describe('Thor commerce through the connectors gateway', () => {
  it('products: calls the gateway as commerce products_list, never login.flisk.si, and lists the products', async () => {
    const { fetchImpl, seen } = fake(200, result({ products: [{ name: 'Mug', handle: 'mug', priceText: '£10' }], pageInfo: { hasNext: false } }));
    const r = await runConnector({ id: 'commerce', cmd: 'products' }, signedIn(gwOn, fetchImpl));
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://connectors.flisk.si/api/call');
    expect(seen[0].url).not.toContain('login.flisk.si');
    expect(seen[0].init.headers.authorization).toStartWith('App fa1.');
    expect(seen[0].sent).toEqual({ connector: 'commerce', action: 'products_list', args: {} });
    expect(r).toEqual({ ok: true, text: '**Products** · prices as Thor gives them\n\n- Mug · £10' });
  });

  it('a store that is not connected in the vault answers a connect prompt, with needs commerce', async () => {
    const { fetchImpl, seen } = fake(409, { error: 'not_connected' });
    const r = await runConnector({ id: 'commerce', cmd: 'products' }, signedIn(gwOn, fetchImpl));
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://connectors.flisk.si/api/call');
    expect(r.ok).toBe(false);
    expect(r.needs).toBe('commerce');
    expect(r.text).toMatch(/Connect Thor in Flisk Connections/);
    expect(r.text).not.toMatch(/does not hand out store access/);
  });

  it('collections: reads products_list (there is no collections action) and lists their categories', async () => {
    const { fetchImpl, seen } = fake(200, result({ products: [{ categories: [{ id: 'c', name: 'Candles' }] }, { categories: [{ id: 'm', name: 'Mugs' }, { id: 'c', name: 'Candles' }] }] }));
    const r = await runConnector({ id: 'commerce', cmd: 'collections' }, signedIn(gwOn, fetchImpl));
    expect(seen[0].sent).toEqual({ connector: 'commerce', action: 'products_list', args: {} });
    expect(r.text).toBe("**Collections** · the store's categories\n\n- Candles\n- Mugs");
  });

  it('get-product: calls product_get with the handle and shows the product', async () => {
    const { fetchImpl, seen } = fake(200, result({ product: { name: 'Mug', handle: 'mug', priceText: '£10', description: 'White', variants: [] } }));
    const r = await runConnector({ id: 'commerce', cmd: 'get-product', handle: 'mug' }, signedIn(gwOn, fetchImpl));
    expect(seen[0].sent).toEqual({ connector: 'commerce', action: 'product_get', args: { id: 'mug' } });
    expect(r).toEqual({ ok: true, text: '**Mug** · £10\n\nWhite' });
  });

  it('an anonymous visitor with the gateway on gets the in-repo answer and no gateway call', async () => {
    const { fetchImpl, seen } = fake(200, result({ products: [], pageInfo: {} }));
    const r = await runConnector({ id: 'commerce', cmd: 'products' }, { env: gwOn, login: 'anon-0123456789abcdef', anon: true, fetchImpl });
    expect(seen).toHaveLength(0);
    expect(r.text).toMatch(/No Thor store is connected/);
  });

  it('with the gateway off and no grant the in-repo answer stays, and nothing is called', async () => {
    const { fetchImpl, seen } = fake(200, result({}));
    const r = await runConnector({ id: 'commerce', cmd: 'products' }, { env: {}, login: 'ada', anon: false, fetchImpl });
    expect(seen).toHaveLength(0);
    expect(r.text).toMatch(/No Thor store is connected/);
  });
});
