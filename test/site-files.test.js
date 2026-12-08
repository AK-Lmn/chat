import { describe, expect, test } from 'bun:test';
import { appPage } from '../src/page.js';
import { externalAssets, inlineLocal, localImages, MAX_LAYOUT_BYTES, runTask, unescapeFile } from '../src/loop.js';
import { SYSTEM } from '../src/prompt.js';

const scripted = (...texts) => { let i = 0; return async () => ({ text: texts[Math.min(i++, texts.length - 1)] }); };
const disk = (files) => async (path) => (path in files ? { status: 200, data: { encoding: 'utf8', content: files[path] } } : { error: `No such file: ${path}` });
const mockComputer = (files = {}) => ({
  start: async () => ({ status: 201, data: { id: 'p1', provider: 'upstash' } }),
  stop: async () => ({ status: 200, data: {} }),
  run: async () => ({ status: 200, data: { exitCode: 0, stdout: '', stderr: '' } }),
  write: async (id, path, content) => ((files[path] = content), { status: 200, data: {} }),
  read: async (id, path) => disk(files)(path),
});

describe('a site written as separate files is published as one page', () => {
  test('stylesheets and scripts next to the page are put into it; other links stay', async () => {
    const html = '<html><head><link rel="stylesheet" href="styles.css"><link rel="icon" href="icon.png"><link rel="stylesheet" href="https://fonts.example/x.css"><script src="app.js" defer></script></head><body><h1>Hearth</h1></body></html>';
    const r = await inlineLocal(html, '~/site/index.html', disk({ '~/site/styles.css': 'h1{color:red}', '~/site/app.js': 'go("</script>")' }));
    expect(r.missing).toEqual([]);
    expect(r.html).toContain('<style>\nh1{color:red}\n</style>');
    expect(r.html).toContain('<link rel="icon" href="icon.png">');
    expect(r.html).toContain('https://fonts.example/x.css');
    expect(r.html).not.toContain('src="app.js"');
    // The deferred script runs after the page, as it would have: it moves to the end of the body.
    expect(r.html).toMatch(/<h1>Hearth<\/h1><script>\ngo\("<\\\/script>"\)\n<\/script>\n<\/body>/);
  });

  test('a module script stays where it is, with its type', async () => {
    const r = await inlineLocal('<head><script type="module" src="./js/main.js"></script></head>', 'site/index.html', disk({ 'site/js/main.js': 'x()' }));
    expect(r.html).toBe('<head><script type="module">\nx()\n</script></head>');
  });

  test('a linked file that is not there is reported', async () => {
    const r = await inlineLocal('<link rel="stylesheet" href="styles.css">', '~/site/index.html', disk({}));
    expect(r.missing).toEqual(['styles.css']);
  });

  test('a picture next to the page goes into it, so the published page shows it (2026-11-15: cat.jpg was left behind)', async () => {
    const read = async (path) => (path === '~/site/cat.jpg' ? { status: 200, data: { encoding: 'base64', content: '/9j/4AAQ\nSkZJRg==' } } : path === '~/site/mark.svg' ? { status: 200, data: { encoding: 'utf8', content: '<svg xmlns="http://www.w3.org/2000/svg"/>' } } : { error: `No such file: ${path}` });
    const html = '<body><img src="cat.jpg" alt="A cat taking a mirror selfie"><img alt="mark" src=\'./mark.svg\'><img src="https://example.com/a.png"><img src="data:image/png;base64,AAAA"></body>';
    const r = await inlineLocal(html, '~/site/index.html', read);
    expect(r.missing).toEqual([]);
    expect(r.pictures).toBe(2);
    expect(r.html).toContain('<img src="data:image/jpeg;base64,/9j/4AAQSkZJRg==" alt="A cat taking a mirror selfie">');
    expect(r.html).toContain(`src="data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}"`);
    expect(r.html).toContain('<img src="https://example.com/a.png">');
    expect(localImages(r.html)).toEqual([]);
    expect(localImages(html)).toEqual(['cat.jpg', './mark.svg']);
  });

  test('a picture that is not there, or was read as text, is reported and never published as a broken image', async () => {
    const read = async (path) => (path === 'site/b.jpg' ? { status: 200, data: { encoding: 'utf8', content: 'garbled' } } : { error: 'No such file' });
    const r = await inlineLocal('<img src="a.jpg"><img src="b.jpg"><img src="notes.txt">', 'site/index.html', read);
    expect(r.missing).toEqual(['a.jpg', 'b.jpg', 'notes.txt']);
    expect(r.pictures).toBe(0);
  });

  test('cat replay: the page with its picture is published whole, with room for the picture', async () => {
    const jpg = 'QUJD'.repeat(70000); // 280 KB of base64: over the plain page limit
    const files = { '~/site/cat.jpg': { encoding: 'base64', content: jpg } };
    const computer = {
      start: async () => ({ status: 201, data: { id: 'p1', provider: 'upstash' } }),
      stop: async () => ({ status: 200, data: {} }),
      run: async () => ({ status: 200, data: { exitCode: 0, stdout: '', stderr: '' } }),
      write: async (id, path, content) => ((files[path] = { encoding: 'utf8', content }), { status: 200, data: {} }),
      read: async (id, path) => (files[path] ? { status: 200, data: files[path] } : { error: `No such file: ${path}` }),
    };
    const page = '<html><body><h1>Cat Mirror Selfie</h1><img src="cat.jpg" alt="A cat taking a mirror selfie"></body></html>';
    const published = [];
    const out = await runTask({
      task: 'make a web page with a photo of my cat taking a mirror selfie', computer, origin: 'https://chat.test',
      model: scripted(JSON.stringify({ write: { path: '~/site/index.html', content: page } }), '{"publish": "~/site/index.html"}', '{"say": "Your page is live: https://chat.test/s/abc"}'),
      publish: async (html, o) => (published.push({ html, limit: o?.limit }), { url: 'https://chat.test/s/abc' }),
    });
    expect(published.length).toBe(1);
    expect(localImages(published[0].html)).toEqual([]);
    expect(published[0].html).toContain('src="data:image/jpeg;base64,QUJD');
    expect(published[0].limit).toBe(MAX_LAYOUT_BYTES);
    expect(out.stats.errors).toBe(0);
  });

  test('bakery replay (2026-11-14): index.html, styles.css and app.js published as one page, no Flisk', async () => {
    const computer = mockComputer();
    const page = '<html><head><link rel="stylesheet" href="styles.css"></head><body><h1>Hearth &amp; Crumb</h1>' + '<section>Fresh bread every morning.</section>'.repeat(40) + '<script src="app.js"></script></body></html>';
    const model = scripted(
      JSON.stringify({ write: { path: '~/site/index.html', content: page } }),
      JSON.stringify({ write: { path: '~/site/styles.css', content: 'body{font-family:system-ui}' } }),
      JSON.stringify({ write: { path: '~/site/app.js', content: 'document.title="Hearth"' } }),
      '{"publish": "~/site/index.html"}',
      '{"say": "https://chat.flisk.si/s/x"}',
    );
    const published = [];
    const r = await runTask({ task: 'bakery website with many sections, as separate files (index.html, styles.css, app.js)', model, computer, publish: async (html) => (published.push(html), { url: 'https://chat.flisk.si/s/x' }) });
    expect(r.stats.errors).toBe(0);
    expect(published).toHaveLength(1);
    expect(published[0]).toContain('body{font-family:system-ui}');
    expect(published[0]).toContain('document.title="Hearth"');
    expect(published[0]).not.toContain('href="styles.css"');
  });
});

