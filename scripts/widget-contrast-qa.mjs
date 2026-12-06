import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html'],
  ['/app.css', 'app.css', 'text/css'],
  ['/app.js', 'app.js', 'text/javascript'],
].map(async ([path, name, contentType]) => [
  path, { body: await readFile(new URL('../web/dist/' + name, import.meta.url)), contentType },
])));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
const failures = [];
try {
  const context = await browser.newContext();
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const asset = url.origin === 'http://chat.test' && assets.get(url.pathname);
    return asset ? route.fulfill(asset) : route.abort();
  });
  for (const look of ['light', 'dark', 'earth']) {
    const page = await context.newPage();
    await page.addInitScript((scheme) => localStorage.setItem('chat_scheme', scheme), look);
    await page.goto('http://chat.test/');
    const shell = page.locator('html[data-scheme="' + look + '"] .astryx-app-shell');
    await shell.waitFor();
    const contrast = await shell.evaluate((element) => {
      const fixture = document.createElement('div');
      fixture.innerHTML = [
        '<div class="wg"><span class="wunit">°C</span><div class="wmeta">Humidity</div></div>',
        '<div class="wg"><div class="wsrc">Source</div></div>',
        '<div class="wg"><ul class="wsvc"><li><span>Ready</span></li></ul></div>',
        '<div class="wg"><div class="dsky"><span>Forecast</span></div><p class="gdim">Left out</p></div>',
        '<div class="wg"><ul class="gplaces"><li><span>Reason</span></li></ul></div>',
        '<div class="wcard"><div class="wctop"><span>Live</span></div><div class="wrres"><div class="wrmeta"><span>10 ms</span></div></div></div>',
      ].join('');
      element.append(fixture);
      const rgb = (value) => value.match(/[\d.]+/g).map(Number);
      const composite = (foreground, background, alpha) =>
        background.map((channel, i) => alpha * foreground[i] + (1 - alpha) * channel);
      const luminance = (color) => color.map((channel) => {
        const v = channel / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      }).reduce((total, value, i) => total + value * [0.2126, 0.7152, 0.0722][i], 0);
      const selectors = ['.wmeta', '.wunit', '.wsrc', '.gdim', '.wsvc span', '.dsky', '.gplaces span', '.wctop span', '.wrmeta'];
      return selectors.map((selector) => {
        const text = fixture.querySelector(selector);
        const surface = rgb(getComputedStyle(text.closest('.wg, .wcard')).backgroundColor);
        // White represents the brightest possible backdrop behind the translucent Earth card.
        const background = composite(surface, [255, 255, 255], surface[3] ?? 1);
        const style = getComputedStyle(text);
        const foreground = rgb(style.color);
        const effective = composite(foreground, background, Number(style.opacity) * (foreground[3] ?? 1));
        const a = luminance(effective);
        const b = luminance(background);
        return [selector, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)];
      });
    });
    await page.close();
    console.log(look + ' ' + contrast.map(([selector, ratio]) => selector + '=' + ratio.toFixed(2)).join(' '));
    failures.push(...contrast.filter(([, ratio]) => ratio < 4.5).map(([selector, ratio]) => [look, selector, ratio]));
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
