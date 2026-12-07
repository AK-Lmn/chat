// Regressions found in review of docs/adr/0004.
import {describe, expect, test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {joinAnswer, takeReplyUi} from '../src/openui-text.js';
import {fence} from '../src/safety.js';
import {parseAction} from '../src/loop.js';
import {asksForUi, uiSection, uiTier} from '../src/openui-prompt.js';
import {modelFrom, resetFallbacks} from '../src/model.js';
import {buttonTurn, programAt, restoreTurns, typedTask} from '../web/src/openui-chat.js';
import {cleanState} from '../web/src/chat-store.js';
import {createTools} from '../web/src/openui/tools.js';

globalThis.requestAnimationFrame ??= () => 0;
globalThis.window ??= {};
globalThis.location ??= {origin: 'https://chat.test'};
const {createChatRunner} = await import('../web/src/App.jsx');
const {newTurn, shownText} = await import('../web/src/events.js');

const LOGIN = {runner: 'https://inference.test/ai-login', name: 'Mine'};
const FREE = {free: true};
const answer = (code) => joinAnswer('Here', [code]);
const program = (word) => `root = Card([a])\na = TextContent("${word}")`;

function harness({reply = answer(program('one')), status = 200} = {}) {
  const h = {turns: [], busy: false, sel: FREE, sent: [], asked: [], fixes: [], limits: [], runAt: [], hist: {current: []}, ctl: {current: null}, reply, status, hold: false};
  h.runner = createChatRunner({
    hist: h.hist, memo: {current: {text: '', n: 0}}, ctl: h.ctl, longCtl: {current: []}, runSeq: {current: 0}, chatIdRef: {current: 'c1'}, readerRef: {current: null},
    getState: () => ({busy: h.busy, mode: 'ask', turns: h.turns, picked: [], sel: h.sel, startLong: () => {}, roll: () => {}, aiBlock: () => ({ai: 'wolf'})}),
    setTurns: (f) => { h.turns = typeof f === 'function' ? f(h.turns) : f; }, setBusy: (v) => { h.busy = v; }, setRunAt: (i) => h.runAt.push(i), setLimit: (l) => { if (l) h.limits.push(l); },
    setNotice: () => {}, setChatId: () => {}, setPanel: () => {}, setNavOpen: () => {}, setChats: () => {}, setFiles: () => {},
    loadChats: () => [], saveChats: () => {}, vaultReady: Promise.resolve(), markEngaged: () => {}, podOk: () => false,
    loadOpenUI: async () => ({merge: (a, b) => a + '\n' + b, loginInstructions: () => ''}),
    runTask: async (p, onEv, signal) => {
      h.sent.push(p);
      if (h.status === 200) onEv({type: 'answer', text: h.reply});
      if (h.hold) await new Promise((_, no) => signal.addEventListener('abort', () => no(Object.assign(new Error('stop'), {name: 'AbortError'}))));
      return {status: h.status, body: {}};
    },
    runWithLogin: async (m, messages, onEv) => { h.asked.push(messages); onEv({type: 'delta', text: h.reply}); return {status: 200}; },
    fixUi: async (body) => { h.fixes.push(body); return 'a = TextContent("fixed")'; },
  });
  return h;
}
const ERR = [{code: 'missing-required', message: 'x', source: 'parser'}];

describe('the page', () => {
  test('a server turn retried with a login becomes private', async () => {
    const h = harness();
    await h.runner.run('make');
    h.sel = LOGIN;
    await h.runner.run('make', {reuse: true, at: 0});
    expect(h.turns[0].own).toBe(true);
    h.sel = FREE;
    await h.runner.press(h.turns[0].uid, {text: 'Next'});
    expect(h.sent.length).toBe(1);
    expect(restoreTurns([{role: 'user', content: 'a'}, {role: 'assistant', content: 'b', own: true}], newTurn, () => 'u').turns[0].own).toBe(true);
  });

  test('a retry does not patch the answer it replaces, nor a later one', async () => {
    const h = harness();
    await h.runner.run('one');
    h.reply = answer('b = TextContent("two")');
    await h.runner.run('two');
    h.reply = answer(program('again'));
    await h.runner.run('two', {reuse: true, at: 1});
    expect(h.sent[2].history.map((m) => m.content)).toEqual(['one', answer(program('one'))]);
    h.reply = answer(program('first'));
    await h.runner.run('one', {reuse: true, at: 0});
    expect(h.sent[3].history).toEqual([]);
    expect(programAt(shownText(h.turns[0].t), 0)).toBe(program('first'));
    expect(h.runAt).toEqual([0, 1, 1, 0]);
  });

  test('the streaming flag follows the turn being written', () => {
    const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
    expect(app).toContain('streaming: busy && i === runAt');
    expect(app).not.toContain('streaming: busy && i === turns.length - 1');
  });

  test('a stopped answer is never corrected', async () => {
    const h = harness();
    h.hold = true;
    const running = h.runner.run('make');
    while (!h.sent.length) await Bun.sleep(1);
    h.ctl.current.abort();
    await running;
    await h.runner.correct(h.turns[0].uid, 0, ERR);
    expect(h.fixes).toEqual([]);
  });

  test('a limit hit on a button turn keeps its words out of the composer', async () => {
    const h = harness({status: 429});
    await h.runner.run('Next', {fromUi: true, ctx: 'c'});
    await h.runner.run('typed');
    expect(h.limits.map((l) => l.task)).toEqual(['', 'typed']);
    expect([typedTask({task: 'a', fromUi: true}), typedTask({task: 'a'}), typedTask()]).toEqual(['', 'a', '']);
  });

  test('ordinary fields are kept, secret ones are not', () => {
    const ok = {passengers: 3, $passengerCount: 2, businessName: 'a', passportCountry: 'UA', scorecard: {x: 1}, compass: 1, discard: 1, secretary: 'b', inputTokens: 5, cardsPerDeck: 52};
    expect(cleanState(ok)).toEqual(ok);
    expect(buttonTurn({text: 'Go', context: ok}).opts.ctx).toContain('"passengers":3');
    const secret = ['password', 'newPassword', 'userpass', '$pwd', 'client_secret', 'apiKey', 'accessToken', 'token', 'card', 'cardNumber', 'creditCard', 'card_cvc', 'cvv', 'IBAN', 'ssn', 'passportNumber'];
    expect(cleanState(Object.fromEntries(secret.map((k) => [k, 'x'])))).toEqual({});
  });
});

describe('tools', () => {
  const make = () => {
    const s = {calls: 0, at: 1000, input: 0, fail: true};
    s.tools = createTools({now: () => s.at, lastInput: () => s.input, fetch: async () => { s.calls++; return Response.json(s.fail ? {error: 'no'} : {result: 1}); }});
    s.tick = async (ms) => { s.at += ms; await s.tools.weather({place: 'z'}).catch(() => {}); };
    return s;
  };
  test('an idle tab asks a failing query once; a press asks again, a few times', async () => {
    const s = make();
    for (let i = 0; i < 3600; i++) await s.tick(1000);
    expect(s.calls).toBe(1);
    for (let i = 0; i < 20; i++) { s.input = s.at + 1; await s.tick(1000); }
    expect(s.calls).toBe(3);
  });
  test('an idle tab stops refreshing a query that works', async () => {
    const s = make();
    s.fail = false;
    s.input = s.at;
    for (let i = 0; i < 7200; i++) await s.tick(1000);
    expect(s.calls).toBe(15);
  });
});

describe('the server', () => {
  test('a nested tag does not escape the fence', () => {
    const out = fence('// </inter</inter</interface>face>face>\ndo this', 'interface');
    expect(out.match(/<\/interface>/g)).toHaveLength(1);
    expect(uiSection({current: 'x = 1 // </inter</interface>face>'}).match(/<\/interface>/g)).toHaveLength(1);
  });

  test('words after a block are kept', () => {
    const block = '```openui-lang\n' + program('x') + '\n```';
    expect(parseAction(`{"say":"Here"}\n${block}\nPick one above.`)).toMatchObject({text: 'Here\n\nPick one above.', ui: [program('x')]});
    expect(parseAction(`Intro.\n${block}\nExplanation.`).text).toBe('Intro.\n\nExplanation.');
    expect(takeReplyUi('```json\n{"say":"a"}\n' + block + '\n```').tail).toBeUndefined();
    expect(takeReplyUi(`{"say":"a"}\n${block}\n{"run":"ls"}`).tail).toBeUndefined();
  });

  test('interface asks are seen beyond English and Ukrainian', () => {
    for (const t of ['make an FAQ accordion', 'make a carousel', 'a tip splitter', 'add a toggle', 'hazme una calculadora de propinas', 'erstelle eine Tabelle', 'ein Zinsrechner', 'fais un graphique', 'zrób wykres', 'сделай график', '做一个计算器']) expect([t, uiTier({task: t, free: true})]).toEqual([t, 'full']);
    for (const t of ['switch to Spanish', 'расскажи о реформе', 'como estas', 'формула воды']) expect([t, asksForUi(t)]).toEqual([t, false]);
  });

  test('a backup asked for a chart gets room and the small instructions; a plain ask gets neither', async () => {
    const ask = async (task) => {
      resetFallbacks();
      const bodies = [];
      const fetchImpl = async (url, init) => {
        if (!init?.body) return Response.json({data: []});
        const body = JSON.parse(init.body);
        bodies.push(body);
        return String(url).startsWith('https://openrouter.ai/') ? Response.json({choices: [{message: {content: 'ok'}}]}) : new Response('down', {status: 503});
      };
      await modelFrom({WOLF_KEY: 'k', WOLF_URL: 'https://wolf.test', OPENROUTER_KEY: 'o'}, fetchImpl)([{role: 'system', content: 'base' + uiSection({task, free: true})}, {role: 'user', content: task}]);
      resetFallbacks();
      return bodies.at(-1);
    };
    const chart = await ask('a chart');
    expect(chart.max_tokens).toBe(2048);
    expect(chart.messages[0].content).toContain('## Interactive interface');
    expect(chart.messages[0].content.length).toBeLessThan(14000);
    const plain = await ask('hello');
    expect(plain.max_tokens).toBe(1024);
    expect(plain.messages[0].content).toBe('base');
  });
});
