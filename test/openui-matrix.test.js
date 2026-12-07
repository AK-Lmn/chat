// Rows of docs/openui-capability-matrix.md that failed once.
import {describe, expect, test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {postable} from '../src/answer.js';
import {cleanComments, parseReview} from '../src/review.js';
import {PROMPTS} from '../src/openui-prompt.generated.js';
import {createTools} from '../web/src/openui/tools.js';

globalThis.requestAnimationFrame ??= () => 0;
globalThis.window ??= {};
globalThis.location ??= {origin: 'https://chat.test'};
const {createChatRunner} = await import('../web/src/App.jsx');
const {newTurn} = await import('../web/src/events.js');

const BLOCK = '```openui-lang\nroot = Card([head])\nhead = CardHeader("Quarterly sales")\n```';

describe('the upstream patch (web/patches)', () => {
  const upstream = readFileSync(new URL('../web/node_modules/@openuidev/react-ui/dist/genui-lib/index.mjs', import.meta.url), 'utf8');
  test('source favicons ask no outside service', () => expect(upstream).not.toContain('google.com/s2/favicons'));
  test('a Slider bound to a number draws it and keeps it a number', () => {
    expect(upstream).toContain('typeof held === "number" ? [held] : held');
    expect(upstream).toContain('typeof field.value === "number" ? vals[0] : vals');
  });
});

describe('prompts', () => {
  test('no Slice, one Form order, a bound Slider is a number', () => {
    for (const p of Object.values(PROMPTS)) expect(p).not.toMatch(/Slice\(|third Form argument|\$binding<number\[\]>/);
    expect(PROMPTS.full).toContain('value?: $binding<number>');
  });
});

describe('tool answers are asked again', () => {
  const make = () => {
    const s = {at: 1000, input: 0, calls: 0};
    const tools = createTools({now: () => s.at, lastInput: () => s.input, fetch: async () => Response.json({result: ++s.calls})});
    s.ask = () => tools.weather({place: 'z'});
    return s;
  };
  test('a refreshInterval gets new data once the short cache ends', async () => {
    const s = make();
    expect(await s.ask()).toBe(1);
    s.at += 5000;
    expect(await s.ask()).toBe(1);
    s.at += 60_000;
    expect(await s.ask()).toBe(2);
  });
  test('a press gets new data at once, and the limit keeps the last answer', async () => {
    const s = make();
    await s.ask();
    s.at += 500; s.input = s.at;
    expect(await s.ask()).toBe(2);
    for (let i = 0; i < 40; i++) { s.at += 500; s.input = s.at; await s.ask(); }
    expect(s.calls).toBe(30);
    expect(await s.ask()).toBe(30);
  });
});

describe('words only', () => {
  test('/api/answer drops a block, closed or cut', () => {
    for (const raw of [`{"say":"Here are sales."}\n${BLOCK}`, `{"say":"Here are sales."}\n${BLOCK.slice(0, -4)}`, `Here are sales.\n${BLOCK.slice(0, -4)}`, JSON.stringify({say: `Here are sales.\n${BLOCK}`})]) {
      expect(postable(raw)).toBe('Here are sales.');
    }
  });
  test('a GitHub review drops blocks in the summary and comments', () => {
    expect(parseReview(JSON.stringify({summary: `Fine.\n${BLOCK}`})).summary).toBe('Fine.');
    expect(parseReview(`{"summary":"Fine."}\n${BLOCK}`)?.summary).toBe('Fine.');
    const [c] = cleanComments([{path: 'a', line: 1, body: `Look.\n${BLOCK}`}], {a: new Set([1])});
    expect(c.body).not.toContain('CardHeader');
  });
});

describe('retrying the newest turn', () => {
  const run = async (reply) => {
    let turns = [{task: 'q', files: [], t: {...newTurn('q'), text: 'one', status: ''}}];
    let busy = false;
    const hist = {current: [{role: 'user', content: 'q'}, {role: 'assistant', content: 'one'}]};
    const ref = (current) => ({current});
    const runner = createChatRunner({
      hist, memo: ref({text: '', n: 0}), ctl: ref(null), longCtl: ref([]), runSeq: ref(0), chatIdRef: ref('c'), readerRef: ref({stop() {}}),
      getState: () => ({busy, mode: 'build', turns, picked: [], sel: {free: true}, startLong() {}, roll() {}, aiBlock: () => ({})}),
      setTurns: (fn) => { turns = typeof fn === 'function' ? fn(turns) : fn; }, setBusy: (v) => { busy = v; },
      setChatId() {}, setLimit() {}, setPanel() {}, setNavOpen() {}, setNotice() {}, setChats() {}, loadChats: () => [], saveChats() {},
      vaultReady: Promise.resolve(), markEngaged: () => true, podOk: () => false,
      runTask: async (_, onEv) => { if (reply) onEv({type: 'delta', text: reply}); return {status: 200}; },
    });
    await runner.run('q', {reuse: true});
    return hist.current.map((m) => m.content);
  };
  test('replaces the saved answer', async () => expect(await run('two')).toEqual(['q', 'two']));
  test('keeps it when the retry gave nothing', async () => expect(await run('')).toEqual(['q', 'one']));
});
