import { describe, expect, test } from 'bun:test';
import { createElement } from '../web/node_modules/react/index.js';
import { renderToStaticMarkup } from '../web/node_modules/react-dom/server.js';
import { splitUi } from '../src/openui-text.js';
import { cleanState, fitChats, quoteText } from '../web/src/chat-store.js';
import { liveText, newTurn, pictures } from '../web/src/events.js';
import { spokenText } from '../web/src/spoken-text.js';
import { loadOpenUI, showBlock } from '../web/src/openui-loader.js';

globalThis.requestAnimationFrame ??= () => 0;
const { answerItems } = await import('../web/src/AnswerActions.jsx');
const { longPreview } = await import('../web/src/Modes.jsx');
const { default: UiAnswer } = await import('../web/src/UiAnswer.jsx');

const PROGRAM = 'root = Card([t, i])\nt = TextContent("Rain tomorrow")\ni = Image("A cloud", "/i/cloud.png")';
const ANSWER = 'Here is the forecast.\n\n```openui-lang\n' + PROGRAM + '\n```';
const OPEN = 'Here is the forecast.\n\n```openui-lang\nroot = Card([t])\nt = TextContent("Half writ';
const noSyntax = (s) => { expect(s).not.toContain('```'); expect(s).not.toContain('root ='); expect(s).not.toContain('TextContent'); };

function menu(text, raw = false) {
  const copied = {}, saved = [], quoted = [];
  const { items } = answerItems({ text, raw, copy: (what, body) => { copied[what] = body; }, save: (b) => saved.push(b), onQuote: (t) => quoted.push(t), quoteLabel: 'Quote', againLabel: 'Again' });
  for (const i of items) i.onClick();
  return { labels: items.map((i) => i.label), copied, saved, quoted };
}

describe('copy, download, quote', () => {
  test('give the words of an interface, and its program only on its own item', () => {
    const m = menu(ANSWER);
    for (const s of [m.copied.Copied, m.copied['Copied as Markdown'], m.saved[0], m.quoted[0]]) {
      noSyntax(s);
      expect(s).toContain('Here is the forecast.');
      expect(s).toContain('Rain tomorrow');
    }
    expect(m.copied['Copied interface code']).toBe(PROGRAM);
  });
  test('no interface, no code item; a message of the person is untouched', () => {
    expect(menu('**Bold**').labels).not.toContain('Copy interface code');
    expect(menu('**Bold**').copied['Copied as Markdown']).toBe('**Bold**');
    const own = menu(ANSWER, true);
    expect(own.labels).toEqual(['Copy', 'Quote']);
    expect(own.copied.Copied).toBe(ANSWER);
    expect(own.quoted[0]).toBe(ANSWER);
  });
  test('quoteText reads an interface as words', () => {
    noSyntax(quoteText(ANSWER));
    expect(quoteText(ANSWER)).toContain('Rain tomorrow');
    expect(quoteText('```openui-lang\n' + PROGRAM + '\n```')).toContain('Rain tomorrow');
  });
});

describe('speech, screen reader, preview, pictures', () => {
  test('a finished block is spoken as words, an unfinished one never', () => {
    expect(spokenText(ANSWER)).toContain('Rain tomorrow');
    noSyntax(spokenText(ANSWER));
    expect(spokenText(OPEN)).toBe('Here is the forecast.');
  });
  test('the screen reader line', () => {
    const turn = (answer) => [{ t: { ...newTurn('x'), answer, status: 'Done' } }];
    expect(liveText(turn(ANSWER), false)).toContain('Rain tomorrow');
    expect(liveText(turn(OPEN), false)).toBe('Answer ready: Here is the forecast.');
  });
  test('the long answer preview', () => {
    const p = longPreview({ ...newTurn('x'), answer: ANSWER });
    noSyntax(p);
    expect(p).toContain('Rain tomorrow');
    expect(longPreview({ ...newTurn('x'), answer: 'a'.repeat(500) })).toBe('a'.repeat(400) + '…');
  });
  test('only pictures in the prose get a save button', () => {
    expect(pictures('![a](/i/a.png)\n\n```openui-lang\nroot = MarkDownRenderer("![b](/i/b.png)")\n```')).toEqual(['/i/a.png']);
  });
});

