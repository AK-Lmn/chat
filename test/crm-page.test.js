// A CRM ask got a pricing page as its live link, and the run was counted as delivered.
import { expect, test } from 'bun:test';
import { runTask } from '../src/loop.js';
import { parseAction, withSiteSpec } from '../src/loop.js';
import { KIT_MARK, withKit, withLook } from '../src/kit.js';
import { isBigApp, taskPrompt, wantsCrm } from '../src/prompt.js';
import { cleanSite, renderSite } from '../src/sites.js';
import { runInNewContext } from 'node:vm';
import { buildOutcome } from '../src/trace.js';

const CRM = 'Build a CRM website: Spider-Man vs Batman. Two teams, each with contacts, deals in a pipeline and a scoreboard.';

const SPEC = {
  layout: 'crm', title: 'Spider-Man vs Batman', tagline: 'Two teams',
  teams: [
    { name: 'Spider-Man', contacts: [{ name: 'Mary Jane Watson', role: 'Press', company: 'Daily Bugle' }], deals: [{ name: 'Web shooters', value: '$12,000', stage: 'won' }, { name: 'Photos', value: '3k', stage: 'Lead' }] },
    { name: 'Batman', contacts: [{ name: 'Lucius Fox', role: 'CTO', company: 'Wayne' }], deals: [{ name: 'Batmobile', value: 2500000, stage: 'Proposal' }] },
  ],
};

test('a CRM is told apart from a page about one', () => {
  expect(wantsCrm(CRM)).toBe(true);
  for (const task of ['a landing page for my CRM', 'a pricing page for a CRM', 'a website for our cleaning services', 'an acrmony quiz']) expect(wantsCrm(task)).toBe(false);
});

test('offline, a CRM is asked for as the ready layout', () => {
  expect(taskPrompt({ task: CRM, offline: true })).toContain('"site" action with layout "crm"');
  expect(taskPrompt({ task: CRM })).not.toContain('this computer has no network: your FIRST');
  expect(taskPrompt({ task: 'a coffee shop page', offline: true })).not.toContain('This task is a CRM');
});

test('records are cleaned: money read, unknown stage is a lead, contacts details removed, lists cut', () => {
  const spec = cleanSite(SPEC);
  expect(spec.teams[0].deals.map((d) => [d.value, d.stage])).toEqual([[12000, 'Won'], [3000, 'Lead']]);
  const many = cleanSite({ ...SPEC, teams: Array.from({ length: 9 }, (_, i) => ({ name: `T${i}`, contacts: [{ name: 'a@b.com' }, { name: 'Ann', role: 'ann@corp.com' }], deals: Array.from({ length: 30 }, () => ({ name: 'd', value: 'free', stage: 'maybe' })) })) });
  expect(many.teams).toHaveLength(4);
  expect(many.teams[0].contacts).toEqual([{ name: 'Ann', role: '', company: '' }]);
  expect(many.teams[0].deals).toHaveLength(12);
  expect(many.teams[0].deals[0]).toEqual({ name: 'd', value: 0, stage: 'Lead' });
});

test('a CRM with no records is refused with the shape to send', () => {
  for (const teams of [undefined, [], [{ name: 'Empty' }]]) expect(cleanSite({ ...SPEC, teams })).toBe(null);
  expect(parseAction('{"site": {"layout": "crm", "title": "x"}}').why).toContain('"teams"');
});

