// Run after generating the template fixtures: bun scripts/published-mobile-qa.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { cleanSite, renderSite } from '../src/sites.js';

const fixtures = [
  { title: '東京カフェ', look: 'editorial', facts: ['スペシャルティコーヒー', '手作りの焼き菓子'] },
  { title: 'Neighborhood Yoga', look: 'cinematic', facts: ['Classes for all levels'] },
  { title: 'The Corner Bakery', look: 'cinematic', facts: ['Baked fresh daily'] },
];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
const failures = [];
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await page.route('https://**/*', (route) => route.abort());
  for (const fixture of fixtures) {
    await page.setContent(renderSite(cleanSite({ layout: 'landing', about: 'Visit us today.', ...fixture })));
    const result = await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      const tiny = [...document.querySelectorAll('a[href], button, summary')].filter((element) => {
        const { width, height } = element.getBoundingClientRect();
        return width > 0 && height > 0 && (width < 24 || height < 24);
      }).map((element) => element.textContent.trim());
      return { overflow: scrollWidth - clientWidth, cta: document.querySelector('nav .nl').getBoundingClientRect().height, tiny };
    });
    if (result.overflow || result.cta < 44 || result.tiny.length) failures.push({ title: fixture.title, ...result });
  }
  assert.deepEqual(failures, []);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const rsvp = await readFile(new URL('../test/fixtures/rsvp.html', import.meta.url), 'utf8');
  await page.setContent(rsvp);
  await page.getByLabel('Guest name').fill('Test Guest');
  await page.getByLabel('Attending').selectOption('yes');
  await page.getByRole('button', { name: 'Send RSVP' }).click();
  const confirmation = page.getByRole('status');
  assert.equal(await confirmation.isVisible(), true);
  assert.equal(await confirmation.textContent(), 'Thanks, Test Guest.');
  assert.equal(await page.getByLabel('Guest name').inputValue(), '');
  assert.equal(await page.getByLabel('Attending').inputValue(), '');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
