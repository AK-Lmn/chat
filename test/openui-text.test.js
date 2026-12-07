import { test, expect } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { MAX_PROGRAM, splitUi, hasUi, stripUi, uiToText, plainAnswer, joinAnswer, takeReplyUi, lastProgram, capAnswer } from '../src/openui-text.js';

const P = 'root = Card([t])\nt = TextContent("Hello")';
const block = (code, tag = 'openui-lang') => '```' + tag + '\n' + code + '\n```';

test('splitUi separates prose and both tags', () => {
  expect(splitUi(`Before\n\n${block(P)}\n\nAfter`)).toEqual([{ type: 'md', text: 'Before' }, { type: 'ui', code: P, closed: true }, { type: 'md', text: 'After' }]);
  expect(splitUi(block(P, 'openui'))).toEqual([{ type: 'ui', code: P, closed: true }]);
  expect(splitUi('```openui-lang\nroot = Card([')).toEqual([{ type: 'ui', code: 'root = Card([', closed: false }]);
});

test('a fence inside a string does not close; a quote in a comment does not open one', () => {
  const code = 'root = Card([c])\nc = MarkDownRenderer("a\n```\nb")';
  expect(splitUi(block(code))).toEqual([{ type: 'ui', code, closed: true }]);
  const commented = '# the "main\nroot = Card([]) // say "hi';
  expect(splitUi(block(commented) + '\nafter')[1]).toEqual({ type: 'md', text: 'after' });
});

test('an unfinished opener is hidden; other code fences are left alone', () => {
  for (const tail of ['`', '```', '```open', '```openui-lan']) expect(splitUi('Text\n' + tail)).toEqual([{ type: 'md', text: 'Text' }]);
  const other = '````md\n```openui-lang\nx\n```\n````';
  expect(hasUi(other)).toBe(false);
  expect(stripUi(other)).toBe(other);
  expect(stripUi('```js\n1\n```')).toBe('```js\n1\n```');
  expect(stripUi('plain\n')).toBe('plain\n');
});

test('stripUi replaces closed and open blocks', () => {
  expect(stripUi(`A\n${block(P)}\nB\n\`\`\`openui\nroot = `, '(ui)')).toBe('A\n\n(ui)\n\nB\n\n(ui)');
  expect(stripUi(block(P))).toBe('');
});

test('uiToText keeps words and drops syntax, addresses and enum words', () => {
  const code = `$days = "7"
root = Card([h, tbl, f, b, img, q], [{title: "Docs", sourceName: "Flisk", url: "https://flisk.si/x"}])
h = TextContent("**Prices** [here](https://a.example/p)", "large-heavy") // "comment"
tbl = Table([Col("City", ["Kyiv", "Lviv"]), Col("Temp", [12, 9], "number")])
f = Form("signup", Buttons([s], "row"), [FormControl("Your name", Input("fullName", "Type here", "text", {required: true}))])
s = Button("Send", Action([@ToAssistant("secret message")]), "primary")
b = Callout("info", "Note", $days == "7" ? "Week" : "Day")
img = Image("A cat", "https://flisk.si/cat.png")
q = Query("weather", {place: "Oslo"}, {days: []})`;
  const text = uiToText(code);
  for (const w of ['Prices here', 'City', 'Kyiv', '12', 'Your name', 'Type here', 'Send', 'Note', 'Week', 'A cat', 'Docs']) expect(text).toContain(w);
  for (const w of ['https', 'large-heavy', 'primary', 'signup', 'fullName', 'secret', 'weather', 'Oslo', 'comment', 'root', 'info', 'number', 'TextContent', 'row']) expect(text).not.toContain(w);
  expect(uiToText(code, 10).length).toBeLessThanOrEqual(10);
  expect(uiToText('root = Card([TextContent("half a sent')).toBe('half a sent');
});

test('plainAnswer joins prose and block words, cut to max', () => {
  expect(plainAnswer(`Hi\n${block(P)}`)).toBe('Hi\n\nHello');
  expect(plainAnswer(`Hi\n${block(P)}`, 4)).toBe('Hi\n\n');
});