test('the page has a scoreboard, a pipeline and contacts, and no outside requests', () => {
  const html = renderSite(cleanSite(SPEC));
  for (const part of ['Spider-Man', 'Batman', 'Pipeline', 'Lead', 'Qualified', 'Proposal', 'Won', 'Mary Jane Watson', 'Lucius Fox', '$12,000', '$2,500,000']) expect(html).toContain(part);
  expect(html).not.toMatch(/(?:src|href)="https?:\/\/(?!chat\.flisk\.si)/);
});

test('model words are escaped, in the markup and in the script', () => {
  const html = renderSite(cleanSite({ ...SPEC, currency: '</s>', teams: [{ name: '<img src=x>', contacts: [{ name: '<b>' }], deals: [{ name: '"><script>' }] }] }));
  expect(html).not.toContain('<img src=x>');
  expect(html).not.toContain('"><script>');
  expect(html.match(/<\/script>/gi)).toHaveLength(1);
});

test('the page script is valid JavaScript', () => {
  const page = renderSite(cleanSite(SPEC));
  const script = page.slice(page.indexOf('<script>') + '<script>'.length, page.lastIndexOf('</script>'));
  const heard = [];
  runInNewContext(script, { document: { querySelectorAll: () => [], addEventListener: (type) => heard.push(type) } });
  expect(heard).toEqual(['click']);
});

const ask = (replies, offline = true) => {
  const published = [];
  let photos = 0;
  return runTask({ task: CRM, computer: { offline }, model: async () => ({ text: replies.shift() }), publish: async (h) => (published.push(h), { url: 'u' }), photo: async () => (photos++, '') })
    .then((r) => ({ r, published, photos }));
};

test('a pricing page is never published for a CRM, and the CRM layout then is', async () => {
  const { r, published, photos } = await ask(['{"site": {"layout": "prices", "title": "Spider-Man vs Batman"}}', JSON.stringify({ site: SPEC }), '{"say": "Here it is."}']);
  expect(r.steps[0].error).toContain('not a CRM');
  expect(published).toHaveLength(1);
  expect(published[0]).toContain('Pipeline');
  expect(photos).toBe(1);
  for (const part of ['Fraunces', 'class="hero"']) expect(published[0]).toContain(part);
  expect(published[0]).not.toContain('Get in touch');
  expect(r.links).toEqual(['u']);
  expect(buildOutcome(r, 'browser')).toBe(null);
});

test('a CRM page written and never published is said plainly', async () => {
  const published = [];
  const r = await runTask({ task: CRM, computer: { offline: true, start: async () => ({ status: 201, data: { id: 'p' } }), write: async () => ({ status: 200, data: {} }), stop: async () => ({ status: 200, data: {} }) }, model: (() => { const q = ['{"write": {"path": "~/index.html", "content": "<h1>x</h1>"}}', '{"say": "Ready to continue."}']; return async () => ({ text: q.shift() }); })(), publish: async (h) => (published.push(h), { url: 'u' }) });
  expect(r.answer).toStartWith('Nothing was published');
});

const result = (steps, stats = {}) => ({ answer: 'Ready to continue.', links: ['u'], steps, stats: { build: true, ...stats } });
const site = { action: { type: 'site' }, published: 'u' };
const wrote = { action: { type: 'write' }, written: '~/crm/index.html' };
const publish = { action: { type: 'publish' }, published: 'u' };

test('a link with later unpublished files, or a half-done page, is build.unfinished', () => {
  expect(buildOutcome(result([site, wrote]), 'browser').why).toStartWith('build.unfinished:');
  expect(buildOutcome(result([wrote, publish], { partial: true }), 'browser').why).toStartWith('build.unfinished:');
  expect(buildOutcome(result([wrote, publish]), 'browser')).toBe(null);
  expect(buildOutcome(result([site]), 'browser')).toBe(null);
});

test('a page written with no styling gets the app look; a styled one is left alone', async () => {
  const bare = withKit(withLook('<!doctype html><html><head><title>x</title></head><body><h1>Hi</h1></body></html>'));
  expect(bare).toContain('<head><style id="astryx">');
  expect(withLook('<h1>Hi</h1>')).toStartWith(KIT_MARK);
  for (const own of ['<style>h1{}</style>', '<h1 style="color:red">x</h1>', '<link rel="stylesheet" href="a.css">', `<head>${KIT_MARK}</head>`]) expect(withLook(own)).toBe(own);
});

const clean = (teams, more = {}) => cleanSite({ layout: 'crm', title: 't', teams, ...more });
const dealOf = (d) => clean([{ name: 'A', deals: [d], contacts: ['x'] }]).teams[0].deals[0];

test('the stage words a model really uses land in the right lane', () => {
  const table = {
    Won: ['Closed Won', 'Closed-Won', 'Won!', 'closed', 'Виграно', 'Gagné', 'Ganado', 'Gewonnen'],
    Proposal: ['Negotiation', 'Proposal Sent', 'Quote', 'Переговори', 'Angebot'],
    Qualified: ['Qualification', 'Contacted', 'Demo', 'Discovery'],
    Lead: ['New', 'Lead', '', 'maybe'],
  };
  for (const [stage, words] of Object.entries(table)) for (const word of words) expect([word, dealOf({ name: 'd', stage: word }).stage]).toEqual([word, stage]);
  expect(dealOf({ name: 'd', status: 'Won' }).stage).toBe('Won');
  expect(dealOf({ name: 'gone', stage: 'Closed Lost' })).toBeUndefined();
  expect(dealOf({ name: 'd', stage: { toString: 1, valueOf: 1 } }).stage).toBe('Lead');
});

test('money is read in the ways people write it', () => {
  const table = [
    ['€5.000', 5000], ['5.000 €', 5000], ['12.000 €', 12000], ['1.200.000', 1200000], ['1.234,56', 1235], ['$1,234.56', 1235], ['1,5M', 1500000], ['1.250M', 1250000],
    ["1'200'000", 1200000], ['1 200 000', 1200000], ['Rs 12,00,000', 1200000], ['2B', 2e9], ['$5 bn', 5e9], ['$2 billion', 2e9], ['3 млн', 3e6], ['250 тис', 250000],
    ['1e6', 1e6], ['3k', 3000], ['5000 MRR', 5000], ['3 months', 3], ['free', 0], [{ amount: 5 }, 5], [{ toString: 1, valueOf: 1 }, 0], [12.4, 12],
  ];
  for (const [given, value] of table) expect([given, dealOf({ name: 'd', value: given }).value]).toEqual([given, value]);
});

test('records in other shapes are kept, not dropped', () => {
  const [a] = clean([{ team: 'S', members: ['Mary Jane', { fullName: 'May' }, { firstName: 'A', lastName: 'B' }], pipeline: ['Web', { deal: 'Net', amount: 5000, status: 'Won' }] }]).teams;
  expect(a.contacts.map((c) => c.name)).toEqual(['Mary Jane', 'May', 'A B']);
  expect(a.deals).toEqual([{ name: 'Web', value: 0, stage: 'Lead' }, { name: 'Net', value: 5000, stage: 'Won' }]);
  expect(clean({ S: { contacts: ['x'] }, B: { contacts: ['y'] } }).teams.map((t) => t.name)).toEqual(['S', 'B']);
  const flat = clean([{ name: 'S', contacts: ['x'] }, { name: 'B' }], { deals: [{ name: 'd', team: 'batman' }] });
  expect(flat).toBe(null); // "batman" is a third team, and B stays empty
  expect(clean([{ name: 'S', contacts: ['x'] }, { name: 'B' }], { deals: [{ name: 'e', team: 'b' }] }).teams[1].deals).toHaveLength(1);
  expect(clean([{ name: 'S', contacts: ['x'] }, { name: 'B', contacts: ['y'] }], { deals: [{ name: 'orphan' }] })).toBe(null);
});

test('an unwrapped CRM, or records beside "site", still builds', () => {
  expect(parseAction(JSON.stringify(SPEC)).type).toBe('site');
  const { teams, ...rest } = SPEC;
  expect(parseAction(JSON.stringify({ site: rest, teams })).spec.teams).toHaveLength(2);
});

test('a cut-off CRM is asked for shorter', () => {
  const cut = JSON.stringify({ site: SPEC }).slice(0, 200);
  expect(parseAction(cut).why).toContain('SHORTER');
});

test('only an ask for a CRM is treated as one', () => {
  for (const task of ['Make a quiz about CRM basics', 'Make an event page for our CRM user meetup', 'A website for my CRM consulting agency', 'A menu for the CRM team lunch', 'Write a blog post about CRM', 'What is a CRM?', 'Fix the bug in my CRM code', 'fix the footer in my crm repo github.com/acme/crm and push', 'a page listing my crm repos from github.com/acme', 'Зроби лендінг для нашої CRM', 'Зроби сторінку з цінами для CRM']) expect([task, wantsCrm(task)]).toEqual([task, false]);
  for (const task of ['Build a CRM website with a home page', 'a CRM with a landing page and pipeline', 'Build a CRM to track pricing quotes', 'Build a CRM for the leads from our landing page', 'Build CRMs for two teams', 'Зроби црм для команди', 'Зроби СРМ сайт: Людина-павук проти Бетмена', 'add a deal to the CRM', 'Зроби просту CRM', 'Зроби для центру CRM']) {
    expect([task, wantsCrm(task), isBigApp(task)]).toEqual([task, true, true]);
  }
});

const run = async (replies, { task = CRM, computer = { offline: true }, ...more } = {}) => {
  const published = [];
  const seen = [];
  const last = [];
  const r = await runTask({ task, computer, model: async (m) => (seen.push(m.map((x) => x.content).join('\n')), last.push(m.at(-1).content), { text: replies.shift() ?? '{"say": "done"}' }), publish: async (h) => (published.push(h), { url: 'https://x/s/abc' }), photo: async () => '', ...more });
  return { r, published, seen, last };
};

test('a quiz about CRM is published as a quiz', async () => {
  const quiz = { layout: 'quiz', title: 'CRM', questions: [{ prompt: 'q', choices: ['a', 'b'], correctIndex: 0 }] };
  const { published } = await run([JSON.stringify({ site: quiz })], { task: 'Make a quiz about CRM basics' });
  expect(published).toHaveLength(1);
});

test('one team of a "vs" ask is not published as the whole', async () => {
  const { r, published } = await run([JSON.stringify({ site: { ...SPEC, teams: [SPEC.teams[0]] } }), JSON.stringify({ site: SPEC })]);
  expect(r.steps[0].error).toContain('only one team');
  expect(published).toHaveLength(1);
});

test('the refusals fit the computer: system with a network, the crm layout without', async () => {
  const net = await run(['{"site": {"layout": "prices", "title": "x"}}'], { computer: {} });
  expect(net.r.steps[0].error).toContain('"system" action');
  const off = await run(['{"system":{"title":"CRM","services":["contacts","deals"]}}', JSON.stringify({ site: SPEC })]);
  expect(off.last[1]).toContain('layout "crm"');
  expect(off.last[1]).not.toContain('self-contained index.html');
  expect(off.published).toHaveLength(1);
});

test('a change to the CRM on the page is not forced into a system', async () => {
  const page = renderSite(cleanSite(SPEC));
  const history = [{ role: 'assistant', content: 'https://chat.flisk.si/s/abc123def4567890' }];
  const { seen } = await run([], { task: 'add a deal to the CRM', computer: {}, history, loadSite: async () => withSiteSpec(page, cleanSite(SPEC)) });
  expect(seen[0]).toContain('The page you last made');
  expect(seen[0]).not.toContain('your FIRST action must be the "system"');
});

const files = { offline: true, start: async () => ({ status: 201, data: { id: 'p' } }), write: async () => ({ status: 200, data: {} }), read: async () => ({ status: 200, data: { encoding: 'utf8', content: '<h1>x</h1>' } }), stop: async () => ({ status: 200, data: {} }) };

test('a salvaged page is not also called unpublished', async () => {
  const { r } = await run(['{"write": {"path": "~/index.html", "content": "<h1>x</h1>"}}', '{"say": "Here is where it stands."}'], { task: 'Build a CRM website for my team', computer: files, maxSteps: 2 });
  expect(r.links).toHaveLength(1);
  expect(r.answer).not.toContain('Nothing was published');
});

test('the CRM page fits a phone, four teams and big totals, and leaves out empty sections', () => {
  const four = renderSite(clean(['a', 'b', 'c', 'd'].map((name) => ({ name, deals: [{ name: 'd', value: 1250000, stage: 'Won' }] }))));
  expect(four).toContain('class="scores four"');
  expect(four).toContain('--len:10');
  expect(four).toContain('.sec{grid-template-columns:minmax(0,1fr)}');
  expect(four).not.toContain('<th>Name</th>');
  expect(four).not.toContain('0 contacts');
  expect(four).toContain('Changes are not saved');
  expect(renderSite(clean([{ name: 'a', contacts: ['x'] }]))).not.toContain('class="board"');
});

test('a scrap of styling does not switch the look off for an app', () => {
  for (const page of [
    '<table></table><div style="display:none"></div>',
    '<div class="card"><div class="bar"><i style="width:60%"></i></div></div>',
    '<h1>a</h1><svg><rect style="fill:red"/></svg>',
    '<style>body{font-family:sans-serif}</style><input>',
    '<h1>a</h1><script>const style = "a", s = "<style>"</script>',
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap.css"><h1>a</h1>',
  ]) expect([page, withLook(page).includes(KIT_MARK)]).toEqual([page, true]);
  const game = '<style>body{margin:0}</style><canvas></canvas><button>go</button>';
  expect(withLook(game)).toBe(game);
  const big = `<style>${'.a{color:red}'.repeat(30)}</style><table></table>`;
  expect(withLook(big)).toBe(big);
});

test('the marker never lands inside a script', () => {
  const page = `<body><script>open().document.write('<html><head></head></html>')</script></body>`;
  expect(withLook(page)).toBe(KIT_MARK + page);
});

test('a page with none of the kit classes gets plain defaults, a kit page the kit', () => {
  const plain = withKit(`${KIT_MARK}<div class="board"><label><input type="checkbox">Milk</label></div>`);
  expect(plain).toContain('color-scheme:light}');
  expect(plain).not.toContain('grid-auto-flow:column');
  expect(withKit(`${KIT_MARK}<div class="app"></div>`)).toContain('grid-auto-flow:column');
  expect(withKit(`${KIT_MARK}<script>el.className = 'card'</script>`)).toContain('grid-auto-flow:column');
  expect(withKit(`${KIT_MARK}<div class="app"></div>`)).toContain('input:not(:where([type=checkbox]');
});

test('one of something is singular, a won amount never wraps, and a phone gets stacked contacts', () => {
  const html = renderSite(cleanSite({ ...SPEC, teams: [{ name: 'A', contacts: [{ name: 'Ann' }], deals: [{ name: 'd', value: 2500000, stage: 'Won' }] }] }));
  expect(html).toContain('1 deal · 1 contact<');
  expect(html).toContain('white-space:nowrap');
  expect(html).toContain('.lane:last-child .deal button{display:none}');
  expect(html).toContain('.people thead{display:none}');
});
