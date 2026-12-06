import {describe, expect, test} from 'bun:test';

globalThis.requestAnimationFrame ??= () => 0;
globalThis.window ??= {};
globalThis.location ??= {origin: 'https://chat.test'};
const {createChatRunner} = await import('../web/src/App.jsx');
const {newTurn, shownText} = await import('../web/src/events.js');

const answered = (task, text) => ({task, files: [], t: {...newTurn(task), text, status: ''}});

function makeHarness({turns: initialTurns, hist: initialHist, reply = 'retried answer', status = 200}) {
  let turns = initialTurns.slice();
  let busy = false;
  const hist = {current: initialHist.slice()};
  const sent = [];
  const runner = createChatRunner({
    hist,
    memo: {current: {text: '', n: 0, busy: false}},
    ctl: {current: null},
    longCtl: {current: []},
    runSeq: {current: 0},
    chatIdRef: {current: 'c_1'},
    readerRef: {current: {stop: () => {}}},
    getState: () => ({
      busy,
      mode: 'build',
      turns,
      picked: [],
      sel: {free: true, model: 'flisk-wolf-chat'},
      startLong: () => {},
      roll: () => {},
      aiBlock: () => ({vision: false, ai: 'wolf', key: '', model: 'flisk-wolf-chat'}),
    }),
    setTurns: (fn) => { turns = typeof fn === 'function' ? fn(turns) : fn; },
    setChatId: () => {},
    setLimit: () => {},
    setBusy: (v) => { busy = v; },
    setPanel: () => {},
    setNavOpen: () => {},
    setNotice: () => {},
    setChats: () => {},
    loadChats: () => [],
    saveChats: () => {},
    vaultReady: Promise.resolve(),
    markEngaged: () => true,
    podOk: () => false,
    getPod: () => Promise.resolve(false),
    runInBrowser: async () => ({status: 200}),
    runTask: async (payload, onEv) => {
      sent.push(payload);
      if (status === 200) onEv({type: 'delta', text: reply});
      return {status, body: {}};
    },
  });
  return {runner, hist, sent, get turns() { return turns; }};
}

const twoTurns = () => ({
  turns: [answered('What is 2+2?', '4'), answered('What is the capital of France?', 'Paris')],
  hist: [
    {role: 'user', content: 'What is 2+2?'},
    {role: 'assistant', content: '4'},
    {role: 'user', content: 'What is the capital of France?'},
    {role: 'assistant', content: 'Paris'},
  ],
});

describe('Try again / Send again on a turn (#845)', () => {
  test('retrying an older turn updates that turn only and leaves the newest answer in place', async () => {
    const h = makeHarness({...twoTurns(), reply: 'Four'});
    const newest = h.turns[1];

    await h.runner.run('What is 2+2?', {reuse: true, at: 0});

    expect(h.sent.map((p) => p.task)).toEqual(['What is 2+2?']);
    expect(h.turns).toHaveLength(2);
    expect(h.turns[0].task).toBe('What is 2+2?');
    expect(shownText(h.turns[0].t)).toBe('Four');
    expect(h.turns[1]).toBe(newest);
  });

  test('retrying an older turn adds no stale task to the history the next message sends', async () => {
    const start = twoTurns();
    const h = makeHarness({...start, reply: 'Four'});

    await h.runner.run('What is 2+2?', {reuse: true, at: 0});

    expect(h.hist.current).toEqual(start.hist);
  });

  test('a failed sign-in on an older turn does not remove the newest turn', async () => {
    const h = makeHarness({...twoTurns(), status: 401});
    const newest = h.turns[1];

    await h.runner.run('What is 2+2?', {reuse: true, at: 0});

    expect(h.turns).toContain(newest);
  });

  test('retrying the newest turn still replaces it in place, as before', async () => {
    const h = makeHarness({...twoTurns(), reply: 'Paris, again'});
    const older = h.turns[0];

    await h.runner.run('What is the capital of France?', {reuse: true, at: 1});

    expect(h.turns).toHaveLength(2);
    expect(h.turns[0]).toBe(older);
    expect(shownText(h.turns[1].t)).toBe('Paris, again');
    expect(h.hist.current.filter((m) => m.content === 'What is the capital of France?')).toHaveLength(1);
  });
});