test('publish asks the model to repair native RSVP form handlers before publishing', async () => {
  const path = '~/site/index.html';
  const broken = '<html><form></form><script>messageEl.removeClass("hidden")</script></html>';
  const fixed = '<html><form></form><script>messageEl.classList.remove("hidden")</script></html>';
  let html = broken;
  const published = [];
  const replies = [
    JSON.stringify({ publish: path }),
    JSON.stringify({ write: { path, content: fixed } }),
    JSON.stringify({ publish: path }),
    '{"say":"Published"}',
  ];
  const computer = {
    start: async () => ({ data: { id: 'p1', provider: 'upstash' } }),
    stop: async () => ({ data: {} }),
    read: async () => ({ data: { encoding: 'utf8', content: html } }),
    write: async (_id, _path, content) => { html = content; return { data: {} }; },
  };
  const result = await runTask({
    task: 'make a party invitation web page with an RSVP form',
    computer,
    model: scripted(...replies),
    publish: async (page) => (published.push(page), { url: 'https://chat.flisk.si/s/x' }),
  });
  expect(result.stats.errors).toBe(1);
  expect(published).toHaveLength(1);
  expect(published[0]).toContain('messageEl.classList.remove("hidden")');
});

describe('the recipe names where the files go', () => {
  test('a Flisk website keeps the scaffold layout: index.html, src/style.css, src/main.ts', () => {
    expect(SYSTEM).toContain('<script type="module" src="/src/main.ts"></script>');
    expect(SYSTEM).toContain('href="/src/style.css"');
    expect(SYSTEM).toContain('never copy a file to a second place');
  });

  test('"What: A website" is a show-only page, never a Flisk app', () => {
    expect(SYSTEM).toContain('When the answers say "What: A website", it is a show-only website');
  });

  test('self-contained HTML instructions forbid external images, fonts, stylesheets and scripts', () => {
    expect(SYSTEM).toContain('no external images, fonts, stylesheets or scripts');
    expect(SYSTEM).toContain('inline SVG, CSS gradients or data: URIs');
  });
});

