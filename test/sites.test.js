import { describe, expect, test } from 'bun:test';
import { MAX_LAYOUT_BYTES, parseAction, runTask } from '../src/loop.js';
import { SYSTEM } from '../src/prompt.js';
import { BROWSER_NOTE } from '../src/browserpod.js';
import { ACCENTS, SITE_HELP, cleanSite, LAYOUTS, money, photoPrompt, renderSite } from '../src/sites.js';
import { withPageLang } from '../src/lang.js';
import { PHOTOS_PER_DAY, PHOTOS_PER_LOGIN, pollinationsPhoto, sitePhoto } from '../src/photo.js';

const PHOTO = `data:image/jpeg;base64,${'A'.repeat(800 * 1024)}`;
const bytes = (h) => new TextEncoder().encode(h).length;

const scripted = (...texts) => { let i = 0; return async () => ({ text: texts[Math.min(i++, texts.length - 1)] }); };

const SAMPLES = {
  landing: { layout: 'landing', title: 'Moon Roast', tagline: 'Coffee roasted on Tuesdays', about: 'A small roastery.', button: 'Visit us', features: [{ title: 'Fresh', text: 'Roasted this week.' }, { title: 'Local', text: 'From the hill farm.' }] },
  portfolio: { layout: 'portfolio', title: 'Ana Ruiz', tagline: 'Illustrator', about: 'I draw books.', skills: ['Ink', 'Watercolour'], projects: [{ title: 'The Fox', text: 'A picture book.', tag: '2025' }] },
  menu: { layout: 'menu', title: 'Hearth & Crumb', tagline: 'Bakery', about: 'Bread every morning.', sections: [{ name: 'Bread', items: [{ name: 'Sourdough', price: '£4', text: 'Two days of rise.' }] }], hours: ['Mon-Fri 7-15', 'Sat 8-13'] },
  event: { layout: 'event', title: 'Sam & Lee', tagline: 'We are getting married', about: 'Join us.', when: '2027-06-12 15:00', where: 'The Old Mill', button: 'RSVP', schedule: [{ time: '15:00', title: 'Ceremony', text: 'In the garden.' }], speakers: ['Sam', 'Lee'] },
  prices: { layout: 'prices', title: 'Tidy', tagline: 'Cleaning plans', about: 'Weekly cleaning.', plans: [{ name: 'Basic', price: '£20', per: 'week', features: ['Kitchen'], best: false }, { name: 'Full', price: '£40', per: 'week', features: ['Whole home'], best: true }], faq: [{ q: 'Can I cancel?', a: 'Any time.' }] },
};

describe('every layout draws a full page', () => {
  test('every layout is covered by a sample or by the interactive quiz tests', () => {
    expect(LAYOUTS).toEqual([...Object.keys(SAMPLES), 'quiz', 'crm', 'app']);
  });

  for (const [name, raw] of Object.entries(SAMPLES)) {
    test(`${name}: a whole page with its title, phone styles, no scripts, nothing from elsewhere`, () => {
      const html = renderSite(cleanSite(raw));
      expect(html.startsWith('<!doctype html>')).toBe(true);
      expect(html).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">');
      expect(html).toMatch(/@media \(max-width:7[26]0px\)/);
      expect(html).toContain('<title>');
      expect(html).toContain('id="contact"');
      expect(html).not.toMatch(/<script/i);
      // Nothing is loaded from elsewhere: fonts and pictures are built in as data: URLs.
      expect(html).not.toMatch(/src="https?:|<link|@import|url\(\s*['"]?(https?:|\/\/)/i);
      expect(html).toContain('url(data:font/woff2;base64,');
      expect(bytes(html)).toBeLessThan(MAX_LAYOUT_BYTES);
    });
  }

  test('each layout shows its own parts', () => {
    expect(renderSite(cleanSite(SAMPLES.menu))).toContain('Sourdough');
    expect(renderSite(cleanSite(SAMPLES.menu))).toContain('Sat 8-13');
    expect(renderSite(cleanSite(SAMPLES.event))).toContain('The Old Mill');
    expect(renderSite(cleanSite(SAMPLES.event))).toContain('Ceremony');
    expect(renderSite(cleanSite(SAMPLES.prices))).toContain('Can I cancel?');
    expect(renderSite(cleanSite(SAMPLES.portfolio))).toContain('The Fox');
    expect(renderSite(cleanSite(SAMPLES.landing))).toContain('Roasted this week.');
  });

  test('the biggest allowed page, with a big photo, is still under the layout limit', () => {
    const long = 'x'.repeat(5000);
    const raw = { layout: 'menu', look: 'editorial', title: long, tagline: long, about: long, photo: long, hours: Array(50).fill(long), sections: Array(50).fill({ name: long, items: Array(50).fill({ name: long, price: long, text: long }) }) };
    expect(bytes(renderSite(cleanSite(raw), PHOTO))).toBeLessThan(MAX_LAYOUT_BYTES);
    // Slow on a busy machine (about 5 s under load): the size is what is checked, not the speed.
  }, 30000);
});

