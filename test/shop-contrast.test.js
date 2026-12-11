import { expect, test } from 'bun:test';
import { chromium } from 'playwright';
import { ACCENTS } from '../src/sites.js';
import { cleanShop, renderShopPage } from '../src/shop.js';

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