describe('externalAssets blocks CSP-blocked external resources on publish', () => {
  test('flags http(s):// and // URLs in src, srcset, stylesheet href, and CSS url()/@import, while ignoring comments, data:, #id, and <a> links', () => {
    const html = [
      '<html><head>',
      '<!-- old hero: <img src="https://example.com/old.jpg"> -->',
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">',
      '<link rel="icon" href="https://example.com/favicon.ico">',
      '<style>/* @import "https://example.test/unused.css"; */ @import "https://fonts.example/import.css"; .hero{background:url("https://cdn.example.com/bg.jpg")} .ok{background:url(data:image/svg+xml;base64,AAAA)} .clip{clip-path:url(#c)}</style>',
      '</head><body>',
      '<img src="https://via.placeholder.com/300x200/ddd/666" srcset="https://cdn.example.com/hero.jpg 1x, https://cdn.example.com/hero2x.jpg 2x" alt="Candle">',
      '<picture><source srcset="https://cdn.example.com/source.webp 1x"></picture>',
      '<img src="data:image/png;base64,AAAA" alt="Inline">',
      '<div style="background-image:url(\'//cdn.example.com/p.png\')"></div>',
      '<script src="http://cdn.example.com/app.js"></script>',
      '<a href="https://example.com">Outbound link</a>',
      '</body></html>',
    ].join('');
    expect(externalAssets(html)).toEqual([
      'https://via.placeholder.com/300x200/ddd/666',
      'https://cdn.example.com/hero.jpg',
      'https://cdn.example.com/hero2x.jpg',
      'https://cdn.example.com/source.webp',
      'http://cdn.example.com/app.js',
      'https://fonts.googleapis.com/css2?family=Inter',
      'https://fonts.example/import.css',
      'https://cdn.example.com/bg.jpg',
      '//cdn.example.com/p.png',
    ]);
    expect(externalAssets('<style>/* @import "https://example.test/unused.css"; */ body{color:navy}</style>')).toEqual([]);
  });

  test('publish rejects external placeholder/srcset/@import resources and succeeds once replaced with inline SVG', async () => {
    const computer = mockComputer();
    const bad = '<html><body><h1>Candle Shop</h1><img srcset="https://cdn.example.com/hero.jpg 1x" src="https://via.placeholder.com/300x200/ddd/666" alt="Soy Candle"></body></html>';
    const good = '<html><body><!-- <img src="https://example.com/old.jpg"> --><h1>Candle Shop</h1><img src="data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22/%3E" alt="Soy Candle"></body></html>';
    const published = [];
    const out = await runTask({
      task: 'make a candle shop page',
      computer,
      model: scripted(
        JSON.stringify({ write: { path: '~/site/index.html', content: bad } }),
        '{"publish": "~/site/index.html"}',
        JSON.stringify({ write: { path: '~/site/index.html', content: good } }),
        '{"publish": "~/site/index.html"}',
        '{"say": "https://chat.flisk.si/s/abc"}',
      ),
      publish: async (html) => (published.push(html), { url: 'https://chat.flisk.si/s/abc' }),
    });
    expect(out.stats.errors).toBe(1);
    expect(published).toHaveLength(1);
    expect(published[0]).toContain('data:image/svg+xml');
    expect(externalAssets(published[0])).toEqual([]);
  });
});