describe('looks, accents and the photo', () => {
  test('each layout has a look and an accent of its own, and the model can pick others', () => {
    expect(cleanSite(SAMPLES.menu)).toMatchObject({ look: 'cinematic', accent: 'forest' });
    expect(cleanSite(SAMPLES.portfolio)).toMatchObject({ look: 'editorial', accent: 'graphite' });
    expect(cleanSite({ ...SAMPLES.menu, look: 'Editorial', accent: 'flisk' })).toMatchObject({ look: 'editorial', accent: 'flisk' });
    expect(cleanSite({ ...SAMPLES.menu, colour: 'midnight' }).accent).toBe('midnight');
    expect(cleanSite({ ...SAMPLES.menu, look: 'pink', accent: 'neon' })).toMatchObject({ look: 'cinematic', accent: 'forest' });
  });

  test('the accent colour is used on the page', () => {
    for (const look of ['cinematic', 'editorial']) expect(renderSite(cleanSite({ ...SAMPLES.prices, look, accent: 'forest' }))).toContain(ACCENTS.forest[0]);
  });

  test('the photo is written once and used by the hero', () => {
    for (const look of ['cinematic', 'editorial']) {
      const html = renderSite(cleanSite({ ...SAMPLES.landing, look }), PHOTO);
      expect(html.split(PHOTO).length - 1).toBe(1);
      expect(html).toContain('var(--photo)');
    }
  });

  test('without a photo, or with something that is not one, the hero has no photo', () => {
    expect(renderSite(cleanSite(SAMPLES.landing))).not.toContain('--photo:');
    const html = renderSite(cleanSite(SAMPLES.landing), 'https://evil.example/x.jpg);background:red');
    expect(html).not.toContain('evil.example');
  });

  test('the photo prompt has the scene and asks for no text', () => {
    const p = photoPrompt(cleanSite({ ...SAMPLES.menu, photo: 'a loaf of sourdough on a dark oak table' }));
    expect(p).toContain('a loaf of sourdough on a dark oak table');
    expect(p).toContain('no text');
    expect(p).toMatch(/Cinematic 8k HDR/);
    expect(photoPrompt(cleanSite(SAMPLES.portfolio))).toContain('Ana Ruiz');
  });
});

describe('the page is safe and honest', () => {
  test('text is escaped, so a model reply cannot add markup', () => {
    const html = renderSite(cleanSite({ layout: 'landing', title: '<script>alert(1)</script>', about: '"><img src=x onerror=alert(1)>' }));
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
  });

  test('made-up emails and phone numbers are taken out; dates, times and prices stay', () => {
    const s = cleanSite({ layout: 'event', title: 'Party', about: 'Write to hello@party.com or call +44 20 7946 0958.', when: '2027-06-12 15:00', schedule: [{ time: '15:00', title: 'Cake', text: 'Tickets £12.50' }] });
    const html = renderSite(s);
    expect(html).not.toContain('hello@party.com');
    expect(html).not.toContain('7946');
    expect(html).toContain('2027-06-12 15:00');
    expect(html).toContain('£12.50');
  });

  test('the contact part only asks the owner to add their details', () => {
    const html = renderSite(cleanSite(SAMPLES.menu));
    expect(html).toContain('Add your address here');
    expect(html).toContain('Add your phone number here');
  });

  test('an unknown layout or a missing title is refused', () => {
    expect(cleanSite({ layout: 'shop', title: 'X' })).toBeNull();
    expect(cleanSite({ layout: 'landing' })).toBeNull();
    expect(cleanSite(null)).toBeNull();
  });
});

