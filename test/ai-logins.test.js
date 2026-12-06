import { describe, expect, test } from 'bun:test';
import { cleanLogins, loadLogins } from '../src/ai-logins.js';
import worker from '../src/index.js';
import { resolveModel } from '../src/model.js';
import { makeSession } from '../src/session.js';
import { LOGIN_NO, loginGone, runWithLogin, serverMsgs } from '../web/src/ai-login.js';

globalThis.requestAnimationFrame ??= () => 0;
const { createChatRunner } = await import('../web/src/App.jsx');

const INF = 'https://inference.flisk.si';
const ROW = { id: 'login:claude:haiku', name: 'Claude Haiku (my login)', provider: 'anthropic', providerName: 'Anthropic', description: 'd', login: 'claude', model: 'haiku', runner: `${INF}/ai-login`, setup: 'Start the bridge' };
const answers = (fetch) => ({ INFERENCE: { fetch } });

describe('which logins a person has comes from inference', () => {
  test('it is asked about the person who is signed in', async () => {
    let asked;
    const rows = await loadLogins(answers(async (u, init) => { asked = [u, init.headers['x-flisk-login']]; return Response.json({ data: [ROW] }); }), 'ann', INF);
    expect(asked).toEqual([`${INF}/v1/ai-logins`, 'ann']);
    expect(rows).toEqual([{ ...ROW, price: '', free: false }]);
  });
  test('inference down, old or refusing: no logins, and no error', async () => {
    for (const f of [async () => { throw new Error('down'); }, async () => new Response('nope', { status: 404 }), async () => new Response('<html>'), async () => Response.json({})]) expect(await loadLogins(answers(f), 'ann', INF)).toEqual([]);
    expect(await loadLogins({}, 'ann', INF)).toEqual([]);
  });
  test('a row may only run on inference itself', () => {
    const bad = ['https://evil.example/x', 'javascript:alert(1)', 'http://inference.flisk.si/ai-login', '/ai-login', 'https://inference.flisk.si.evil.example/', undefined];
    expect(cleanLogins(bad.map((runner) => ({ ...ROW, runner })), INF)).toEqual([]);
    expect(cleanLogins([{ ...ROW, id: 'flisk-wolf-chat' }, null, 'x'], INF)).toEqual([]);
  });
  test('only a signed-in person on the full page gets them', async () => {
    const env = { PUBLIC_ORIGIN: 'https://chat.test', SESSION_SECRET: 's', FLEET_URL: 'https://fleet.test', FLEET_SERVICE_SECRET: 'x'.repeat(40), ...answers(async (u) => (String(u).endsWith('/v1/ai-logins') ? Response.json({ data: [ROW] }) : new Response('', { status: 500 }))) };
    const page = async (path, login) => (await worker.fetch(new Request(`https://chat.test${path}`, { headers: login ? { cookie: (await makeSession(env, login)).split(';')[0] } : {} }), env)).text();
    expect(await page('/', 'ann')).toContain(ROW.id);
    expect(await page('/', '')).not.toContain(ROW.id);
    expect(await page('/', 'anon-0123456789abcdef')).not.toContain(ROW.id);
    expect(await page('/embed', 'ann')).not.toContain(ROW.id);
    expect(await page('/classic', 'ann')).not.toContain(ROW.id);
  });
});

// A stand-in page: one iframe, and what it is told.
function browser() {
  const on = new Set(), posted = [];
  const frame = { contentWindow: { postMessage: (m, to) => posted.push([m, to]) }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.gone = true; } };
  return {
    frame, posted, listeners: on,
    deps: { doc: { createElement: () => frame, body: { appendChild: () => {} } }, win: { addEventListener: (_, f) => on.add(f), removeEventListener: (_, f) => on.delete(f) } },
    say: (data, origin = INF, source = frame.contentWindow) => [...on].forEach((f) => f({ data: { from: 'flisk-ai-login', ...data }, origin, source })),
  };
}
const MSGS = [{ role: 'user', content: 'hi' }];

