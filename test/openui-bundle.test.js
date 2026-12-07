import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createElement } from '../web/node_modules/react/index.js';
import { renderToStaticMarkup } from '../web/node_modules/react-dom/server.js';
import View, { merge, programErrors, readAction, shownProgram } from '../web/src/openui/View.jsx';
import { chatLibrary, fullLibrary, pickLibrary } from '../web/src/openui/library.jsx';
import { cleanProps, imageUrl, linkUrl, markdown } from '../web/src/openui/rules.js';
import { TOOL_NAMES, createTools } from '../web/src/openui/tools.js';
import { config } from '../web/node_modules/zod/v4/index.js';
import { CONNECTOR_TOOLS } from '../src/ui-tools.generated.js';

const draw = (code, props = {}) => renderToStaticMarkup(createElement(View, { code, ...props }));
const EVIL = 'https://evil.example/x.png';

describe('address rules', () => {
  test('images: only data:image, /i/ and https://flisk.si', () => {
    for (const ok of ['data:image/png;base64,AAAA', '/i/abc.png', 'https://flisk.si/a.png']) expect(imageUrl(ok)).toBe(ok);
    for (const bad of [EVIL, '//evil.example/a', '/i/../api/run', '/api/run', 'https://flisk.si.evil.example/a', 'https://a@flisk.si/a', 'http://flisk.si/a', 'data:text/html,x', 'data:image/svg+xml,a),url(https://evil.example', 'javascript:alert(1)']) expect(imageUrl(bad)).toBe('');
  });

  test('links: only http and https', () => {
    expect(linkUrl('https://example.com/a b')).toBe('https://example.com/a%20b');
    for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'mailto:a@b.c', '/api/run', 'java\nscript:alert(1)']) expect(linkUrl(bad)).toBe('');
  });

  test('Markdown images that are not allowed stop being images', () => {
    expect(markdown('![a](/i/a.png) text')).toBe('![a](/i/a.png) text');
    for (const bad of [`![a](${EVIL})`, '![a][1]\n\n[1]: https://evil.example/x', `![a\\](/i/a) ](${EVIL})`, `![a\`](/i/a)\`](${EVIL})`, `![[n]](${EVIL})`]) expect(markdown(bad).startsWith('! [')).toBe(true);
  });

  test('nested props are cleaned and untouched parts keep their identity', () => {
    const same = { type: 'element', props: { text: 'hi', rows: [1, 2] } };
    expect(cleanProps(same)).toBe(same);
    const out = cleanProps({ images: [{ src: EVIL }], sources: [{ url: 'javascript:alert(1)' }], image: { src: EVIL }, codeString: '#![no_std]' });
    expect(out).toEqual({ images: [{ src: '' }], sources: [{ url: '' }], image: { src: '' }, codeString: '#![no_std]' });
  });

  test('every address-like prop of both libraries has a rule', () => {
    const keys = new Set();
    const walk = (o) => { if (o && typeof o === 'object') { Object.keys(o.properties || {}).forEach((k) => keys.add(k)); Object.values(o).forEach(walk); } };
    walk(chatLibrary.toJSONSchema());
    walk(fullLibrary.toJSONSchema());
    const addresses = [...keys].filter((k) => /^[a-z]/.test(k) && /src$|url|href|^image$|favicon|logo|avatar|poster|link/i.test(k));
    expect(addresses.sort()).toEqual(['bgImageSrc', 'image', 'src', 'url']);
  });
});

