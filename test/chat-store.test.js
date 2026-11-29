import {test, expect} from 'bun:test';
import {chatLabel, sortChats, withSaved, renameChat, togglePin, duplicateChat, removeChat, restoreChat, quoteText, groupChats, MAX_CHATS} from '../web/src/chat-store.js';

const mk = (id, extra = {}) => ({id, at: 1, title: 'T' + id, msgs: [{role: 'user', content: 'hi ' + id}], ...extra});

test('label prefers the typed name, then the title, then Untitled', () => {
  expect(chatLabel(mk('a', {name: 'Mine'}))).toBe('Mine');
  expect(chatLabel(mk('a'))).toBe('Ta');
  expect(chatLabel({id: 'x', title: '  '})).toBe('Untitled');
});

test('rename keeps the chat, blank goes back to the automatic title, long names are cut', () => {
  const l = [mk('a'), mk('b')];
  expect(renameChat(l, 'a', '  Plan  ')[0].name).toBe('Plan');
  expect('name' in renameChat(renameChat(l, 'a', 'Plan'), 'a', '   ')[0]).toBe(false);
  expect(renameChat(l, 'a', 'x'.repeat(200))[0].name.length).toBe(80);
  expect(renameChat(l, 'zz', 'n')).toEqual(l);
});

test('pin moves a chat to the top and unpin leaves it in place', () => {
  const l = togglePin([mk('a'), mk('b'), mk('c')], 'c');
  expect(l.map((c) => c.id)).toEqual(['c', 'a', 'b']);
  expect(togglePin(l, 'c').find((c) => c.id === 'c').pinned).toBeUndefined();
});

test('saving the open chat keeps its name and pin and puts it first inside its group', () => {
  const l = [mk('a', {pinned: true, name: 'Keep'}), mk('b'), mk('c')];
  const out = withSaved(l, mk('c', {title: 'new title'}));
  expect(out.map((c) => c.id)).toEqual(['a', 'c', 'b']);
  const a = withSaved(l, mk('a', {title: 'later'}))[0];
  expect(a.name).toBe('Keep');
  expect(a.pinned).toBe(true);
  expect(a.title).toBe('later');
});

test('saving never keeps more than MAX_CHATS', () => {
  const l = Array.from({length: MAX_CHATS}, (_, i) => mk('o' + i));
  expect(withSaved(l, mk('new')).length).toBe(MAX_CHATS);
});

test('duplicate sits after the original, is not pinned and does not share the messages array', () => {
  const l = [mk('a', {pinned: true}), mk('b')];
  const out = duplicateChat(l, 'a', 99);
  expect(out.map((c) => c.id)).toEqual(['a', 'c99', 'b']);
  expect(out[1].pinned).toBeUndefined();
  expect(out[1].name).toBe('Ta (copy)');
  expect(out[1].msgs).not.toBe(l[0].msgs);
  expect(duplicateChat(l, 'nope')).toBe(l);
});

test('delete then restore puts the chat back at its place, once', () => {
  const l = [mk('a'), mk('b'), mk('c')];
  const gone = removeChat(l, 'b');
  expect(gone.map((c) => c.id)).toEqual(['a', 'c']);
  const back = restoreChat(gone, l[1], 1);
  expect(back.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  expect(restoreChat(back, l[1], 1)).toBe(back);
  expect(restoreChat(gone, l[1], 99).map((c) => c.id)).toEqual(['a', 'c', 'b']);
});

test('sortChats is stable', () => {
  expect(sortChats([mk('a'), mk('b', {pinned: true}), mk('c', {pinned: true}), mk('d')]).map((c) => c.id)).toEqual(['b', 'c', 'a', 'd']);
});

test('quoteText gives one plain quoted line, cut at a word, without Markdown marks', () => {
  expect(quoteText('**say**: Got it!\n\n1. A [chart](http://x) now')).toBe('> say: Got it! 1. A chart now\n\n');
  expect(quoteText('word '.repeat(100), 20)).toBe('> word word word word…\n\n');
  expect(quoteText('```js\ncode\n```')).toBe('');
  expect(quoteText('')).toBe('');
});

test('groupChats splits into Pinned, Today, Yesterday and Earlier and drops empty groups', () => {
  const now = new Date(2026, 10, 26, 15, 0).getTime();
  const at = (d, h = 9) => new Date(2026, 10, d, h, 0).getTime();
  const g = groupChats([mk('p', {pinned: true, at: at(1)}), mk('a', {at: at(26)}), mk('b', {at: at(25, 23)}), mk('c', {at: at(20)}), mk('d', {at: 0})], now);
  expect(g.map((x) => x.title)).toEqual(['Pinned', 'Today', 'Yesterday', 'Earlier']);
  expect(g[3].chats.map((c) => c.id)).toEqual(['c', 'd']);
  expect(groupChats([mk('a', {at: at(26)})], now).map((x) => x.id)).toEqual(['today']);
  expect(groupChats([], now)).toEqual([]);
});
