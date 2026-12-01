import { expect, test } from 'bun:test';
import { mergeUsage } from '../web/src/usage-merge.js';
import { usageOf } from '../src/limits.js';
import { wantsAsian } from '../src/i18n-script.js';

const full = [{ key: 'tasks', used: 3, limit: 10 }, { key: 'pictures', used: 1, limit: 6 }, { key: 'talk', used: 0, limit: 30 }];

test('a partial refresh keeps the counter the server left out and updates the others', () => {
  const first = mergeUsage(null, full);
  expect(first.map((u) => u.key).sort()).toEqual(['pictures', 'talk', 'tasks']);
  const partial = mergeUsage(first, [{ key: 'tasks', used: 4, limit: 10 }]);
  expect(partial.find((u) => u.key === 'tasks').used).toBe(4);
  expect(partial.find((u) => u.key === 'pictures')).toEqual({ key: 'pictures', used: 1, limit: 6 });
  expect(partial).toHaveLength(3);
});

test('a recovered refresh replaces the kept value, and an empty first read stays empty', () => {
  const partial = mergeUsage(mergeUsage(null, full), [{ key: 'tasks', used: 4, limit: 10 }]);
  const recovered = mergeUsage(partial, [{ key: 'pictures', used: 2, limit: 6 }]);
  expect(recovered.find((u) => u.key === 'pictures').used).toBe(2);
  expect(recovered.find((u) => u.key === 'tasks').used).toBe(4);
  expect(mergeUsage(null, [])).toEqual([]);
  expect(mergeUsage(null, undefined)).toEqual([]);
});

test('a store that cannot be read is an error, not an unused counter', async () => {
  const broken = { match: () => Promise.reject(new Error('cache down')) };
  await expect(usageOf({ LIMIT_CACHE: broken }, 'chat', { anon: true, id: 'x' })).rejects.toThrow('cache down');
  expect(await usageOf({ LIMIT_CACHE: { match: async () => null } }, 'chat', { anon: true, id: 'x' })).toEqual({ used: 0, limit: 10 });
});

test('the first language the browser lists decides, with English and Ukrainian ending the search', () => {
  expect(wantsAsian('', 'uk,ja;q=0.9,en;q=0.8')).toBe('');
  expect(wantsAsian('', 'en-US,ja;q=0.8')).toBe('');
  expect(wantsAsian('', 'ja,uk;q=0.9')).toBe('ja');
  expect(wantsAsian('', 'zh-CN,en;q=0.5')).toBe('zh');
  expect(wantsAsian('', 'hi-IN')).toBe('hi');
  expect(wantsAsian('JP', '')).toBe('ja');
});
