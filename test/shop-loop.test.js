// The "shop" action: words only in, a /shop/ link out, and the reply says it is a preview with checkout off.
import { describe, expect, test } from 'bun:test';
import { guardAnswer, parseAction, runTask, unwrapName } from '../src/loop.js';
import { SYSTEM } from '../src/prompt.js';
import { SHOP_HELP } from '../src/shop.js';
import { LAYOUTS } from '../src/sites.js';

const scripted = (...texts) => { let i = 0; return async (m) => { scripted.seen.push(m.at(-1).content); return { text: texts[Math.min(i++, texts.length - 1)] }; }; };
scripted.seen = [];
const never = { start: async () => { throw new Error('a shop needs no computer'); }, stop: async () => ({ status: 200, data: {} }) };

describe('parseAction', () => {
  test('a shop action is cleaned and carries no price', () => {
    const a = parseAction('{"shop": {"name": "Hearth", "price": "$5", "collections": [{"name": "Candles", "price": 3}]}}');
    expect(a.type).toBe('shop');
    expect(JSON.stringify(a.spec)).not.toMatch(/price|\$5/);
    expect(a.spec.collections[0].slug).toBe('candles');
  });
  test('a store and source sent by the model never reach the spec', () => {
    const a = parseAction('{"shop": {"name": "Hearth", "source": "thor", "store": {"slug": "x", "storeId": "y", "market": "eu"}}}');
    expect(a.type).toBe('shop');
    expect(a.spec.source).toBe('preview');
    expect(a.spec.store).toBeUndefined();
  });
  test('a shop without a name is a bad action with a hint', () => {
    const a = parseAction('{"shop": {"tagline": "x"}}');
    expect(a.type).toBe('bad');
    expect(a.why).toMatch(/"name"/);
  });
  test('the function-call form is unwrapped', () => {
    expect(unwrapName('{"name": "shop", "arguments": {"name": "Hearth"}}')).toBe('{"shop":{"name":"Hearth"}}');
    expect(parseAction('{"name": "shop", "arguments": {"name": "Hearth"}}').type).toBe('shop');
  });
  test('a cut-off shop action is a bad reply, and shop JSON never reaches a person', () => {
    expect(parseAction('{"shop": {"name": "Hearth", "collections": [{"name": "Ca').type).toBe('bad');
    expect(guardAnswer('{"shop": {"name": "Hearth"}}').empty).toBe(true);
  });
});

describe('runTask', () => {
  test('publishes the shop without starting a computer and says preview, checkout is off', async () => {
    scripted.seen = [];
    const made = [];
    const r = await runTask({
      task: 'make me an online shop for candles',
      model: scripted('{"shop": {"name": "Hearth", "price": "$9", "collections": [{"name": "Candles"}]}}', '{"say": "Your shop: https://chat.test/shop/0123456789abcdef (preview, checkout is off)"}'),
      computer: never,
      publish: async () => ({ error: 'no page here' }),
      publishShop: async (spec) => (made.push(spec), { url: 'https://chat.test/shop/0123456789abcdef' }),
    });
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ name: 'Hearth', source: 'preview' });
    expect(JSON.stringify(made[0])).not.toContain('price');
    expect(r.links).toContain('https://chat.test/shop/0123456789abcdef');
    expect(scripted.seen.join('\n')).toMatch(/preview, checkout is off/);
    expect(r.answer).toContain('/shop/0123456789abcdef');
  });
  test('a failed publish is reported to the model, not shown as a link', async () => {
    const r = await runTask({ task: 'make me an online shop', model: scripted('{"shop": {"name": "Hearth"}}', '{"say": "It did not work."}'), computer: never, publish: async () => ({}), publishShop: async () => ({ error: 'that shop is too big' }) });
    expect(r.links).toEqual([]);
  });
  test('without publishShop the action fails politely', async () => {
    scripted.seen = [];
    const r = await runTask({ task: 'make me an online shop', model: scripted('{"shop": {"name": "Hearth"}}', '{"say": "no"}'), computer: never, publish: async () => ({}) });
    expect(r.links).toEqual([]);
    expect(scripted.seen.join('\n')).toContain('shops are not set up here');
  });
});

describe('the prompt', () => {
  test('says shop means the shop action, words only, and a site is one page', () => {
    expect(SYSTEM).toContain(SHOP_HELP);
    expect(SHOP_HELP).toMatch(/Send words only/);
    expect(SHOP_HELP).toMatch(/Never send products, prices/);
    expect(SHOP_HELP).toMatch(/preview/);
    expect(LAYOUTS).not.toContain('shop');
    expect(SYSTEM).not.toMatch(/\(a CRM, a tracker, a shop/);
  });
});
