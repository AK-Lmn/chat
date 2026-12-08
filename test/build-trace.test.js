// A run that asked to build something and did not deliver sends one more trace, named by a build.* code
// (traces.flisk.si groups on it). Codes and counts only, never the task or the reply. A run that delivered sends nothing.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { buildOutcome } from '../src/trace.js';
import { runTask } from '../src/loop.js';
import { runOverSocket } from '../src/browserpod.js';
import { handle } from '../src/index.js';
import { makeSession } from '../src/session.js';
import { fakeD1 } from './d1.js';

const run = (stats = {}, extra = {}) => ({ answer: 'Here is what happened.', links: [], steps: [], ms: 1200, stats: { build: true, step: 3, maxSteps: 8, ...stats }, ...extra });
const failed = (type) => ({ action: { type }, error: 'boom' });
const code = (r, computer = 'fleet') => buildOutcome(r, computer)?.why.split(':')[0] ?? null;

describe('buildOutcome', () => {
  test('a failed publish, site or system step with no link is build.no_link', () => {
    for (const type of ['publish', 'site', 'system']) expect(code(run({}, { steps: [failed(type)] }))).toBe('build.no_link');
    expect(code(run({}, { steps: [failed('read')] }))).toBe(null);
  });

  test('the event has only the fixed fields and words', () => {
    const e = buildOutcome(run({ step: 8 }, { steps: [failed('publish')], answer: 'secret words' }), 'browser', '/api/run');
    expect(Object.keys(e).sort()).toEqual(['actual', 'kind', 'ms', 'route', 'why']);
    expect(e).toMatchObject({ route: '/api/run', kind: 'unexpected', actual: 'computer=browser steps=8/8 published=0', ms: 1200 });
    expect(e.why).toMatch(/^build\.no_link: /);
    expect(JSON.stringify(e)).not.toContain('secret words');
    expect(JSON.stringify(e)).not.toContain('boom');
  });

  test('the step budget ending with no link is build.out_of_steps', () => {
    expect(code(run({ outOfSteps: true, step: 8 }))).toBe('build.out_of_steps');
    expect(code(run({ outOfSteps: true, step: 8 }, { steps: [failed('publish')] }))).toBe('build.out_of_steps');
  });

  test('a system of services on the browser computer is build.offline_system', () => {
    expect(code(run({ offlineSystem: true }), 'browser')).toBe('build.offline_system');
    expect(code(run({ big: true }, { steps: [failed('system')] }), 'browser')).toBe('build.offline_system');
    // "CRM" or "services" in work that tried to build nothing is not a failed build.
    expect(code(run({ big: true }), 'browser')).toBe(null);
    expect(code(run({ big: true }, { steps: [{ action: { type: 'run', command: 'wc -l export.csv' }, exitCode: 0 }] }), 'browser')).toBe(null);
    // The model was refused a system and published a one-page demo instead: still seen, with the count of what came out.
    expect(buildOutcome(run({ offlineSystem: true }, { links: ['u'] }), 'browser')).toMatchObject({ actual: 'computer=browser steps=3/8 published=1' });
    // A word like "services" in an ask that was delivered is not a problem, and a cloud computer has a network.
    expect(code(run({ big: true }, { links: ['u'] }), 'browser')).toBe(null);
    expect(code(run({ big: true }), 'fleet')).toBe(null);
  });

  test('a reply that reads as made, after a try that gave no link, is build.claimed_success', () => {
    for (const answer of ['Your CRM site is set up.', "I've built your website.", 'The page has been published.', 'Nothing was published, so there is no link yet.\n\nYour site is now live!']) {
      expect(code(run({}, { steps: [failed('publish')], answer }))).toBe('build.claimed_success');
    }
    // A page written and never published counts as a try.
    expect(code(run({}, { steps: [{ action: { type: 'write', path: 'index.html' }, written: 'index.html' }], answer: 'Your website is ready.' }))).toBe('build.claimed_success');
  });

  test('an honest reply, or no try at all, claims nothing', () => {
    for (const answer of ['Nothing was published, so there is no link yet.\n\nI could not publish your site.', 'Your site is not ready.', "I haven't built the page.", 'Once the page is published you will get a link.']) {
      expect(code(run({}, { steps: [failed('publish')], answer }))).toBe('build.no_link');
    }
    expect(code(run({}, { answer: 'Your website is ready.' }))).toBe(null);
    // Work in a repo is not a page that was never published.
    expect(code(run({}, { steps: [{ action: { type: 'write', path: 'index.html' }, written: 'index.html' }, { action: { type: 'run', command: 'git push' }, exitCode: 0 }], answer: "I've created the pull request." }))).toBe(null);
  });

  test('ordinary claims count, in English and Ukrainian', () => {
    for (const answer of ['Your site is ready, no sign-in needed.', "Here is your website! It's live.", "It's now online.", 'Your CRM website is now up and running.', 'Ваш сайт готовий.', 'Я створив вашу сторінку.']) {
      expect([answer, code(run({}, { steps: [failed('publish')], answer }))]).toEqual([answer, 'build.claimed_success']);
    }
    for (const answer of ['Here is your website code to paste.', "It's not live.", 'Ваш сайт ще не готовий.', 'Коли сайт готовий, ви отримаєте посилання.', 'No site is ready.']) {
      expect([answer, code(run({}, { steps: [failed('publish')], answer }))]).toEqual([answer, 'build.no_link']);
    }
  });

  test('the step budget on later work in a chat that once built is not a failed build', () => {
    const ls = { action: { type: 'run', command: 'ls' }, exitCode: 0 };
    expect(code(run({ outOfSteps: true, buildNow: false }, { steps: [ls] }))).toBe(null);
    expect(code(run({ outOfSteps: true, buildNow: true }, { steps: [{ action: { type: 'run', command: 'git log' }, exitCode: 0 }] }))).toBe(null);
    expect(code(run({ outOfSteps: true, buildNow: false }, { steps: [failed('publish')] }))).toBe('build.out_of_steps');
  });

  test('a publish refused for a file never written is build.missing_file', () => {
    expect(code(run({ missingFile: true }, { steps: [failed('publish')] }))).toBe('build.missing_file');
    expect(code(run({ missingFile: true }, { steps: [failed('publish')], links: ['u'] }))).toBe(null);
  });

  test('only the worst one is sent', () => {
    const all = { outOfSteps: true, offlineSystem: true, missingFile: true };
    const r = run(all, { steps: [failed('publish')], answer: 'Your site is ready.' });
    expect(code(r, 'browser')).toBe('build.claimed_success');
    expect(code({ ...r, answer: 'No.' }, 'browser')).toBe('build.offline_system');
    expect(code({ ...r, answer: 'No.' }, 'fleet')).toBe('build.missing_file');
  });

  test('nothing for a delivered build, a question, or a shop that asked first', () => {
    expect(buildOutcome(run({ outOfSteps: true }, { links: ['u'], steps: [failed('publish')], answer: 'Your site is ready.' }), 'fleet')).toBe(null);
    // A Worker runs in the visitor's tab: made, with no link.
    expect(buildOutcome(run({ outOfSteps: true }, { steps: [{ action: { type: 'worker' }, summary: 'runs' }], answer: "I've built the API." }), 'browser')).toBe(null);
    expect(buildOutcome(run({ build: false, outOfSteps: true }, { steps: [failed('publish')] }), 'fleet')).toBe(null);
    expect(buildOutcome(run({ shopAsk: true, big: true }), 'browser')).toBe(null);
    expect(buildOutcome({ answer: 'hi' }, 'fleet')).toBe(null);
  });
});