describe('asking a login model', () => {
  test('the answer comes back in pieces, and the iframe is taken away', async () => {
    const b = browser(), evs = [];
    const run = runWithLogin(ROW, MSGS, (e) => evs.push(e), new AbortController().signal, b.deps);
    b.say({ ev: 'ready' }); b.say({ ev: 'ready' });
    expect(b.posted).toEqual([[{ cmd: 'generate', id: 'a', login: 'claude', model: 'haiku', messages: MSGS }, INF]]);
    b.say({ ev: 'delta', text: 'x' }, 'https://evil.example');
    b.say({ ev: 'delta', text: 'x' }, INF, {});
    b.say({ ev: 'delta', text: 'he' }); b.say({ ev: 'delta', text: 'llo' }); b.say({ ev: 'done' });
    expect(await run).toEqual({ status: 200 });
    expect(evs).toEqual([{ type: 'delta', text: 'he' }, { type: 'delta', text: 'llo' }]);
    expect([b.frame.src, b.frame.gone, b.listeners.size]).toEqual([ROW.runner, true, 0]);
  });
  test('a failure is shown in the words inference gave; a page that never starts is too', async () => {
    const b = browser(), evs = [];
    const run = runWithLogin(ROW, MSGS, (e) => evs.push(e), new AbortController().signal, b.deps);
    b.say({ ev: 'ready' }); b.say({ ev: 'error', error: 'Start it' });
    await run;
    await runWithLogin(ROW, MSGS, (e) => evs.push(e), new AbortController().signal, { ...browser().deps, startMs: 5 });
    expect(evs.map((e) => e.error)).toEqual(['Start it', 'The AI login did not start. Try again.']);
  });
  test('Stop takes the iframe away, which stops the answer', async () => {
    const b = browser(), ac = new AbortController();
    const run = runWithLogin(ROW, MSGS, () => {}, ac.signal, b.deps);
    ac.abort();
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect([b.frame.gone, b.listeners.size]).toEqual([true, 0]);
  });
});

