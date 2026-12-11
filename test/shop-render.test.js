import { chromium } from 'playwright';
import { ACCENTS } from '../src/sites.js';
// The shop pages: home, collection, product and cart, in preview and live.
import { describe, expect, test } from 'bun:test';
import { cartScript, cleanShop, PREVIEW_NOTICE, renderShopPage, shopCsp } from '../src/shop.js';

const id = 'a1b2c3d4e5f60718';
const spec = cleanShop({ name: 'Hearth & <Home>', tagline: 'Warm things', collections: [{ name: 'Candles', blurb: 'Slow light' }, { name: 'Bowls' }] });
const editorial = { ...spec, look: 'editorial' };
const page = (s, route, data) => renderShopPage(s, { id, ...route }, data);
const product = { id: 'p1', name: 'Wax <b>Candle</b>', description: 'Hand "poured" <script>x</script>', image: 'https://img.test/a.png', imageAlt: 'a candle', priceText: '€12.50', variants: [{ id: 'v1', name: 'Small', priceText: '€12.50' }, { id: 'v2', name: 'Large', priceText: '€19.00' }] };

describe('preview', () => {
  test('home: banner, collections, placeholder tiles, no price, checkout off', () => {
    const h = page(spec, { page: 'home' }, { live: false, products: [{ id: 'preview-1', handle: 'preview-1', name: 'Your product 1', image: '', priceText: '' }], pageInfo: {} });
    expect(h).toContain(PREVIEW_NOTICE.replace('Preview: ', ''));
    expect(h).toContain(`href="/shop/${id}/collections/candles"`);
    expect(h).toContain('Slow light');
    expect(h).toContain('Your product 1');
    expect(h).toContain('<svg');
    expect(h).not.toMatch(/[€$£]\s?\d|class="pr"|class="price"/);
    expect(h).toContain('data-live="0"');
  });
  test('product: add to cart and quantity are disabled, no price', () => {
    const h = page(spec, { page: 'product', handle: 'preview-1' }, { live: false, product: { id: 'preview-1', name: 'Your product 1', description: 'A placeholder.', variants: [] } });
    expect(h).toMatch(/<button class="btn" type="button" data-add data-variant=""\s+disabled>/);
    expect(h).toMatch(/id="qty"[^>]*disabled/);
    expect(h).not.toContain('class="price"');
    expect(h).toContain('off in preview');
  });
  test('cart: the script is told it is preview', () => {
    const h = page(spec, { page: 'cart' }, { live: false });
    expect(h).toContain('id="cart"');
    expect(h).toContain('data-live="0"');
    expect(cartScript()).toContain("Cart and checkout are off in preview");
    expect(cartScript()).toContain("d.disabled=true");
  });
});

describe('live', () => {
  const live = { live: true, nonce: 'N0nce' };
  test('home and collection list Thor products with Thor prices, escaped, with a Next link', () => {
    const data = { ...live, products: [{ ...product, handle: 'gid://p/1' }], pageInfo: { hasNext: true, endCursor: 'cur=1' } };
    const h = page(spec, { page: 'home' }, data);
    expect(h).toContain('€12.50');
    expect(h).toContain(`/shop/${id}/products/gid%3A%2F%2Fp%2F1`);
    expect(h).not.toContain('Wax <b>');
    expect(h).toContain('Wax &lt;b&gt;Candle&lt;/b&gt;');
    expect(h).toContain(`href="/shop/${id}?after=cur%3D1"`);
    expect(h).not.toContain('Preview.');
    const c = page(spec, { page: 'collection', slug: 'candles' }, { ...data, after: true });
    expect(c).toContain('<h1 class="sh1">Candles</h1>');
    expect(c).toContain(`href="/shop/${id}/collections/candles?after=cur%3D1"`);
  });
  test('the shop name and every Thor text is HTML-escaped', () => {
    const h = page(spec, { page: 'product', handle: 'p1' }, { ...live, product });
    expect(h).toContain('Hearth &amp; &lt;Home&gt;');
    expect(h).not.toContain('<script>x</script>');
    expect(h).toContain('Hand &quot;poured&quot; &lt;script&gt;x&lt;/script&gt;');
    expect(h).toContain('Wax &lt;b&gt;Candle&lt;/b&gt;');
  });
  test('product: variants with Thor prices, quantity and an enabled add button', () => {
    const h = page(spec, { page: 'product', handle: 'p1' }, { ...live, product });
    expect(h).toContain('Small · €12.50');
    expect(h).toContain('Large · €19.00');
    expect(h).toContain('data-variant="v1"');
    expect(h).not.toMatch(/<button[^>]*data-add[^>]*disabled/);
    expect(h).toContain('class="price">€12.50');
  });
  test('only https pictures are drawn', () => {
    const h = page(spec, { page: 'product', handle: 'p1' }, { ...live, product: { ...product, image: 'http://img.test/a.png' } });
    expect(h).not.toContain('img.test');
    expect(page(spec, { page: 'product', handle: 'p1' }, { ...live, product: { ...product, image: 'javascript:alert(1)' } })).not.toContain('javascript:');
  });
  test('cart: a shell the script fills, the script carries the nonce', () => {
    const h = page(spec, { page: 'cart' }, live);
    expect(h).toContain('data-live="1"');
    expect(h).toContain('<script nonce="N0nce">');
    expect(h.match(/<script/g)).toHaveLength(1);
  });
  test('a missing product and a Thor error show a plain message', () => {
    expect(page(spec, { page: 'product', handle: 'x' }, { ...live, error: 'Gone <i>' })).toContain('Gone &lt;i&gt;');
    expect(page(spec, { page: 'home' }, { ...live, error: 'The store did not answer.', products: [] })).toContain('The store did not answer.');
  });
});