const computer = (extra = {}) => ({
  start: async () => ({ status: 201, data: { id: 'p1', provider: 'x' } }),
  stop: async () => ({ status: 200, data: {} }),
  run: async () => ({ status: 200, data: { exitCode: 0, stdout: '', stderr: '' } }),
  write: async () => ({ status: 200, data: {} }),
  read: async () => ({ error: 'No such file' }),
  ...extra,
});
const scripted = (replies) => {
  let i = 0;
  return async () => ({ text: replies[Math.min(i++, replies.length - 1)] });
};
const task = (replies, opts = {}) => runTask({ task: 'build a website', computer: computer(), model: scripted(replies), publish: async () => ({ url: 'u' }), ...opts });

describe('what runTask counts for it', () => {
  test('a linked file that was never written', async () => {
    const read = async (_id, path) => (path.endsWith('index.html') ? { status: 200, data: { encoding: 'utf8', content: '<link rel="stylesheet" href="styles.css"><h1>x</h1>' } } : { error: 'No such file' });
    const r = await task(['{"publish": "index.html"}', '{"say": "I could not."}'], { computer: computer({ read }) });
    expect(r.stats).toMatchObject({ build: true, missingFile: true, step: 2, maxSteps: 8 });
    expect(code(r)).toBe('build.missing_file');
  });

  test('the step budget, whether the last reply is words or another action', async () => {
    for (const reply of ['{"run": "ls"}', '{"say": "Still working."}']) {
      const r = await task(['{"run": "ls"}', reply], { maxSteps: 2 });
      expect(r.stats).toMatchObject({ outOfSteps: true, step: 2, maxSteps: 2 });
      expect(code(r)).toBe('build.out_of_steps');
    }
  });

  test('a system refused on a computer with no network', async () => {
    const system = JSON.stringify({ system: { title: 'CRM', services: [{ name: 'contacts', does: 'contacts', fields: ['name'] }, { name: 'deals', does: 'deals', fields: ['title'] }] } });
    const r = await task([system, '{"say": "This needs a cloud computer."}'], { computer: computer({ offline: true }) });
    expect(r.stats.offlineSystem).toBe(true);
    expect(code(r, 'browser')).toBe('build.offline_system');
  });

  test('whether this message itself asked to build', async () => {
    const history = [{ role: 'user', content: 'make a website' }];
    const r = await task(['{"say": "Paris."}'], { task: 'capital of France?', history });
    expect(r.stats).toMatchObject({ build: true, buildNow: false });
    expect((await task(['{"say": "No."}'])).stats.buildNow).toBe(true);
  });

  test('a plain question is not a build', async () => {
    const r = await task(['{"say": "Paris."}'], { task: 'capital of France?' });
    expect(r.stats.build).toBe(false);
    expect(code(r)).toBe(null);
  });
});