describe('the model can ask for a layout', () => {
  const quiz = {
    layout: 'quiz',
    title: 'Geography quiz',
    questions: [{ prompt: 'Capital of Japan?', choices: ['Tokyo', 'Osaka'], correctIndex: 0 }],
  };

  test('quiz actions require valid questions and preserve zero-based answers', () => {
    expect(parseAction(JSON.stringify({ site: quiz })).spec.questions).toEqual(quiz.questions);
    for (const question of [
      { ...quiz.questions[0], correctIndex: 2 },
      { ...quiz.questions[0], choices: ['Tokyo', ' Tokyo '] },
      { ...quiz.questions[0], choices: ['Tokyo', ''] },
      { ...quiz.questions[0], prompt: '' },
    ]) {
      const action = parseAction(JSON.stringify({ site: { ...quiz, questions: [question] } }));
      expect(action.type).toBe('bad');
      expect(action.why).toContain('correctIndex');
    }
  });

  test('a single-file quiz uses the site action without requesting a photo', async () => {
    const published = [];
    const photoRequests = [];
    const model = scripted(JSON.stringify({ site: quiz }), '{"say": "Done"}');
    const result = await runTask({
      task: 'Make a geography quiz in one HTML file',
      model,
      photo: async (...args) => photoRequests.push(args),
      publish: async (html) => (published.push(html), { url: 'https://chat.flisk.si/s/quiz' }),
    });
    expect(result.stats.errors).toBe(0);
    expect(photoRequests).toHaveLength(0);
    expect(published).toHaveLength(1);
    expect(published[0]).toContain('id="quiz-restart"');
  });

  test('quiz markup keeps prompt and choice text inside the escaped data attribute', () => {
    const questions = [{ prompt: '</script><p>Question</p>', choices: ['"Quoted"', '<b>Choice</b>'], correctIndex: 1 }];
    const html = renderSite(cleanSite({ ...quiz, questions }), '', 'ar');
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain('&lt;/script&gt;&lt;p&gt;Question&lt;/p&gt;');
    expect(html).toContain('&lt;b&gt;Choice&lt;/b&gt;');
    expect(html).not.toContain('</script><p>');
  });
  test('the instructions name the layouts, and the in-tab note prefers them', () => {
    for (const l of LAYOUTS) expect(SYSTEM).toContain(l);
    expect(SYSTEM).toContain('{"site":');
    expect(BROWSER_NOTE).toContain('"site"');
  });

  test('a site reply is read as a site action', () => {
    const a = parseAction(JSON.stringify({ site: SAMPLES.landing }));
    expect(a.type).toBe('site');
    expect(a.spec.title).toBe('Moon Roast');
  });

  test('a site with no layout gets a helpful retry message', () => {
    const a = parseAction('{"site": {"title": "X"}}');
    expect(a.type).toBe('bad');
    expect(a.why).toContain('landing');
  });

  test('a visitor gets a live page with no computer started', async () => {
    let started = 0;
    const computer = { start: async () => (started++, { status: 201, data: { id: 'p1' } }), stop: async () => ({ status: 200, data: {} }), run: async () => ({ status: 200, data: {} }) };
    const published = [];
    const events = [];
    const model = scripted(JSON.stringify({ site: SAMPLES.menu }), '{"say": "Your bakery page: https://chat.flisk.si/s/abc"}');
    const r = await runTask({ task: 'a menu page for my bakery', model, computer, emit: (e) => events.push(e), publish: async (html) => (published.push(html), { url: 'https://chat.flisk.si/s/abc' }) });
    expect(started).toBe(0);
    expect(published).toHaveLength(1);
    expect(published[0]).toContain('Sourdough');
    expect(r.stats.errors).toBe(0);
    expect(events.some((e) => e.type === 'site' && e.layout === 'menu')).toBe(true);
  });

  test('the page gets the drawn photo, and is still published when the photo fails', async () => {
    for (const photo of [async () => PHOTO, async () => { throw new Error('no neurons'); }]) {
      const published = [];
      const model = scripted(JSON.stringify({ site: SAMPLES.menu }), '{"say": "Done"}');
      const computer = { start: async () => ({ status: 201, data: { id: 'p1' } }), stop: async () => ({ status: 200, data: {} }), run: async () => ({ status: 200, data: {} }) };
      await runTask({ task: 'a menu page', model, computer, photo, publish: async (html, o) => (published.push([html, o]), { url: 'https://chat.flisk.si/s/abc' }) });
      expect(published).toHaveLength(1);
      expect(published[0][1].limit).toBe(MAX_LAYOUT_BYTES);
      expect(published[0][0].includes(PHOTO)).toBe(photo.toString().includes('PHOTO'));
    }
  });
});