describe('fitChats', () => {
  const chat = (id, at) => ({ id, at, title: id, msgs: [{ role: 'user', content: 'weather' }, { role: 'assistant', content: ANSWER, ui: { 0: { note: 'n'.repeat(300) } } }] });
  const list = [chat('new', 2), chat('old', 1)];
  const full = JSON.stringify(list).length;
  test('a list that fits is returned as it is', () => { expect(fitChats(list, full)).toBe(list); });
  test('saved state goes first, oldest chat first', () => {
    const out = fitChats(list, full - 10);
    expect(out[1].msgs[1].ui).toBeUndefined();
    expect(out[1].msgs[1].content).toBe(ANSWER);
    expect(out[0]).toBe(list[0]);
    expect(list[1].msgs[1].ui).toBeDefined();
  });
  test('then programs, kept as words, oldest first', () => {
    const noState = JSON.stringify(list.map((c) => ({ ...c, msgs: c.msgs.map(({ ui, ...m }) => m) }))).length;
    const out = fitChats(list, noState - 10);
    expect(out.every((c) => c.msgs[1].ui === undefined)).toBe(true);
    noSyntax(out[1].msgs[1].content);
    expect(out[1].msgs[1].content).toContain('Rain tomorrow');
    expect(out[0].msgs[1].content).toBe(ANSWER);
    const least = fitChats(list, 1);
    expect(least.length).toBe(2);
    expect(splitUi(least[0].msgs[1].content).some((p) => p.type === 'ui')).toBe(false);
  });
});

test('secret-looking fields are not saved', () => {
  expect(cleanState({ $city: 'Kyiv', $apiToken: 'x', form: { name: { value: 'a' }, Password: { value: 'p' }, rows: [{ cardNumber: '1', n: 2 }] } }))
    .toEqual({ $city: 'Kyiv', form: { name: { value: 'a' }, rows: [{ n: 2 }] } });
});

test('before the bundle is there, an answer shows its prose and the words of each block', () => {
  const html = renderToStaticMarkup(createElement(UiAnswer, { text: ANSWER + '\n\nAfter.' }));
  expect(html).toContain('class="ui-host"');
  expect(html).toContain('Rain tomorrow');
  expect(html).toContain('After.');
  expect(html).not.toContain('TextContent');
});

describe('showBlock', () => {
  const fake = () => {
    const kids = [];
    const host = { kids, ownerDocument: { createElement: () => { const el = { remove: () => kids.splice(kids.indexOf(el), 1) }; return el; } }, appendChild: (el) => kids.push(el) };
    const log = [];
    const mod = { mount: (el, props) => { log.push(['mount', props.code]); return { update: (p) => log.push(['update', p.code]), unmount: () => log.push(['unmount']) }; } };
    return { host, log, mod };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  test('mounts with the newest props, updates, and unmounts', async () => {
    const { host, log, mod } = fake();
    let ready = 0;
    const b = showBlock(host, { code: 'a' }, { load: async () => mod, onReady: () => ready++, onFail: () => {} });
    b.update({ code: 'b' });
    await tick();
    b.update({ code: 'c' });
    b.destroy();
    expect(log).toEqual([['mount', 'b'], ['update', 'c'], ['unmount']]);
    expect(ready).toBe(1);
    expect(host.kids).toEqual([]);
  });
  test('removed before the bundle arrived: nothing is mounted', async () => {
    const { host, log, mod } = fake();
    showBlock(host, { code: 'a' }, { load: async () => mod, onReady: () => {}, onFail: () => {} }).destroy();
    await tick();
    expect(log).toEqual([]);
  });
  test('a failed load or mount is reported and leaves nothing behind', async () => {
    const { host } = fake();
    let failed = 0;
    showBlock(host, {}, { load: async () => { throw new Error('offline'); }, onReady: () => {}, onFail: () => failed++ });
    showBlock(host, {}, { load: async () => ({ mount: () => { throw new Error('bad'); } }), onReady: () => {}, onFail: () => failed++ });
    await tick();
    expect(failed).toBe(2);
    expect(host.kids).toEqual([]);
  });
});

test('the loader adds the stylesheet once and can try again after a failed load', async () => {
  const links = [];
  const had = { window: globalThis.window, document: globalThis.document };
  globalThis.window = { __BOOT__: { openui: { js: '/nope/openui.js', css: '/_app/openui.css' } } };
  globalThis.document = { querySelector: () => links[0] || null, createElement: () => ({}), head: { appendChild: (l) => links.push(l) } };
  try {
    const first = loadOpenUI();
    expect(loadOpenUI()).toBe(first);
    await expect(first).rejects.toThrow();
    const again = loadOpenUI();
    expect(again).not.toBe(first);
    await expect(again).rejects.toThrow();
    expect(links.length).toBe(1);
  } finally {
    Object.assign(globalThis, had);
    if (had.window === undefined) delete globalThis.window;
    if (had.document === undefined) delete globalThis.document;
  }
});