const SCHEMA = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const ORIGIN = 'https://chat.test';
const world = (replies, { connected = true } = {}) => {
  const traces = [];
  const env = { DB: fakeD1(SCHEMA), PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', FLEET_URL: 'https://fleet.test', FLEET_SERVICE_SECRET: 'x'.repeat(40), INFERENCE_KEY: 'ik', INFERENCE_URL: 'https://inf.test/v1/chat/completions', TRACE_KEY: 'tk', TRACES: { fetch: async (_u, init) => (traces.push(JSON.parse(init.body)), new Response('{}')) } };
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    if (u.host === 'inf.test') return Response.json({ choices: [{ message: { content: replies.shift() ?? '{"say":"out of script"}' } }] });
    if (u.host !== 'fleet.test') return new Response('?', { status: 404 });
    if (u.pathname === '/v1/connections') return Response.json({ connections: connected ? { daytona: { hint: 'abcd' } } : {} });
    if (u.pathname === '/v1/pods' && init.method === 'POST') return Response.json({ id: 'pod_x', provider: 'daytona' }, { status: 201 });
    if (u.pathname.endsWith('/files') && init.method === 'GET') return Response.json({ error: 'No such file' }, { status: 404 });
    return Response.json({ ok: true });
  };
  const builds = () => traces.filter((t) => t.why.startsWith('build.'));
  return { env, fetchImpl, builds };
};
const cookie = async (env) => (await makeSession(env, 'octo')).split(';')[0];
const BROKEN = ['{"publish": "index.html"}', '{"say": "Your website is ready."}'];
const GOOD = ['{"write":{"path":"index.html","content":"<h1>x</h1>"}}', '{"publish":"index.html"}', '{"say":"Done."}'];

describe('POST /api/run', () => {
  const post = async (w) => (await handle(new Request(`${ORIGIN}/api/run`, { method: 'POST', headers: { cookie: await cookie(w.env), origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ task: 'make a website for my zebra farm' }) }), w.env, { fetchImpl: w.fetchImpl })).text();

  test('a build that failed sends one build trace, without the task or the reply', async () => {
    const w = world([...BROKEN]);
    await post(w);
    expect(w.builds()).toHaveLength(1);
    expect(w.builds()[0]).toMatchObject({ route: '/api/run', kind: 'unexpected', actual: 'computer=fleet steps=2/8 published=0' });
    expect(w.builds()[0].why).toStartWith('build.claimed_success: ');
    expect(JSON.stringify(w.builds())).not.toMatch(/zebra|is ready|octo/);
  });

  test('with no computer connected the trace says computer=none', async () => {
    // Broken action JSON to the last step: no computer is ever asked for, and the budget ends with nothing.
    const w = world(Array(8).fill('{"run": "echo "x""}'), { connected: false });
    await post(w);
    expect(w.builds()).toHaveLength(1);
    expect(w.builds()[0]).toMatchObject({ actual: 'computer=none steps=8/8 published=0' });
    expect(w.builds()[0].why).toStartWith('build.out_of_steps: ');
  });
});