describe('drawing the photo', () => {
  const fakeDb = () => {
    const rows = new Map();
    const prep = (sql) => ({
      bind: (...a) => ({
        all: async () => ({ results: [a[1], a[2]].filter((l) => rows.has(`${a[0]}|${l}`)).map((l) => ({ login: l, n: rows.get(`${a[0]}|${l}`) })) }),
        run: async () => {
          const k = `${a[0]}|${a[1]}`;
          const next = sql.includes('n - 1') ? Math.max(0, (rows.get(k) || 0) - 1) : (rows.get(k) || 0) + 1;
          rows.set(k, next);
          return { results: [{ n: next }] };
        },
      }),
    });
    return { rows, prepare: prep, batch: async (st) => Promise.all(st.map((x) => x.run())) };
  };
  const ai = (image) => ({ run: async (model, input) => (expect(input.prompt).toBeTruthy(), { image }) });

  test('a drawn photo comes back as a data: URL and is counted', async () => {
    const env = { DB: fakeDb(), AI: ai('B'.repeat(4000)) };
    expect(await sitePhoto(env, 'ana', 'bread')).toBe(`data:image/jpeg;base64,${'B'.repeat(4000)}`);
    const day = new Date().toISOString().slice(0, 10);
    expect(env.DB.rows.get(`${day}|ana`)).toBe(1);
    expect(env.DB.rows.get(`${day}|*`)).toBe(1);
  });

  test('over the cap per login, or for everybody, FLUX is skipped and only free Pollinations can answer', async () => {
    const env = { DB: fakeDb(), AI: { run: async () => { throw new Error('FLUX must not run over the cap'); } } };
    const day = new Date().toISOString().slice(0, 10);
    const down = async () => new Response('down', { status: 502 });
    env.DB.rows.set(`${day}|ana`, PHOTOS_PER_LOGIN);
    expect(await sitePhoto(env, 'ana', 'bread', { fetchImpl: down })).toBe('');
    env.DB.rows.set(`${day}|*`, PHOTOS_PER_DAY);
    expect(await sitePhoto(env, 'bo', 'bread', { fetchImpl: down })).toBe('');
    // Over the cap, Pollinations still draws: the cap protects FLUX neurons, which Pollinations does not use.
    const jpeg = new Uint8Array(5000).fill(7);
    const ok = async () => new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } });
    expect(await sitePhoto(env, 'ana', 'a cat', { fetchImpl: ok })).toBe(`data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`);
  });

  test('Pollinations is asked once more after a 402, then answers', async () => {
    const jpeg = new Uint8Array(5000).fill(7);
    let n = 0;
    const fetchImpl = async () => (++n === 1 ? new Response('{}', { status: 402, headers: { 'content-type': 'application/json' } }) : new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } }));
    expect(await pollinationsPhoto('a cat', { fetchImpl, retryMs: 1 })).toStartWith('data:image/jpeg;base64,');
    expect(n).toBe(2);
    n = -5; // always 402: one retry only, then no photo
    let calls = 0;
    expect(await pollinationsPhoto('a cat', { fetchImpl: async () => (calls++, new Response('{}', { status: 402 })), retryMs: 1 })).toBe('');
    expect(calls).toBe(2);
  });

  test('a failed, slow or empty model gives no photo instead of an error', async () => {
    const fetchImpl = async () => new Response('down', { status: 502 });
    expect(await sitePhoto({ DB: fakeDb(), AI: { run: async () => { throw new Error('3036'); } } }, 'a', 'x', { fetchImpl })).toBe('');
    expect(await sitePhoto({ DB: fakeDb(), AI: { run: () => new Promise(() => {}) } }, 'a', 'x', { ms: 20, fetchImpl })).toBe('');
    expect(await sitePhoto({ DB: fakeDb(), AI: ai('') }, 'a', 'x', { fetchImpl })).toBe('');
    expect(await sitePhoto({ DB: { prepare: () => { throw new Error('no such table'); } }, AI: ai('B'.repeat(4000)) }, 'a', 'x', { fetchImpl })).toBe('');
    expect(await sitePhoto({ DB: fakeDb() }, 'a', 'x', { fetchImpl })).toBe('');
  });

  test('when FLUX cannot draw (neurons used up), the picture comes from Pollinations with no key', async () => {
    const urls = [];
    const jpeg = new Uint8Array(5000).fill(7);
    const fetchImpl = async (u) => (urls.push(String(u)), new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } }));
    const out = await sitePhoto({ DB: fakeDb(), AI: { run: async () => { throw new Error('4006: used up your daily free allocation of 10,000 neurons'); } } }, 'a', 'a cat selfie', { fetchImpl });
    expect(out).toBe(`data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`);
    expect(urls[0]).toStartWith('https://image.pollinations.ai/prompt/a%20cat%20selfie?');
    // A page that is not a picture is no picture.
    expect(await sitePhoto({ DB: fakeDb() }, 'a', 'x', { fetchImpl: async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }) })).toBe('');
    // Switched off, nothing is fetched.
    urls.length = 0;
    expect(await sitePhoto({ DB: fakeDb(), NO_POLLINATIONS: '1' }, 'a', 'x', { fetchImpl })).toBe('');
    expect(urls).toEqual([]);
  });
});

