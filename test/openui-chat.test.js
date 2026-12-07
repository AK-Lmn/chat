// The page's side of answers that carry an interface (docs/adr/0004).
import {describe, expect, test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {joinAnswer} from '../src/openui-text.js';
import {buttonTurn, mergeAnswer, plainChat, restoreTurns, programAt, replaceBlock, fixable} from '../web/src/openui-chat.js';
import {serverMsgs} from '../web/src/ai-login.js';

globalThis.requestAnimationFrame ??= () => 0;
globalThis.window ??= {};
globalThis.location ??= {origin: 'https://chat.test'};
const {createChatRunner} = await import('../web/src/App.jsx');
const {newTurn, shownText} = await import('../web/src/events.js');

const OLD = 'root = Card([a])\na = TextContent("old")';
const answer = (code, prose = 'Here') => joinAnswer(prose, [code]);
const mod = {merge: (a, b) => a + '\n' + b, loginInstructions: ({current}) => '\n\n## Interactive interface ' + current};
const LOGIN = {runner: 'https://inference.test/ai-login', name: 'Mine'};
const FREE = {free: true};

function harness({hist = [], reply = 'ok', sel = FREE, patch = 'a = TextContent("fixed")', status = 200} = {}) {
  const h = {turns: [], busy: false, sel, store: [], sent: [], asked: [], fixes: [], notes: [], hist: {current: hist}, reply};
  h.runner = createChatRunner({
    hist: h.hist, memo: {current: {text: '', n: 0}}, ctl: {current: null}, longCtl: {current: []}, runSeq: {current: 0}, chatIdRef: {current: 'c1'}, readerRef: {current: null},
    getState: () => ({busy: h.busy, mode: 'ask', turns: h.turns, picked: [], sel: h.sel, startLong: () => {}, roll: () => {}, aiBlock: () => ({ai: 'wolf'})}),
    setTurns: (f) => { h.turns = typeof f === 'function' ? f(h.turns) : f; }, setBusy: (v) => { h.busy = v; }, setNotice: (n) => h.notes.push(n),
    setChatId: () => {}, setLimit: () => {}, setPanel: () => {}, setNavOpen: () => {}, setChats: () => {},
    loadChats: () => h.store, saveChats: (all) => { h.store = JSON.parse(JSON.stringify(all)); }, vaultReady: Promise.resolve(), markEngaged: () => {}, podOk: () => false,
    loadOpenUI: async () => mod,
    runTask: async (p, onEv) => { h.sent.push(p); if (status === 200) onEv({type: 'answer', text: h.reply}); return {status, body: {}}; },
    runWithLogin: async (m, messages, onEv) => { h.asked.push(messages); onEv({type: 'delta', text: h.reply}); return {status: 200}; },
    fixUi: async (body) => { h.fixes.push(body); return patch; },
  });
  return h;
}
const withUi = (extra = {}) => [{role: 'user', content: 'a', ...extra}, {role: 'assistant', content: answer(OLD), ...extra}];
const ERR = [{code: 'unknown-component', message: 'no such thing', source: 'parser'}];

describe('helpers', () => {
  test('a button turn is marked, capped and keeps no secret field', () => {
    const b = buttonTurn({text: 'Send', context: {form: {name: {value: 'Ann'}, password: {value: 'x1'}, cardNumber: {value: '4'}}}});
    expect(b.opts.fromUi).toBe(true);
    expect(b.opts.ctx).toBe('context and form values = {"form":{"name":{"value":"Ann"}}}');
    expect(b.opts.send).toBe('Send\n' + b.opts.ctx);
    expect(buttonTurn({text: 'x', context: 'y'.repeat(9000)}).opts.send.length).toBe(6000);
    expect(buttonTurn({text: '  '})).toBeNull();
  });
  test('blocks are merged in turn, in place, and replaced by index', () => {
    const text = 'one\n\n```openui-lang\nx = 1\n```\n\ntwo\n\n```openui-lang\ny = 2\n```';
    const out = mergeAnswer(text, 'root = 0', mod.merge);
    expect(programAt(out, 1)).toBe('root = 0\nx = 1\ny = 2');
    expect(out.indexOf('two')).toBeGreaterThan(out.indexOf('x = 1'));
    expect(programAt(replaceBlock(out, 0, 'z = 3'), 0)).toBe('z = 3');
    expect(mergeAnswer('```openui-lang\nx = 1\n```', '', mod.merge)).toBe('```openui-lang\nx = 1\n```');
  });
  test('query failures are not for the model', () => {
    expect(fixable([{code: 'tool-error', message: 'a'}, {code: 'mcp-error', message: 'b'}])).toEqual([]);
  });
  test('search reads words, and a reopened chat links state and button turns', () => {
    expect(plainChat({msgs: withUi()}).msgs[1].content).toBe('Here\n\nold');
    const back = restoreTurns([{role: 'user', content: 'go', ctx: 'c'}, {role: 'assistant', content: answer(OLD), ui: {0: {v: 1}}}], newTurn, () => 'u9');
    expect(back.turns[0]).toMatchObject({old: true, fromUi: true, ctx: 'c', uid: 'u9', ui: {0: {v: 1}}});
    expect(back.msgs[1].uid).toBe('u9');
    expect(back.turns[0].live).toBeUndefined();
  });
  test('the server gets form values and never saved state', () => {
    expect(serverMsgs([{role: 'user', content: 'a', ctx: 'b', ui: {0: 1}, uid: 'u'}])).toEqual([{role: 'user', content: 'a\nb'}]);
    expect(serverMsgs([{role: 'user', content: 'a', hadFiles: true}])).toEqual([{role: 'user', content: 'a', hadFiles: true}]);
  });
});

describe('the flow', () => {
  test('every request says genui, a patch is merged and a long program is not cut', async () => {
    const big = 'b = TextContent("' + 'x'.repeat(6000) + '")';
    const h = harness({hist: withUi(), reply: answer(big)});
    await h.runner.run('more');
    expect(h.sent[0].genui).toBe(true);
    expect(h.sent[0].fromUi).toBeUndefined();
    expect(programAt(shownText(h.turns[0].t), 0)).toBe(OLD + '\n' + big);
    expect(programAt(h.hist.current.at(-1).content, 0)).toBe(OLD + '\n' + big);
    expect(h.hist.current.at(-1).uid).toBe(h.turns[0].uid);
    expect(h.busy).toBe(false);
  });
  test('a button sends with fromUi, also when sent again, and not while busy', async () => {
    const h = harness({reply: answer(OLD)});
    await h.runner.run('make');
    await h.runner.press(h.turns[0].uid, {text: 'Next', context: {n: 1}});
    expect(h.sent[1]).toMatchObject({fromUi: true, task: 'Next\ncontext and form values = {"n":1}'});
    expect(h.hist.current[2]).toMatchObject({content: 'Next', ctx: 'context and form values = {"n":1}'});
    await h.runner.run('Next', {reuse: true});
    expect(h.sent[2]).toMatchObject({fromUi: true, task: h.sent[1].task});
    h.busy = true;
    await h.runner.press(h.turns[0].uid, {text: 'Again'});
    expect(h.sent.length).toBe(3);
  });
  test('saved state loses secrets and is written to the chat', async () => {
    const h = harness({reply: answer(OLD)});
    await h.runner.run('make');
    h.runner.saveState(h.turns[0].uid, 0, {$tab: 'b', form: {token: {value: 's'}}});
    h.runner.flush();
    expect(h.store[0].msgs[1].ui).toEqual({0: {$tab: 'b', form: {}}});
    expect(h.turns[0].ui).toEqual({0: {$tab: 'b', form: {}}});
  });
  test('the latest turn is corrected once; an older one never', async () => {
    const h = harness({reply: answer(OLD)});
    await h.runner.run('one');
    await h.runner.run('two');
    await h.runner.correct(h.turns[0].uid, 0, ERR);
    expect(h.fixes.length).toBe(0);
    const uid = h.turns[1].uid;
    await h.runner.correct(uid, 0, ERR);
    await h.runner.correct(uid, 0, ERR);
    expect(h.fixes.length).toBe(1);
    expect(h.fixes[0].errors).toEqual([{code: 'unknown-component', message: 'no such thing'}]);
    expect(programAt(h.hist.current.at(-1).content, 0)).toContain('"fixed"');
  });
  test('a reopened chat is never corrected', async () => {
    const h = harness();
    h.turns = restoreTurns(withUi(), newTurn, () => 'u1').turns;
    await h.runner.correct('u1', 0, ERR);
    expect(h.fixes.length).toBe(0);
  });
  test('a login turn gets instructions in the page, is corrected by the login and its buttons stay with a login', async () => {
    const h = harness({sel: LOGIN, reply: answer(OLD)});
    await h.runner.run('make');
    expect(h.asked[0].at(-1).content).toBe('make\n\n## Interactive interface ');
    expect(h.hist.current[0].content).toBe('make');
    await h.runner.correct(h.turns[0].uid, 0, ERR);
    expect([h.asked.length, h.fixes.length, h.sent.length]).toEqual([2, 0, 0]);
    h.sel = FREE;
    await h.runner.press(h.turns[0].uid, {text: 'Next'});
    expect([h.sent.length, h.notes.length]).toEqual([0, 1]);
  });
  test('a private program is not merged into an answer the server will see', async () => {
    const h = harness({hist: withUi({own: true}), reply: answer('b = 1')});
    await h.runner.run('more');
    expect(programAt(h.hist.current.at(-1).content, 0)).toBe('b = 1');
  });
  test('words from a button are not kept to run again as typed ones after sign-in', async () => {
    const kept = [];
    const before = globalThis.sessionStorage;
    globalThis.sessionStorage = {setItem: (k) => kept.push(k)};
    try {
      const h = harness({status: 401});
      await h.runner.run('Next', {fromUi: true, ctx: 'c'});
      expect(kept).toEqual([]);
    } finally { globalThis.sessionStorage = before; }
  });
  test('voice talk says it can hand over an interface', () => {
    expect(readFileSync(new URL('../web/src/Oracle.jsx', import.meta.url), 'utf8')).toContain('JSON.stringify({genui: true, audio:');
  });
});