describe('rendering', () => {
  test('zod runs without eval', () => expect(config().jitless).toBe(true));

  test('the library follows the root', () => {
    expect(pickLibrary('root = Stack([])')).toBe(fullLibrary);
    expect(pickLibrary('root = Card([])')).toBe(chatLibrary);
    expect(draw('root = Card([t])\nt = TextContent("Hello there")')).toContain('Hello there');
  });

  test('a hostile image address is never rendered', () => {
    const programs = [
      `root = Card([a])\na = Image("alt", "${EVIL}")`,
      `root = Card([a])\na = ImageBlock("${EVIL}", "alt")`,
      `root = Card([a])\na = ImageGallery([{src: "${EVIL}", alt: "x"}])`,
      `root = Card([a])\na = TextContent("![x](${EVIL})")`,
      `root = Card([a])\na = MarkDownRenderer("![x](" + "${EVIL}" + ")")`,
    ];
    for (const code of programs) {
      const html = draw(code);
      expect(html).toContain('openui-scope');
      expect(html).not.toMatch(/(src="|url\(&quot;|url\()https:\/\/evil/);
    }
    expect(draw('root = Card([a])\na = Image("alt", "/i/ok.png")')).toContain('src="/i/ok.png"');
  });

  test('a password input is refused', () => {
    const html = draw('root = Card([f])\nf = Form("f", Buttons([Button("Go")]), [FormControl("Secret", Input("pw", "", "password"))])');
    expect(html).toContain('does not take passwords');
    expect(html).not.toContain('type="password"');
  });

  test('the host sets the direction', () => expect(draw('root = Card([])')).toContain('dir="auto"'));
});

describe('actions and edits', () => {
  test('javascript: never opens', () => {
    expect(readAction({ type: 'open_url', params: { url: 'javascript:alert(1)' } })).toBeNull();
    expect(readAction({ type: 'open_url', params: { url: 'https://example.com' } })).toEqual({ open: 'https://example.com/' });
  });

  test('a button sends its words with context and form values', () => {
    expect(readAction({ type: 'continue_conversation', humanFriendlyMessage: 'Go', params: {}, formState: {} })).toEqual({ send: { text: 'Go', context: undefined } });
    expect(readAction({ type: 'continue_conversation', humanFriendlyMessage: 'Go', params: { context: 'c' }, formState: { f: { a: 1 } } }).send.context).toEqual({ context: 'c', form: { f: { a: 1 } } });
  });

  test('query failures are not sent for correction, program faults are', () => {
    const errors = [{ source: 'query', code: 'tool-error' }, { source: 'query', code: 'tool-not-found' }, { source: 'parser', code: 'unknown-component' }, { source: 'parser', code: 'x', severity: 'warning' }];
    expect(programErrors(errors).map((e) => e.code)).toEqual(['tool-not-found', 'unknown-component']);
  });

  test('a streaming patch leaves the previous program on screen', () => {
    expect(shownProgram('a = TextContent("2")', 'root = Card([a])', true)).toBe('root = Card([a])');
    expect(shownProgram('a = TextContent("2")', 'root = Card([a])\na = TextContent("1")', false)).toContain('"2"');
    expect(shownProgram('root = Card([])', 'root = Card([a])', true)).toBe('root = Card([])');
  });

  // The editing cases of OpenUI's spec/fixtures/1.0: the statements left after the merge.
  const names = (program) => [...program.matchAll(/^(\$?\w+)\s*=/gm)].map((m) => m[1]);
  test.each([
    ['replace and add', 'root = Stack([a, b])\na = Text("A")\nb = Text("B")', 'root = Stack([a, b, c])\na = Text("A2")\nc = Text("C")', ['root', 'a', 'b', 'c']],
    ['delete and collect', 'root = Stack([a, b, c])\n$x = 1\na = Text("A")\nb = Text("B")\nc = Text("C")', 'root = Stack([a])\nb = null', ['root', '$x', 'a']],
    ['delete state', 'root = Stack([a])\n$x = 1\na = Text("A")', '$x = null', ['root', 'a']],
    ['fenced patch', 'root = Stack([a, b])\na = Text("A")\nb = Text("B")', 'Sure! I changed it, don\'t worry.\n```openui\na = Text("A2")\n```\nMore?', ['root', 'a', 'b']],
    ['no root, no collection', 'page = Stack([a])\na = Text("A")\nx = Text("X")', 'x = Text("X2")', ['page', 'a', 'x']],
  ])('merge: %s', (_, input, patch, statements) => expect(names(merge(input, patch))).toEqual(statements));

  test('merge onto nothing is the patch', () => expect(merge('', 'root = Card([])')).toBe('root = Card([])'));
});

describe('tools', () => {
  const server = (reply = () => ({ result: 1 })) => {
    const sent = [];
    let at = 0;
    const tools = createTools({ now: () => at, fetch: async (url, init) => { sent.push([url, JSON.parse(init.body)]); return Response.json(reply()); } });
    return { sent, tools, later: (ms) => { at += ms; } };
  };

  test('no tool outside the list', () => {
    expect(Object.keys(server().tools)).toEqual(TOOL_NAMES);
    expect(TOOL_NAMES).toEqual(['weather', 'day_out', 'web_search', ...Object.keys(CONNECTOR_TOOLS)]);
  });

  test('calls /api/ui-tool and keeps an answer for a minute', async () => {
    const { sent, tools, later } = server();
    expect(await tools.weather({ place: 'Kyiv', units: 'c' })).toBe(1);
    await tools.weather({ units: 'c', place: 'Kyiv' });
    expect(sent).toEqual([['/api/ui-tool', { name: 'weather', args: { place: 'Kyiv', units: 'c' } }]]);
    later(5 * 60_000);
    await tools.weather({ place: 'Kyiv', units: 'c' });
    expect(sent.length).toBe(2);
  });

  test('at most 30 calls in 10 minutes', async () => {
    const { sent, tools, later } = server();
    for (let i = 0; i < 30; i++) await tools.web_search({ query: `${i}` });
    await expect(tools.web_search({ query: 'more' })).rejects.toThrow('Too many');
    expect(sent.length).toBe(30);
    later(10 * 60_000);
    await tools.web_search({ query: 'more' });
    expect(sent.length).toBe(31);
  });

  test('an error is thrown and not kept', async () => {
    let n = 0;
    const { tools } = server(() => (n++ ? { result: 'ok' } : { error: 'No such place' }));
    await expect(tools.weather({ place: 'x' })).rejects.toThrow('No such place');
    expect(await tools.weather({ place: 'x' })).toBe('ok');
  });
});

// Typed values need a real DOM: the built bundle in Chromium. Skipped where Chromium is not installed;
// CHROMIUM_PATH points at another copy.
const executablePath = process.env.CHROMIUM_PATH || chromium.executablePath();
describe.skipIf(!existsSync(executablePath))('the built bundle in a browser', () => {
  test('state survives a re-render and a new mount', async () => {
    const out = mkdtempSync(join(tmpdir(), 'openui-'));
    const web = fileURLToPath(new URL('../web', import.meta.url));
    const { build } = await import('../web/node_modules/vite/dist/node/index.js');
    // bun test sets NODE_ENV=test, which would make Vite emit development JSX.
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await build({ root: web, configFile: join(web, 'vite.openui.config.js'), logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
    } finally {
      process.env.NODE_ENV = env;
    }
    const js = readFileSync(join(out, 'openui.js'), 'utf8');
    rmSync(out, { recursive: true, force: true });

    const browser = await chromium.launch({ executablePath });
    try {
      const page = await browser.newPage();
      await page.route('**/*', (r) => (r.request().url().endsWith('/o.js')
        ? r.fulfill({ contentType: 'text/javascript', body: js })
        : r.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="a"></div>' })));
      await page.goto('https://qa.test/');
      const code = 'root = Card([f])\nf = Form("f", Buttons([Button("Go")]), [FormControl("Name", Input("name", "your name"))])';
      await page.evaluate(async (code) => {
        const m = await import('/o.js');
        window.show = (state) => m.mount(document.getElementById('a'), { code, state, onState: (s) => { window.saved = s; } });
        window.handle = window.show(null);
        window.rerender = (next) => window.handle.update({ code: next, state: { f: { name: { value: '' } } } });
      }, code);
      const input = page.getByPlaceholder('your name');
      await input.fill('Olena');
      await page.evaluate((next) => window.rerender(next), `${code}\n`);
      await page.waitForTimeout(200);
      expect(await input.inputValue()).toBe('Olena');
      await page.evaluate(() => { window.handle.unmount(); window.handle = window.show(window.saved); });
      await input.waitFor();
      expect(await input.inputValue()).toBe('Olena');
    } finally {
      await browser.close();
    }
  }, 120_000);
});
