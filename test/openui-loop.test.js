import { describe, expect, test } from 'bun:test';
import { cleanHistory, parseAction, parseBatch, runTask } from '../src/loop.js';
import { sayStreamer } from '../src/say-stream.js';
import { taskPrompt } from '../src/prompt.js';
import { memoMessages } from '../src/memo.js';
import { modelFrom, resetFallbacks } from '../src/model.js';
import { dropUiSection, uiSection } from '../src/openui-prompt.js';
import { splitUi } from '../src/openui-text.js';

// Words every hook would edit in prose: bold labels (splitPoints), localhost (noteDeadLinks), "unable to" (GIVE_UP).
const P = 'root = Card([t, u])\nt = TextContent("**A:** one. **B:** two. **C:** three.")\nu = TextContent("unable to reach localhost:3000\\n```\nstill inside")';
const block = (code) => '```openui-lang\n' + code + '\n```';
const after = `{"say": "Here it is."}\n${block(P)}`;
const inside = JSON.stringify({ say: `Here it is.\n\n${block(P)}` });
const bare = block(P);
const stored = `Here it is.\n\n${block(P)}`;

const pieces = (s, n) => s.match(new RegExp(`[\\s\\S]{1,${n}}`, 'g'));
const stream = (reply, n) => {
  const out = [];
  const feed = sayStreamer((e) => out.push(e.text));
  for (const t of pieces(reply, n)) feed(t);
  return out.join('');
};

async function run(reply, extra = {}) {
  const events = [];
  const seen = [];
  const model = async (messages, o = {}) => {
    seen.push(messages.map((m) => ({ ...m })));
    for (const t of pieces(reply, 5)) o.onDelta?.(t);
    return { text: reply, ...(extra.cut ? { cut: true } : {}) };
  };
  const r = await runTask({ task: 'show me a chart', model, computer: {}, publish: async () => ({}), stream: true, genui: { free: false }, emit: (e) => events.push(e), ...extra });
  return { ...r, events, seen, deltas: events.filter((e) => e.type === 'delta').map((e) => e.text).join('') };
}

describe('parseAction', () => {
  test('both wire shapes and a bare block give prose and programs', () => {
    expect(parseAction(after)).toEqual({ type: 'say', text: 'Here it is.', ui: [P] });
    expect(parseAction(inside)).toEqual({ type: 'say', text: 'Here it is.', ui: [P] });
    expect(parseAction(bare)).toEqual({ type: 'say', text: '', ui: [P] });
    expect(parseAction('{"say": "plain"}')).toEqual({ type: 'say', text: 'plain' });
  });
  test('a program with JSON in it is not a batch of actions', () => {
    expect(parseBatch(`{"search": "a"}\n{"search": "b"}`)).toHaveLength(2);
    expect(parseBatch(block('{"search": "a"}\n{"search": "b"}'))).toBeNull();
  });
});

describe('streaming', () => {
  for (const [name, reply, want] of [['after the JSON', after, stored], ['inside say', inside, stored], ['bare block', bare, block(P)], ['openui tag, fenced JSON', '```json\n{"say": "Here it is.\\n"}\n```\n' + block(P).replace('openui-lang', 'openui'), stored]]) {
    test(`${name}, in small pieces`, () => {
      for (const n of [1, 2, 3, 7, 1000]) expect(stream(reply, n)).toBe(want);
    });
  }
  test('\\r, \\b and \\f are decoded', () => {
    expect(stream('{"say": "a\\r\\nb\\bc\\fd"}', 1)).toBe('a\r\nb\bc\fd');
  });
  test('proseOnly keeps a trailing block back', () => {
    const out = [];
    const feed = sayStreamer((e) => out.push(e.text));
    feed.proseOnly = true;
    feed(after);
    expect(out.join('')).toBe('Here it is.');
  });
});