describe('published pages use the page language and RTL direction (#750)', () => {
  const LOCALES = ['en', 'ja', 'zh', 'hi', 'de', 'uk', 'nl', 'ar', 'fr', 'es', 'da', 'tr'];

  test('renderSite sets <html lang> across all 10 supported locales and dir="rtl" for Arabic', () => {
    const spec = cleanSite(SAMPLES.landing);
    for (const loc of LOCALES) {
      const html = renderSite(spec, '', loc);
      expect(html).toContain(`<html lang="${loc}"${loc === 'ar' ? ' dir="rtl"' : ''}>`);
    }
    // Without an explicit lang (or when defaulted to 'en'), non-Latin text in the spec still sets the language.
    expect(renderSite(cleanSite({ ...SAMPLES.landing, title: 'カフェ東京' }))).toContain('<html lang="ja">');
    expect(renderSite(cleanSite({ ...SAMPLES.landing, title: 'مقهى' }), '', 'en')).toContain('<html lang="ar" dir="rtl">');
  });

  test('withPageLang rewrites default lang="en" or missing lang across all 10 locales, preserves data-* attrs, and fixes stale dir="ltr"', () => {
    for (const loc of LOCALES) {
      const out = withPageLang('<!doctype html><html lang="en"><body><p>Hello</p></body></html>', loc);
      expect(out).toContain(`<html lang="${loc}"${loc === 'ar' ? ' dir="rtl"' : ''}>`);
      const noLang = withPageLang('<!doctype html><html><body><p>Hello</p></body></html>', loc);
      expect(noLang).toContain(`<html lang="${loc}"${loc === 'ar' ? ' dir="rtl"' : ''}>`);
    }
    expect(withPageLang('<!doctype html><html data-lang="en" data-dir="ltr"><body><p>Hi</p></body></html>', 'ar'))
      .toContain('<html lang="ar" data-lang="en" data-dir="ltr" dir="rtl">');
    expect(withPageLang('<!doctype html><html lang="en" dir="ltr"><body><h1>مرحبا</h1></body></html>', 'ar'))
      .toContain('<html lang="ar" dir="rtl">');
    expect(withPageLang('<!doctype html><html lang="en"><body><h1>カフェへようこそ</h1></body></html>', '')).toContain('<html lang="ja">');
    expect(withPageLang('<!doctype html><html lang="en"><body><h1>مرحبا</h1></body></html>', 'en')).toContain('<html lang="ar" dir="rtl">');
  });

  test('runTask publishes a Japanese custom page with <html lang="ja">', async () => {
    const files = {};
    const computer = { start: async () => ({ status: 201, data: { id: 'p1' } }), stop: async () => ({ status: 200, data: {} }), run: async () => ({ status: 200, data: { exitCode: 0 } }), write: async (id, path, content) => ((files[path] = content), { status: 200, data: {} }), read: async (id, path) => (path in files ? { status: 200, data: { encoding: 'utf8', content: files[path] } } : { error: 'ENOENT' }) };
    const published = [];
    const out = await runTask({
      task: 'カフェのランディングページを作ってください',
      lang: 'ja',
      computer,
      model: scripted(
        JSON.stringify({ write: { path: '~/site/index.html', content: '<!doctype html><html lang="en"><body><h1>カフェ</h1></body></html>' } }),
        '{"publish": "~/site/index.html"}',
        '{"say": "公開しました: https://chat.flisk.si/s/abc"}',
      ),
      publish: async (html) => (published.push(html), { url: 'https://chat.flisk.si/s/abc' }),
    });
    expect(out.stats.errors).toBe(0);
    expect(published).toHaveLength(1);
    expect(published[0]).toContain('<html lang="ja">');
  });
});