describe('the "What" guess from the request', () => {
  const page = appPage({ login: 'x' });
  const line = page.match(/const kind=(.*?);\n/)[1];
  const guess = new Function('task', `return ${line};`);

  test('a file name such as app.js does not make a website "A small app" (bakery, 2026-11-14)', () => {
    expect(guess('bakery website with many sections, as separate files (index.html, styles.css, app.js)')).toBe('A website');
  });

  test('a real app is still an app', () => {
    expect(guess('Build a tip calculator web page with a dark theme.')).toBe('A small app');
    expect(guess('a booking app for my salon')).toBe('A small app');
  });
});

describe('a file escaped twice is written with real line breaks (#671)', () => {
  const real = "const countEl = document.getElementById('count');\nlet count = 0;\n// don't reset\nbtn.addEventListener('click', () => {\n  countEl.textContent = ++count;\n});\n";
  const twice = real.replaceAll('\n', '\\n');

  test('a script is decoded and parses', () => {
    expect(() => new Function(twice)).toThrow(SyntaxError);
    expect(unescapeFile('~/c/app.js', twice)).toBe(real);
  });

  test('a stylesheet and a page are decoded, and a "\\n" inside a string stays', () => {
    expect(unescapeFile('s.css', '.a {\\n  color: red;\\n}\\n')).toBe('.a {\n  color: red;\n}\n');
    expect(unescapeFile('i.html', '<p>it\'s</p>\\n<script>\\nconst a = x.join("\\n");\\n</script>\\n<p>\'</p>'))
      .toBe('<p>it\'s</p>\n<script>\nconst a = x.join("\\n");\n</script>\n<p>\'</p>');
  });

  test('correct files and other kinds of file are left alone', () => {
    for (const [path, content] of [
      ['a.js', 'const t = s.split("\\n").join(\'{\\n};\\n\');'],
      ['a.js', 'x.split(/\\r\\n|\\n/);'],
      ['a.js', `${real}out("a;\\n");`],
      ['notes.md', twice],
    ]) expect(unescapeFile(path, content)).toBe(content);
  });

  test('the write action stores the decoded file', async () => {
    const files = {};
    const computer = {
      start: async () => ({ status: 201, data: { id: 'p1', provider: 'upstash' } }),
      stop: async () => ({ status: 200, data: {} }),
      write: async (id, path, content) => ((files[path] = content), { status: 200, data: {} }),
    };
    await runTask({
      task: 'make a click counter page', computer, origin: 'https://chat.test',
      model: scripted(JSON.stringify({ write: { path: '~/c/app.js', content: twice } }), '{"say": "Done."}'),
    });
    expect(files['~/c/app.js']).toBe(real);
  });
});