describe('runTask', () => {
  for (const [name, reply, want] of [['after', after, stored], ['inside', inside, stored], ['bare', bare, block(P)]]) {
    test(`${name}: the deltas are the answer and the program is untouched`, async () => {
      const graded = [];
      const r = await run(reply, { grade: async (t, a) => { graded.push(a); return null; } });
      expect(r.answer).toBe(want);
      expect(r.deltas).toBe(want);
      expect(r.events.some((e) => e.type === 'retry')).toBe(false);
      expect(graded[0]).not.toContain('root =');
      expect(graded[0]).toContain('still inside');
    });
  }
  test('hooks still work on the prose', async () => {
    const r = await run(`{"say": "**A:** one. **B:** two. **C:** three."}\n${block(P)}`, { lookupFacts: async () => [{ title: 'W', url: 'https://w.example' }], task: 'who is Ada Lovelace' });
    expect(r.answer).toContain('- **B:** two.');
    expect(r.answer).toContain('Sources: [W](https://w.example)');
    expect(splitUi(r.answer).at(-1)).toEqual({ type: 'ui', code: P, closed: true });
  });
  test('a cut reply with an open block is kept and closed', async () => {
    for (const reply of ['{"say": "Here"}\n```openui-lang\nroot = Card([TextContent("half', JSON.stringify({ say: 'Here\n```openui-lang\nroot = Card([TextContent("half' }).slice(0, -2)]) {
      const r = await run(reply, { cut: true });
      expect(splitUi(r.answer)[1]).toMatchObject({ type: 'ui', closed: true });
      expect(r.answer).toContain('TextContent("half');
    }
  });
  test('without genui: no instructions, and a block becomes words', async () => {
    for (const reply of [after, inside]) {
      const r = await run(reply, { genui: null });
      expect(r.seen[0][0].content).not.toContain('## Interactive interface');
      expect(r.answer.startsWith('Here it is.')).toBe(true);
      expect(r.answer).toContain('still inside');
      expect(r.answer).not.toContain('openui-lang');
      expect(r.answer).not.toContain('root =');
    }
  });
  test('with genui the newest program reaches the model once, and history only names it', async () => {
    const old = 'root = Card([x])\nx = TextContent("Old words")';
    const r = await run('{"say": "ok"}', { history: [{ role: 'user', content: 'chart' }, { role: 'assistant', content: `See\n\n${block(old)}` }] });
    const [system, ...rest] = r.seen[0];
    expect(system.content.endsWith(uiSection({ task: 'show me a chart', current: old, free: false }))).toBe(true);
    expect(rest.find((m) => m.role === 'assistant').content).toBe('See\n\n(interface shown here: Old words)');
  });
});

describe('prompt, history, memory, fallback', () => {
  test('history replaces blocks before the 1500 cut', () => {
    const code = `root = Card([t])\nt = TextContent("${'x'.repeat(3000)}")`;
    const [m] = cleanHistory([{ role: 'assistant', content: `${block(code)}\n\nAfter` }]);
    expect(m.content.endsWith('After')).toBe(true);
    expect(m.content.length).toBeLessThan(260);
  });
  test('taskPrompt appends ui last', () => {
    expect(taskPrompt({ task: 'x', memo: 'm', ui: '\nUI-END' }).endsWith('\nUI-END')).toBe(true);
  });
  test('memory keeps the words of an interface, not its syntax', () => {
    const text = memoMessages('', [{ role: 'assistant', content: stored }])[1].content;
    expect(text).toContain('still inside');
    expect(text).not.toContain('root =');
  });
  test('the Workers AI fallback gets no interface section', async () => {
    resetFallbacks();
    let sent;
    const env = { NO_POLLINATIONS: '1', AI: { run: async (m, i) => { sent = i.messages; return { response: 'x' }; } } };
    const system = 'base' + uiSection({ task: 'chart' });
    await modelFrom(env, async () => { throw new Error('down'); })([{ role: 'system', content: system }, { role: 'user', content: 'hi' }]);
    expect(dropUiSection(system)).toBe('base');
    expect(sent[0].content).not.toContain('## Interactive interface');
    resetFallbacks();
  });
});