test('both published looks provide 44 px contact and 24 px footer targets', () => {
  for (const look of ['cinematic', 'editorial']) {
    const page = renderSite(cleanSite({ ...SAMPLES.landing, look }));
    expect(page).toMatch(/\.nl\{[^}]*min-width:44px;min-height:44px/);
    expect(page).toMatch(/footer a\{[^}]*min-width:24px;min-height:24px/);
  }
});

describe('a programme keeps the time of day (#828)', () => {
  const event = (schedule) => renderSite(cleanSite({ layout: 'event', title: 'The Turning Page', about: 'A book club.', when: '2027-01-08 19:00', schedule }));

  test('a date and a time is shown whole', () => {
    const html = event([{ time: 'January 22, 2027 · 7:00 PM', title: 'Meet', text: 'Bring a book.' }]);
    expect(html).toContain('January 22, 2027 · 7:00 PM');
  });

  test('a longer value is cut on a space, with an ellipsis, never mid-word', () => {
    const html = event([{ time: 'Wednesday, 13 January 2027 · 19:00 onwards, doors at six', title: 'Meet', text: '' }]);
    expect(html).toContain('Wednesday, 13 January 2027 · 19:00…');
    // The word the 40-character cut lands in ("onwards,") is not left half-written.
    expect(html).not.toContain('onw…');
  });

  test('one day is "The day", several days are "Dates"', () => {
    expect(event([{ time: 'January 8, 2027 · 7:00 PM', title: 'A', text: '' }, { time: 'January 8, 2027 · 8:00 PM', title: 'B', text: '' }])).toContain('<h2>The day</h2>');
    expect(event([{ time: 'January 8, 2027 · 7:00 PM', title: 'A', text: '' }, { time: 'January 15, 2027 · 7:00 PM', title: 'B', text: '' }])).toContain('<h2>Dates</h2>');
    // Times alone never claimed more than one day in the first place.
    expect(event([{ time: '19:00', title: 'A', text: '' }, { time: '21:00', title: 'B', text: '' }])).toContain('<h2>The day</h2>');
  });

  test('a word that ends exactly at the limit is kept, so a PM is not dropped', () => {
    // The text up to and including "PM" is exactly 40 characters, with more after it: the cut must keep "PM".
    const html = event([{ time: 'Wednesday, 13 September 2027 at 10:00 PM Pacific time', title: 'Meet', text: '' }]);
    expect(html).toContain('Wednesday, 13 September 2027 at 10:00 PM…');
  });

  test('a clipped row and an unclipped row on the same day still say "The day"', () => {
    // The first value is over 40 characters, so it ends in "…"; the second is not clipped.
    const html = event([
      { time: 'Wednesday, 13 September 2027 at 10:00 PM Pacific time', title: 'A', text: '' },
      { time: 'Wednesday, 13 September 2027 at 8:00 PM', title: 'B', text: '' },
    ]);
    expect(html).toContain('Wednesday, 13 September 2027 at 10:00 PM…');
    expect(html).toContain('<h2>The day</h2>');
    // The other way round, and a clipped row on a different day is still "Dates".
    expect(event([{ time: 'Wednesday, 13 September 2027 at 8:00 PM', title: 'B', text: '' }, { time: 'Wednesday, 13 September 2027 at 10:00 PM Pacific time', title: 'A', text: '' }])).toContain('<h2>The day</h2>');
    expect(event([{ time: 'Wednesday, 13 September 2027 at 10:00 PM Pacific time', title: 'A', text: '' }, { time: 'Thursday, 14 September 2027 at 8:00 PM', title: 'B', text: '' }])).toContain('<h2>Dates</h2>');
  });

  test('trailing marks are trimmed without a regex, in linear time on a long run', () => {
    // A long run of spaces with no punctuation at the end is the input that made the old regexes backtrack.
    const t0 = Date.now();
    event([{ time: `January 8, 2027${' '.repeat(20000)}x`, title: 'A', text: '' }]);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(event([{ time: 'January 8, 2027 ·', title: 'A', text: '' }])).toContain('January 8, 2027');
  });

  test('ordinary date-and-time formats do not make one day look like several', () => {
    const one = (a, b) => event([{ time: a, title: 'A', text: '' }, { time: b, title: 'B', text: '' }]);
    for (const [a, b] of [
      ['Jan 8, 7:00 PM', 'Jan 8, 9:00 PM'],
      ['Jan 8 at 7 pm', 'Jan 8 at 9 pm'],
      ['Saturday 19:00', 'Saturday 21:30'],
      ['January 8, 2027 7:00 PM – 8:00 PM', 'January 8, 2027 8:00 PM – 9:00 PM'],
      ['2027-01-08 19:00', '2027-01-08 21:00'],
    ]) expect(one(a, b)).toContain('<h2>The day</h2>');
    expect(one('Jan 8, 7:00 PM', 'Jan 9, 7:00 PM')).toContain('<h2>Dates</h2>');
    expect(one('Saturday 19:00', 'Sunday 19:00')).toContain('<h2>Dates</h2>');
  });
});

