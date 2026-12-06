import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import worker, { publishSite } from '../src/index.js';
import { cleanSite, renderSite } from '../src/sites.js';
import { fakeD1 } from '../test/d1.js';

const questions = [
  { prompt: 'What is the capital of Japan?', choices: ['Tokyo', 'Osaka'], correctIndex: 0 },
  { prompt: 'What is the capital of France?', choices: ['Lyon', 'Paris'], correctIndex: 1 },
];
const quiz = cleanSite({ layout: 'quiz', title: 'Geography quiz', questions });
assert.ok(quiz, 'The quiz spec should pass site validation');
const origin = 'https://chat.test';
const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const env = { PUBLIC_ORIGIN: origin, DB: fakeD1(schema) };
const published = await publishSite(env, 'quiz-test', renderSite(quiz), origin);
assert.ok(published.url, published.error);
const channel = process.env.QUIZ_BROWSER_CHANNEL;
const browser = await chromium.launch(channel ? { channel } : {});

try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install();
  await page.route('**/*', async (route) => {
    if (route.request().url() !== published.url) return route.abort();
    const response = await worker.fetch(new Request(published.url), env);
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  });
  const response = await page.goto(published.url);
  assert.equal(response.status(), 200);
  assert.match(response.headers()['content-security-policy'], /sandbox allow-scripts/);

  const question = page.locator('#quiz-question');
  const score = page.locator('#quiz-score');
  const feedback = page.locator('#quiz-feedback');
  const restart = page.locator('#quiz-restart');
  const choices = page.locator('button[data-choice]');
  assert.equal(await question.textContent(), questions[0].prompt);
  assert.equal(await score.textContent(), 'Score: 0/2');

  const oldChoice = await choices.first().elementHandle();
  await oldChoice.evaluate((button) => {
    button.click();
    for (let i = 0; i < 9; i += 1) {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });
  assert.equal(await question.textContent(), questions[0].prompt);
  assert.equal(await score.textContent(), 'Score: 1/2');
  assert.equal(await feedback.textContent(), 'Correct!');

  await page.clock.runFor(800);
  assert.equal(await question.textContent(), questions[1].prompt);
  await oldChoice.dispatchEvent('click');
  await page.clock.runFor(800);
  assert.equal(await question.textContent(), questions[1].prompt);
  assert.equal(await score.textContent(), 'Score: 1/2');

  const finalChoice = await choices.first().elementHandle();
  await finalChoice.click();
  await page.clock.runFor(800);
  assert.equal(await question.textContent(), 'Quiz complete');
  assert.equal(await score.textContent(), 'Score: 1/2');
  await finalChoice.dispatchEvent('click');
  await page.clock.runFor(800);
  assert.equal(await question.textContent(), 'Quiz complete');
  assert.equal(await score.textContent(), 'Score: 1/2');
  // Every button left after a full run must be a working restart control.
  const completionButtons = page.locator('#quiz button');
  assert.deepEqual(await completionButtons.evaluateAll((buttons) => buttons.map((button) => button.id)), ['quiz-restart']);
  await restart.click();
  assert.equal(await question.textContent(), questions[0].prompt);
  assert.equal(await score.textContent(), 'Score: 0/2');
  assert.equal(await restart.isVisible(), false);
  await oldChoice.dispatchEvent('click');
  await page.clock.runFor(800);
  assert.equal(await question.textContent(), questions[0].prompt);
  assert.equal(await score.textContent(), 'Score: 0/2');

  await choices.first().click();
  await restart.dispatchEvent('click');
  await page.clock.runFor(800);
  assert.equal(await question.textContent(), questions[0].prompt);
  assert.equal(await score.textContent(), 'Score: 0/2');
  assert.equal(await choices.count(), 2);
  assert.deepEqual(errors, []);
  console.log('Quiz browser checks passed.');
} finally {
  await browser.close();
}