describe('a message for a login model never reaches another AI', () => {
  async function send(opts, { sels = [ROW], fail = '', turns: first = [] } = {}) {
    globalThis.window ??= {}; globalThis.location ??= { origin: 'https://chat.test' };
    let turns = first, server = 0, long = 0, sel;
    const notes = [];
    const asked = [], sent = [], hist = { current: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] }, no = () => {};
    const { run } = createChatRunner({
      hist, memo: { current: { text: '', n: 0 } }, ctl: {}, longCtl: { current: [] }, runSeq: { current: 0 }, chatIdRef: { current: 'c' }, readerRef: {},
      getState: () => ({ busy: false, mode: 'build', turns, picked: [], sel, startLong: () => { long++; }, roll: no, aiBlock: () => ({}) }),
      setTurns: (f) => { turns = f(turns); }, setChatId: no, setLimit: no, setBusy: no, setPanel: no, setNavOpen: no, setNotice: (n) => notes.push(n), setChats: no,
      loadChats: () => [], saveChats: no, vaultReady: Promise.resolve(), markEngaged: no, podOk: () => true,
      runTask: async (p, onEv) => { server++; sent.push(p); onEv({ type: 'delta', text: 'free' }); return { status: 200 }; }, runInBrowser: async () => { server++; return { status: 200 }; },
      runWithLogin: async (m, messages, onEv) => { asked.push(messages); onEv(fail ? { type: 'error', error: fail } : { type: 'delta', text: 'yes' }); return { status: 200 }; },
    });
    for (sel of sels) await run(opts.again ?? 'hello', opts);
    return { asked, sent, notes, server, long, turn: turns.at(-1)?.t, own: turns.at(-1)?.own, hist: hist.current };
  }
  test('it goes to the login with the chat so far, even for "Take your time"', async () => {
    const r = await send({ long: true });
    expect(r.asked).toEqual([[{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'hello' }]]);
    expect([r.server, r.long, r.turn.text]).toEqual([0, 0, 'yes']);
    expect(r.hist.at(-1)).toEqual({ role: 'assistant', content: 'yes', own: true });
  });
  test('after a switch to another AI, the private part of the chat stays here', async () => {
    const r = await send({}, { sels: [ROW, { free: true }, ROW] });
    expect(r.sent[0].history).toEqual([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]);
    expect(r.asked[1].map((m) => m.content)).toEqual(['a', 'b', 'hello', 'yes', 'hello', 'free', 'hello']);
    const saved = JSON.parse(JSON.stringify(r.hist)); // as it is kept in the browser
    expect(serverMsgs(saved).map((m) => m.content)).toEqual(['a', 'b', 'hello', 'free']);
  });
  test('a login that is gone after a reload refuses, instead of using the free AI', async () => {
    expect(loginGone('flisk-wolf-chat')).toBeNull();
    const r = await send({}, { sels: [loginGone(ROW.id)] });
    expect([r.asked.length, r.server, r.hist.length]).toEqual([0, 0, 2]);
    expect(r.turn.error.message).toContain('not available');
  });
  test('a turn made with a login is marked, and is not sent again to another AI', async () => {
    const made = await send({}, {});
    expect(made.own).toBe(true);
    const free = await send({ reuse: true, again: 'hello' }, { sels: [{ free: true }], turns: [{ task: 'hello', files: [], own: true, t: { text: 'yes' } }] });
    expect([free.server, free.notes]).toEqual([0, [LOGIN_NO.retry]]);
    const kept = await send({ reuse: true, again: 'hello' }, { sels: [ROW], turns: [{ task: 'hello', files: [], own: true, t: { text: 'yes' } }] });
    expect([kept.asked.length, kept.server]).toEqual([1, 0]);
  });
  test('a failed message is not part of the conversation', async () => {
    const r = await send({}, { fail: 'Start it', sels: [ROW, ROW] });
    expect([r.asked[1].length, r.hist.length, r.turn.error.message]).toEqual([3, 2, 'Start it']);
  });
  test('a file is refused, not sent somewhere else', async () => {
    const r = await send({ files: [{ name: 'a.txt' }] });
    expect([r.asked.length, r.server]).toEqual([0, 0]);
    expect(r.turn.error.message).toContain('cannot read files');
    expect(r.hist.length).toBe(2);
  });
  test('the server refuses it (voice talk, summaries) instead of using the free AI', () => {
    expect(resolveModel({ ai: 'login' }).error).toBeTruthy();
  });
});

describe('voice never takes a login message to chat or to another AI', () => {
  const env = { PUBLIC_ORIGIN: 'https://chat.test', SESSION_SECRET: 's', FLEET_URL: 'https://fleet.test', FLEET_SERVICE_SECRET: 'x'.repeat(40) };
  test('voice talk refuses before it listens or writes anything down', async () => {
    let heard = 0;
    const cookie = (await makeSession(env, 'ann')).split(';')[0];
    const res = await worker.fetch(new Request('https://chat.test/api/talk', { method: 'POST', headers: { cookie, origin: 'https://chat.test', 'content-type': 'application/json' }, body: JSON.stringify({ audio: 'AAAA', type: 'audio/webm', history: [], ai: { ai: 'login' } }) }), { ...env, AI: { run: async () => { heard++; return {}; } } });
    expect([res.status, heard]).toEqual([400, 0]);
    expect((await res.json()).error).toContain('AI login');
  });
  test('read aloud, voice typing and voice talk check for a login first', async () => {
    const src = await Bun.file(new URL('../web/src/App.jsx', import.meta.url)).text();
    const at = (s) => src.slice(src.indexOf(s), src.indexOf(s) + 400);
    expect(at('const readResult = useCallback')).toContain('runner');
    expect(at('const dictate = async')).toContain('sel.runner');
    expect(src).toContain('<Oracle open={talk && !sel.runner}');
    expect(at('const toConnector = ')).toContain('sel.runner');
  });
});
