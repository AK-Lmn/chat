// Typed text is never thrown away: Enter while a task runs (#650), and a message refused at the free limit (#689).
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { holdEnter } from '../web/src/events.js';

globalThis.requestAnimationFrame ??= () => 0;
const { createChatRunner } = await import('../web/src/App.jsx');

test('Enter is held while a task runs, so the composer does not empty itself', () => {
  const busy = { busy: true, value: 'second message' };
  expect(holdEnter({ key: 'Enter' }, busy)).toBe(true);
  expect(holdEnter({ key: 'Enter' }, { ...busy, busy: false })).toBe(false);
  expect(holdEnter({ key: 'Enter', shiftKey: true }, busy)).toBe(false);
  expect(holdEnter({ key: 'Enter', nativeEvent: { isComposing: true } }, busy)).toBe(false);
  expect(holdEnter({ key: 'a' }, busy)).toBe(false);
  expect(holdEnter({ key: 'Enter' }, { ...busy, value: '  ' })).toBe(false);
  expect(readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8')).toContain('holdEnter(e, {busy, value})) { e.preventDefault();');
});

async function refusedSend(opts, typed = '', attached = []) {
  globalThis.window ??= {}; globalThis.location ??= { origin: 'https://chat.test' };
  let turns = [], value = typed, files = attached, limit = null;
  const no = () => {};
  const apply = (v, cur) => (typeof v === 'function' ? v(cur) : v);
  const { run } = createChatRunner({
    hist: { current: [] }, memo: { current: { text: '', n: 0 } }, ctl: { current: null }, longCtl: { current: [] }, runSeq: { current: 0 }, chatIdRef: { current: 'c1' }, readerRef: { current: null },
    getState: () => ({ busy: false, mode: 'auto', turns, value, files, picked: [], sel: { id: 'free' }, startLong: no, roll: no, aiBlock: () => ({}) }),
    setTurns: (v) => { turns = apply(v, turns); }, setValue: (v) => { value = apply(v, value); }, setFiles: (v) => { files = apply(v, files); }, setLimit: (v) => { limit = v; },
    setChatId: no, setBusy: no, setPanel: no, setNavOpen: no, setNotice: no, setChats: no,
    loadChats: () => [], saveChats: no, vaultReady: null, markEngaged: no,
    runTask: async () => ({ status: 429, body: { limit: 10 } }),
  });
  await run('What is 3+3?', opts);
  return { turns, value, files, limit };
}

test('a message refused at the free limit goes back in the box with its files', async () => {
  const file = { name: 'a.txt' };
  const r = await refusedSend({ files: [file] });
  expect([r.value, r.files, r.limit.task, r.turns]).toEqual(['What is 3+3?', [file], 'What is 3+3?', []]);
});

test('a newer draft or a newly attached file is never mixed with the refused message', async () => {
  const old = { name: 'a.txt' }, added = { name: 'b.txt' };
  const draft = await refusedSend({ files: [old] }, 'newer draft');
  expect([draft.value, draft.files]).toEqual(['newer draft', []]);
  const attached = await refusedSend({ files: [old] }, '', [added]);
  expect([attached.value, attached.files]).toEqual(['', [added]]);
});

test('it never replaces a newer draft, and a button press puts nothing in the box', async () => {
  expect((await refusedSend({}, 'newer draft')).value).toBe('newer draft');
  expect((await refusedSend({ fromUi: true })).value).toBe('');
});