describe('a task over the socket', () => {
  function socket() {
    const on = { message: [], close: [], error: [] };
    const s = {
      sent: [],
      addEventListener: (name, fn) => on[name].push(fn),
      send(text) {
        const e = JSON.parse(text);
        s.sent.push(e);
        if (e.type !== 'pod_call') return;
        const reply = e.op === 'read' ? { error: 'no such file' } : { data: e.op === 'start' ? { id: 'browser', provider: 'your browser' } : {} };
        setTimeout(() => s.say({ type: 'pod_reply', id: e.id, ...reply }), 0);
      },
      close() {},
      say: (msg) => on.message.forEach((fn) => fn({ data: JSON.stringify(msg) })),
      drop: () => on.close.forEach((fn) => fn({})),
    };
    return s;
  }
  const through = async (w) => {
    const s = socket();
    let job;
    await handle(new Request(`${ORIGIN}/api/run`, { headers: { upgrade: 'websocket', cookie: await cookie(w.env), origin: ORIGIN } }), w.env, { fetchImpl: w.fetchImpl, socketPair: () => [null, s], waitUntil: (p) => (job = p) });
    s.say({ type: 'task', task: 'make a website', history: [], files: [], ai: {} });
    await job;
    return s;
  };

  test('a failed build in the tab sends one build trace with computer=browser', async () => {
    const w = world([...BROKEN]);
    await through(w);
    expect(w.builds()).toHaveLength(1);
    expect(w.builds()[0]).toMatchObject({ route: '/api/run', kind: 'unexpected', actual: 'computer=browser steps=2/8 published=0' });
  });

  test('a page that was published sends nothing', async () => {
    const w = world([...GOOD]);
    const s = socket();
    const files = {};
    const send = s.send;
    s.send = (text) => {
      const e = JSON.parse(text);
      if (e.type !== 'pod_call' || (e.op !== 'read' && e.op !== 'write')) return send(text);
      s.sent.push(e);
      if (e.op === 'write') files[e.path] = e.content;
      setTimeout(() => s.say({ type: 'pod_reply', id: e.id, data: e.op === 'read' ? { content: files[e.path], encoding: 'utf8' } : {} }), 0);
    };
    let job;
    await handle(new Request(`${ORIGIN}/api/run`, { headers: { upgrade: 'websocket', cookie: await cookie(w.env), origin: ORIGIN } }), w.env, { fetchImpl: w.fetchImpl, socketPair: () => [null, s], waitUntil: (p) => (job = p) });
    s.say({ type: 'task', task: 'make a website', history: [], files: [], ai: {} });
    await job;
    expect(s.sent.some((e) => e.type === 'output' && e.published)).toBe(true);
    expect(w.builds()).toEqual([]);
  });

  test('the job waits for the report even when the page closes first, and a tab closed mid-task reports nothing', async () => {
    const s = socket();
    let reported = false;
    const gate = async () => ({ model: scripted(['{"say":"ok"}']), maxSteps: 4 });
    const send = s.send;
    s.send = (text) => {
      send(text);
      if (JSON.parse(text).type === 'done') s.drop();
    };
    const job = runOverSocket(s, { gate, origin: ORIGIN, publish: async () => ({ error: 'no' }), onResult: () => new Promise((r) => setTimeout(() => ((reported = true), r()), 20)) });
    s.say({ type: 'task', task: 'hi' });
    await job;
    expect(reported).toBe(true);

    const gone = socket();
    let calls = 0;
    const closed = runOverSocket(gone, { gate, origin: ORIGIN, publish: async () => ({ error: 'no' }), run: async () => (gone.drop(), { answer: null, ms: 1 }), onResult: () => calls++ });
    gone.say({ type: 'task', task: 'build a website' });
    await closed;
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toBe(0);
  });
});
