// cleanShop keeps the model to words: no price, stock, sku, currency, checkoutUrl, image or url ever reaches a shop page.
import { describe, expect, test } from 'bun:test';
import { cleanShop, MAX_COLLECTIONS, shopRoute } from '../src/shop.js';

describe('cleanShop', () => {
  test('keeps the words and starts as a preview', () => {
    const s = cleanShop({ name: 'Hearth', tagline: 'Warm things', look: 'editorial', accent: 'forest', collections: [{ name: 'Candles', blurb: 'Slow light' }, 'Bowls'] });
    expect(s).toEqual({ name: 'Hearth', tagline: 'Warm things', look: 'editorial', accent: 'forest', collections: [{ name: 'Candles', slug: 'candles', blurb: 'Slow light' }, { name: 'Bowls', slug: 'bowls', blurb: '' }], source: 'preview' });
  });
  test('drops every price, stock, sku, currency, checkoutUrl, image and url the model sent', () => {
    const s = cleanShop({
      name: 'Hearth', price: '$5', prices: [1], stock: 9, sku: 'A1', currency: 'USD', checkoutUrl: 'https://pay.example/x', image: 'https://x/y.png', url: 'https://x', products: [{ name: 'Cup', price: 3 }],
      collections: [{ name: 'Cups', price: 4, stock: 2, sku: 'Z', image: 'https://x/i.png', url: 'https://x/c', checkoutUrl: 'https://x/pay', currency: 'EUR' }],
    });
    const text = JSON.stringify(s);
    for (const bad of ['"price', 'stock', 'sku', 'currency', 'checkoutUrl', 'image', '"url', 'products', 'pay.example', 'x/y.png']) expect(text).not.toContain(bad);
    expect(Object.keys(s.collections[0]).sort()).toEqual(['blurb', 'name', 'slug']);
  });
  test('caps the collections, drops duplicates and empties', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ name: `Group ${i}` }));
    expect(cleanShop({ name: 'S', collections: many }).collections).toHaveLength(MAX_COLLECTIONS);
    expect(cleanShop({ name: 'S', collections: [{ name: 'A b' }, { name: 'a-b' }, { name: '' }, {}, null] }).collections.map((c) => c.slug)).toEqual(['a-b']);
  });
  test('falls back on an unknown look and accent', () => {
    expect(cleanShop({ name: 'S', look: 'neon', accent: 'pink' })).toMatchObject({ look: 'cinematic', accent: 'midnight' });
  });
  test('strips emails and phone numbers', () => {
    const s = cleanShop({ name: 'S', tagline: 'write ada@example.com or call +386 40 123 456 now', collections: [{ name: 'A', blurb: 'mail me@x.si' }] });
    expect(JSON.stringify(s)).not.toMatch(/@|123 456/);
  });
  test('returns null without a name or for a non-object', () => {
    for (const bad of [null, undefined, 'shop', 5, [], {}, { name: '  ' }, { tagline: 'x' }]) expect(cleanShop(bad)).toBeNull();
  });
  test('enforces the size cap', () => {
    expect(cleanShop({ name: 'S', collections: [{ name: 'A', blurb: 'x'.repeat(150) }] }, 100)).toBeNull();
    expect(cleanShop({ name: 'S' }, 100)).not.toBeNull();
  });
  test('a model-sent store and source are ignored: the shop is a preview with no store', () => {
    const store = { slug: 'hearth', storeId: 'st_1', channelId: 'web', market: 'eu', currency: 'EUR' };
    const s = cleanShop({ name: 'S', source: 'thor', store });
    expect(s.source).toBe('preview');
    expect(s.store).toBeUndefined();
  });
  test('keeps collections named in Cyrillic or CJK with a generated slug', () => {
    const s = cleanShop({ name: 'A', collections: [{ name: 'Привіт' }, { name: '日本' }, { name: 'Candles' }, { name: 'Shirts' }] });
    expect(s.collections.map((c) => c.name)).toEqual(['Привіт', '日本', 'Candles', 'Shirts']);
    const slugs = s.collections.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(4);
    for (const slug of slugs) expect(shopRoute(`/shop/a1b2c3d4e5f60718/collections/${slug}`)).toMatchObject({ page: 'collection', slug });
  });
  test('accepts a store only as opaque ids and only the thor source with one (trusted, server side)', () => {
    const store = { slug: 'hearth', storeId: 'st_1', channelId: 'web', market: 'eu', currency: 'EUR' };
    expect(cleanShop({ name: 'S', source: 'thor', store }, undefined, { trusted: true })).toMatchObject({ source: 'thor', store });
    expect(cleanShop({ name: 'S', source: 'thor' }, undefined, { trusted: true })).toMatchObject({ source: 'preview' });
    const odd = cleanShop({ name: 'S', source: 'thor', store: { slug: 'a b', storeId: 'x', market: 'https://evil', channelId: 'ok' } }, undefined, { trusted: true });
    expect(odd.store).toBeUndefined();
    expect(odd.source).toBe('preview');
    expect(cleanShop({ name: 'S', store: { slug: 'a', storeId: 'b', market: 'https://evil', token: 'sk_live_1' } }, undefined, { trusted: true }).store).toEqual({ slug: 'a', storeId: 'b' });
  });
});

describe('shopRoute', () => {
  const id = 'a1b2c3d4e5f60718';
  test('reads the five pages and the proxy', () => {
    expect(shopRoute(`/shop/${id}`)).toEqual({ id, page: 'home' });
    expect(shopRoute(`/shop/${id}/`)).toEqual({ id, page: 'home' });
    expect(shopRoute(`/shop/${id}/cart`)).toEqual({ id, page: 'cart' });
    expect(shopRoute(`/shop/${id}/collections/candles`)).toEqual({ id, page: 'collection', slug: 'candles' });
    expect(shopRoute(`/shop/${id}/products/${encodeURIComponent('gid://p/1')}`)).toEqual({ id, page: 'product', handle: 'gid://p/1' });
    expect(shopRoute(`/shop/${id}/api/cart-create`)).toEqual({ id, page: 'api', op: 'cart-create' });
  });
  test('refuses anything else', () => {
    for (const p of ['/shop', '/shop/', '/shop/xyz', `/shop/${id}/nope`, `/shop/${id}/collections/A_B`, `/shop/${id}/products/%E0%A4`, `/shop/${id}/products/a%20b`, `/shop/${id}/collections/x/y`, `/shop/shop-${id}`, `/s/${id}`]) expect(shopRoute(p)).toBeNull();
  });
});