test('published About copy renders inline formatting, line breaks and lists', () => {
  const html = renderSite(cleanSite({ layout: 'landing', title: 'カフェ東京', about: '**営業時間**\r\n月〜金 8:00–19:00\r\n- __土・日__\r\n- `水曜日`' }));
  expect(html).toContain('<p><strong>営業時間</strong><br>月〜金 8:00–19:00</p>');
  expect(html).toContain('<ul><li><strong>土・日</strong></li><li><code>水曜日</code></li></ul>');
});

describe('a price says which currency it is in (#826)', () => {
  const plan = (price, extra = {}) => ({ layout: 'prices', title: 'Tidy', about: 'Weekly cleaning.', plans: [{ name: 'Basic', price, per: 'month', features: ['Kitchen'] }], ...extra });

  test('a bare number takes the page currency, in the plans and in the facts strip', () => {
    const html = renderSite(cleanSite(plan('29', { currency: '€' })));
    expect(html).toContain('€29<small> / month</small>');
    expect(html).not.toContain('>29<small>');
    expect(html).toContain('Basic €29');
  });

  test('a price that already carries a symbol is left as the model wrote it', () => {
    const html = renderSite(cleanSite(plan('£29', { currency: '€' })));
    expect(html).toContain('£29<small> / month</small>');
    expect(html).not.toContain('€£29');
  });

  test('a decimal price takes the currency too', () => {
    const html = renderSite(cleanSite(plan('4.50', { currency: '$' })));
    expect(html).toContain('$4.50');
  });

  test('menu items get it as well', () => {
    const raw = { layout: 'menu', title: 'Hearth & Crumb', about: 'Bread every morning.', currency: '£', sections: [{ name: 'Bread', items: [{ name: 'Sourdough', price: '4.50' }] }] };
    expect(renderSite(cleanSite(raw))).toContain('£4.50');
  });

  test('with no page currency a bare price is shown as it came', () => {
    expect(renderSite(cleanSite(plan('29')))).toContain('>29<small> / month</small>');
  });

  test('the prompt the model reads shows a currency in both price examples', () => {
    expect(SITE_HELP).toContain('"price": "€29"');
    expect(SITE_HELP).toContain('"price": "£4.50"');
    expect(SITE_HELP).toContain('"currency"');
  });

  test('money leaves a symbol-carrying price alone and prefixes a bare one', () => {
    expect(money('£29', '€')).toBe('£29');
    expect(money('29', '€')).toBe('€29');
    expect(money('', '€')).toBe('');
  });
});

test('both published looks disable smooth scrolling under prefers-reduced-motion: reduce (#832)', () => {
  for (const look of ['cinematic', 'editorial']) {
    const page = renderSite(cleanSite({ ...SAMPLES.landing, look }));
    expect(page).toMatch(/@media \(prefers-reduced-motion:reduce\)\{[^}]*html\{scroll-behavior:auto\}/);
  }
});