describe('both looks', () => {
  test('cinematic and editorial draw the same pages with their own fonts', () => {
    const a = page(spec, { page: 'home' }, { live: false, products: [] });
    const b = page(editorial, { page: 'home' }, { live: false, products: [] });
    expect(a).toContain('<!doctype html>');
    expect(b).toContain('Fraunces');
    expect(a).not.toContain('Fraunces');
    expect(b).not.toContain('PIC');
    for (const h of [a, b]) expect(h).toContain('name="viewport"');
  });
  test('no outside request: the only links out are the made-with link and Thor ones', () => {
    const h = page(spec, { page: 'home' }, { live: false, products: [] });
    expect(h).not.toMatch(/<link|@import|src="http/);
  });
});

describe('the cart script and CSP', () => {
  test('the script talks only to the shop proxy, guards storage and checks the checkout link', () => {
    const js = cartScript();
    expect(js).toContain("'/shop/'+id");
    expect(js).toContain("redirect:'error'");
    expect(js).toMatch(/try\{return window\.localStorage/);
    expect(js).toContain('flisk-shop:');
    expect(js).toContain("x.protocol==='https:'||x.protocol==='http:'");
    expect(js).toContain('a.href=u');
    expect(js).not.toMatch(/innerHTML|eval\(|document\.write/);
    expect(() => new Function(js)).not.toThrow();
  });
  test('a market change drops the old cart', () => {
    expect(cartScript()).toContain("del('flisk-shop:'+id+':'+was+':cart')");
  });
  test('the CSP allows one nonce script, same-origin calls, https pictures and no form posts', () => {
    const csp = shopCsp('abc');
    expect(csp).toContain("script-src 'nonce-abc'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain('img-src https: data:');
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  });
});

describe('collection note', () => {
  test('shows the source note on a collection page', () => {
    const html = renderShopPage(spec, { id: 'a1b2c3d4e5f60718', page: 'collection', slug: 'candles' }, { live: true, products: [], note: 'No category in this store matches that collection yet.' });
    expect(html).toContain('No category in this store matches that collection yet.');
  });
});

test('editorial shop prices, copy, and enabled cart buttons meet AA contrast', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const failures = [];
    const priceText = '$22.00';
    const product = {
      name: 'Candle',
      description: 'Hand-poured wax',
      priceText,
      variants: [{ id: 'candle', name: 'Original', priceText }],
    };
    for (const accent of Object.keys(ACCENTS)) {
      const spec = cleanShop({ name: 'Candle shop', look: 'editorial', accent });
      await page.setContent(renderShopPage(spec, { id: 'a1b2c3d4e5f60718', page: 'product' }, { live: true, product }));
      const ratios = await page.evaluate(() => {
        const luminance = (color) => (color.match(/\d+/g) || []).slice(0, 3)
          .map((component) => Number(component) / 255)
          .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
          .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
        return Object.fromEntries(['[data-add]', '.price', '.pg .dim', 'footer span'].map((selector) => {
          const element = document.querySelector(selector);
          const foreground = luminance(getComputedStyle(element).color);
          let parent = element;
          while (getComputedStyle(parent).backgroundColor === 'rgba(0, 0, 0, 0)') parent = parent.parentElement;
          const background = luminance(getComputedStyle(parent).backgroundColor);
          return [selector, (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)];
        }));
      });
      for (const [selector, ratio] of Object.entries(ratios)) {
        if (ratio < 4.5) failures.push({ accent, selector, ratio });
      }
    }
    expect(failures).toEqual([]);
  } finally {
    await browser.close();
  }
}, 30000);