test('a script end tag with a space still ends the code part', () => {
  const page = String.raw`<body>\n<script>let a = 'x\ny';\nrun(a);\n</script >\n<p>it's done</p>\n</body>`;
  const out = unescapeFile('index.html', page);
  expect(out).toContain(String.raw`'x\ny'`);
  expect(out).toContain("<p>it's done</p>\n</body>");
});

test('a "\n" inside a regex literal stays, and a quote in one does not hide the code after it', () => {
  const minified = String.raw`a.replace(/;\n/g,"");b.split(/}\n/);`;
  expect(unescapeFile('a.js', minified)).toBe(minified);
  const quote = 's.replace(/"/g,\'q\');\nlet a = 1;\nlet b = "x";\n';
  expect(unescapeFile('a.js', quote.replaceAll('\n', '\\n'))).toBe(quote);
  const page = String.raw`<body>\n<p>a</p>\n<script>const re=/\n/;</script>\n</body>`;
  expect(unescapeFile('i.html', page)).toContain(String.raw`const re=/\n/;`);
});

test('a script without semicolons, alone or inside a correct page, is decoded', () => {
  const js = 'const a = 1\nconst b = 2\nrender()\n';
  const twice = js.replaceAll('\n', '\\n');
  expect(unescapeFile('a.js', twice)).toBe(js);
  const markup = (script) => `<body>\n<pre>a\\nb</pre>\n<script>${script}</script>\n</body>\n`;
  expect(unescapeFile('i.html', markup(twice))).toBe(markup(js));
});

describe('/styles.css and /app.js are read next to the page, or the page is not published (#936)', () => {
  const html = '<html><head><link rel="stylesheet" href="/styles.css"></head><body><div></div><script src="/app.js"></script></body></html>';
  test('written files are inlined', async () => {
    const r = await inlineLocal(html, '~/site/index.html', disk({ '~/site/styles.css': 'h1{color:red}', '~/site/app.js': 'quiz()' }));
    expect(r.missing).toEqual([]);
    expect(r.html).toContain('h1{color:red}');
    expect(r.html).toContain('quiz()');
  });
  test('files that are not there are reported', async () => {
    const r = await inlineLocal(html, '~/site/index.html', disk({}));
    expect(r.missing).toEqual(['/styles.css', '/app.js']);
  });
});

describe('a change to a layout page starts from that page (#937)', () => {
  const menu = { layout: 'menu', title: 'Crumb and Kettle', sections: [{ name: 'Bakery', items: [{ name: 'Sourdough loaf', price: '£4.50' }] }], hours: ['Tue-Fri 7am-3pm'] };
  test('the model gets the page, another layout is refused and left-out lists are kept', async () => {
    const published = [];
    const make = (reply) => runTask({
      task: 'make it lighter and add birthday cakes to order', computer: mockComputer(), model: reply.model,
      history: reply.history || [], loadSite: reply.loadSite, publish: async (page) => (published.push(page), { url: 'https://chat.flisk.si/s/0123456789abcdef' }),
    });
    await make({ model: scripted(JSON.stringify({ site: menu }), '{"say": "Done"}') });
    const seen = [];
    const replies = scripted(
      JSON.stringify({ site: { layout: 'landing', title: 'Crumb and Kettle', about: 'all in one paragraph' } }),
      JSON.stringify({ site: { layout: 'menu', title: 'Crumb and Kettle', about: 'Birthday cakes to order.' } }),
      '{"say": "Done"}',
    );
    await make({
      model: async (messages) => (seen.push(messages[0].content), replies()),
      history: [{ role: 'assistant', content: 'Here it is: https://chat.flisk.si/s/0123456789abcdef' }],
      loadSite: async (id) => (id === '0123456789abcdef' ? published[0] : ''),
    });
    expect(seen[0]).toContain('Sourdough loaf');
    expect(published).toHaveLength(2);
    expect(published[1]).toContain('Sourdough loaf');
    expect(published[1]).toContain('Tue-Fri 7am-3pm');
    expect(published[1]).toContain('Birthday cakes to order.');
    expect(published[1]).not.toContain('all in one paragraph');
  });
});