test('joinAnswer writes the stored format and closes every fence', () => {
  expect(joinAnswer('Hi', [P])).toBe(`Hi\n\n${block(P)}`);
  expect(joinAnswer('', [P])).toBe(block(P));
  expect(joinAnswer(`Hi\n\n${block(P)}`, [])).toBe(`Hi\n\n${block(P)}`);
  for (const cut of ['root = Card([TextContent("cut', 'root = Card([TextContent("cut\\']) {
    const out = joinAnswer('```js\nunclosed', [cut, P]);
    expect(splitUi(out).filter((p) => p.type === 'ui').map((p) => p.closed)).toEqual([true, true]);
  }
});

test('takeReplyUi takes blocks after or instead of a say action', () => {
  const head = '{"say": "Here"}';
  expect(takeReplyUi(`${head}\n${block(P)}`)).toEqual({ head, programs: [P] });
  expect(takeReplyUi(block(P))).toEqual({ head: '', programs: [P] });
  expect(takeReplyUi(`${head}\n\`\`\`openui-lang\nroot = `).programs).toEqual(['root = ']);
  expect(takeReplyUi(`{"say": "a "quoted" word"}\n${block(P)}`).programs).toEqual([P]);
  expect(takeReplyUi(`\`\`\`json\n${head}\n\`\`\`\n${block(P)}`).programs).toEqual([P]);
});

test('takeReplyUi leaves other actions and blocks inside say alone', () => {
  for (const raw of [
    JSON.stringify({ write: { path: 'a.md', content: block(P) } }),
    `{"run": "ls"}\n${block(P)}`,
    `{"write": {"path": "a", "content": "x\n${block(P)}\n"}}`,
    JSON.stringify({ say: block(P) }),
    `{"say": "literal newlines\n${block(P)}\n"}`,
    '{"say": "no block"}',
  ]) expect(takeReplyUi(raw)).toEqual({ head: raw, programs: [] });
});

test('lastProgram finds the newest assistant program', () => {
  const msgs = [{ role: 'assistant', content: block('root = Card([a])') }, { role: 'assistant', content: block(P) }, { role: 'user', content: block('root = Card([u])') }, { role: 'assistant', content: 'ok' }];
  expect(lastProgram(msgs)).toBe(P);
  expect(lastProgram([])).toBe('');
});

test('capAnswer cuts prose, never a block', () => {
  const big = `root = Card([t])\nt = TextContent("${'x'.repeat(6000)}")`;
  expect(capAnswer('y'.repeat(5000)).length).toBe(4000);
  expect(capAnswer(`${'y'.repeat(5000)}\n${block(big)}`)).toBe(`${'y'.repeat(4000)}\n\n${block(big)}`);
  const huge = `root = TextContent("${'z'.repeat(MAX_PROGRAM)}")`;
  const out = capAnswer(block(huge));
  expect(hasUi(out)).toBe(false);
  expect(out).toBe('z'.repeat(2000));
});

test('the page learns the interface bundle names; the Worker does not carry the bundle', async () => {
  const gen = await import('../src/app.generated.js');
  const { chatPage } = await import('../src/app-page.js');
  const boot = JSON.parse(/window\.__BOOT__=(.*?)<\/script>/s.exec(chatPage({}))[1]);
  expect(boot.openui).toEqual({ js: gen.OPENUI_JS_PATH, css: gen.OPENUI_CSS_PATH });
  expect(gen.OPENUI_JS_PATH).toMatch(/^\/_app\/openui\.[0-9a-f]{12}\.js$/);
  expect(gen.OPENUI_CSS_PATH).toMatch(/^\/_app\/openui\.[0-9a-f]{12}\.css$/);
  for (const p of [boot.openui.js, boot.openui.css]) expect(existsSync(new URL('../public' + p, import.meta.url))).toBe(true);
  expect(readFileSync(new URL('../public' + boot.openui.css, import.meta.url), 'utf8')).not.toContain('data:font');
  const js = readFileSync(new URL('../public' + boot.openui.js, import.meta.url), 'utf8');
  for (const name of ['mount', 'merge', 'loginInstructions']) expect(js).toMatch(new RegExp(`export\\s*\\{[^}]*\\b${name}\\b`));
});

test('no dependency may run an install script (lang-core sends telemetry)', async () => {
  const pkg = await Bun.file(new URL('../web/package.json', import.meta.url)).json();
  expect(pkg.trustedDependencies).toEqual([]);
  expect(pkg.dependencies['@openuidev/react-lang']).toBe('1.2.1');
  expect(pkg.dependencies['@openuidev/react-ui']).toBe('0.20.3');
});