describe('descriptive About and Skills sections (#831)', () => {
  for (const look of ['editorial', 'cinematic']) {
    test(`${look}: portfolio without about shows Skills`, () => {
      const html = renderSite(cleanSite({
        layout: 'portfolio',
        look,
        title: 'X',
        skills: ['a', 'b'],
      }));

      expect(html).toContain('<h1>X</h1>');
      expect(html).not.toContain('<h2>X</h2>');
      expect(html).toContain('<h2>What I work with</h2>');
      expect(html).toMatch(/class="lb">(?:<b>.*?<\/b> )?Skills<\/p>/);
      expect(html).not.toMatch(/class="lb">(?:<b>.*?<\/b> )?About<\/p>/);
      expect(html).not.toContain('class="lead"');
      expect(html).toContain('<ul class="tags"><li>a</li><li>b</li></ul>');
    });

    test(`${look}: portfolio with about keeps its About section`, () => {
      const html = renderSite(cleanSite({
        layout: 'portfolio',
        look,
        title: 'X',
        about: 'I design websites.',
        skills: ['Design'],
      }));

      expect(html).toContain('<h2>About me</h2>');
      expect(html).toContain('<div class="lead"><p>I design websites.</p></div>');
      expect(html).not.toContain('<h2>X</h2>');
    });
  }

  for (const layout of ['landing', 'menu', 'event', 'prices']) {
    test(`${layout}: About does not repeat the page title`, () => {
      for (const tagline of ['', 'X']) {
        const html = renderSite(cleanSite({
          layout,
          title: 'X',
          tagline,
          about: 'More information.',
        }));

        expect(html).toContain('<h1>X</h1>');
        expect(html).toContain('<h2>About</h2>');
        expect(html).not.toContain('<h2>X</h2>');
        expect(html).toContain('<div class="lead"><p>More information.</p></div>');
      }
    });
  }

  test('a distinct tagline is preserved', () => {
    const html = renderSite(cleanSite({
      layout: 'portfolio',
      title: 'X',
      tagline: 'Illustrator',
      about: 'I draw books.',
    }));

    expect(html).toContain('<h2>Illustrator</h2>');
  });

  test('portfolio without about or skills has no About section', () => {
    const html = renderSite(cleanSite({
      layout: 'portfolio',
      title: 'X',
    }));

    expect(html).not.toContain('<h2>About me</h2>');
    expect(html).not.toContain('<h2>What I work with</h2>');
    expect(html).not.toContain('<h2>X</h2>');
  });
});


describe('fallback heading collisions (#831)', () => {
  for (const layout of ['landing', 'menu', 'event', 'prices']) {
    test(`${layout}: title About uses Overview instead`, () => {
      const html = renderSite(cleanSite({
        layout,
        title: 'About',
        about: 'More information.',
      }));

      expect(html).toContain('<h1>About</h1>');
      expect(html).toContain('<h2>Overview</h2>');
      expect(html).not.toContain('<h2>About</h2>');
    });
  }

  test('portfolio titled About me uses a different heading', () => {
    const html = renderSite(cleanSite({
      layout: 'portfolio',
      title: 'About me',
      about: 'I design websites.',
    }));

    expect(html).toContain('<h2>About</h2>');
    expect(html).not.toContain('<h2>About me</h2>');
  });

  test('portfolio titled What I work with uses Skills', () => {
    const html = renderSite(cleanSite({
      layout: 'portfolio',
      title: 'What I work with',
      skills: ['Design', 'Research'],
    }));

    expect(html).toContain('<h2>Skills</h2>');
    expect(html).not.toContain('<h2>What I work with</h2>');
  });
});

test.each(['cinematic', 'editorial'])('localizes Japanese café labels in the %s layout', (look) => {
  const site = cleanSite({
    layout: 'landing',
    look,
    title: 'さくらカフェ',
    about: '静かな街角のカフェです。',
    features: [{ title: 'コーヒー', text: '毎日焙煎しています。' }],
  });
  const html = renderSite(site);
  expect(html).toContain('<html lang="ja">');
  for (const label of ['ご紹介', '詳しく見る', '概要', 'こだわり', 'お問い合わせ', 'メールアドレスを追加']) {
    expect(html).toContain(label);
  }
  for (const label of ['Introducing', 'Learn more', 'What you get', 'Made with care', 'Get in touch', 'Add your email here']) {
    expect(html).not.toContain(label);
  }
  expect(html).toContain('毎日焙煎しています。');
  expect(renderSite({ ...site, title: 'Café', about: 'Open daily', features: [] })).toContain('Get in touch');
});

test('localizes menu controls without translating the menu itself', () => {
  const site = cleanSite({
    layout: 'menu', title: 'さくらカフェ', sections: [{ name: 'お飲み物', items: [{ name: 'コーヒー' }] }],
    hours: ['月曜日 9:00-17:00'],
  });
  const html = renderSite(site, '', 'ja');
  for (const label of ['席を予約する', 'メニューを見る', '営業時間', '住所を追加', '電話番号を追加', 'お飲み物', 'コーヒー']) {
    expect(html).toContain(label);
  }
});
