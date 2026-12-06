import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { overQuota, usageOf } from '../src/limits.js';
import { mergeUsage } from '../web/src/usage-merge.js';

// Production state after #871: the `limits` table was never created, so every query on it throws.
const noTable = { prepare: () => { const fail = async () => { throw new Error('no such table: limits'); }; const q = { bind: () => q, first: fail, run: fail, all: fail }; return q; } };
const memory = () => { const s = new Map(); return { match: async (u) => (s.has(u) ? new Response(s.get(u)) : undefined), put: async (u, r) => void s.set(u, await r.text()) }; };
const usage = async (env) => (await (await handle(new Request('https://chat.flisk.si/settings/data'), env)).json()).usage;

test('without the limits table, usage reads the same fallback store the gate writes', async () => {
  const env = { DB: noTable, LIMIT_CACHE: memory() };
  await overQuota(env, 'chat', { anon: true, id: 'x' });
  expect(await usageOf(env, 'chat', { anon: true, id: 'x' })).toEqual({ used: 1, limit: 10 });
});

test('without the limits table, /settings/data still returns all four rows', async () => {
  const rows = await usage({ DB: noTable, LIMIT_CACHE: memory(), SESSION_SECRET: 's' });
  expect(rows.map((r) => r.key)).toEqual(['tasks', 'computer', 'pictures', 'talk']);
  expect(rows.some((r) => r.unavailable)).toBe(false);
});

test('a counter no store can read is marked unavailable, not dropped or shown as unused', async () => {
  const broken = { match: async () => { throw new Error('cache down'); } };
  const rows = await usage({ DB: noTable, LIMIT_CACHE: broken, SESSION_SECRET: 's' });
  expect(rows.map((r) => r.key)).toEqual(['tasks', 'computer', 'pictures', 'talk']);
  expect(rows[0]).toEqual({ key: 'tasks', limit: 10, unavailable: true });
});

test('an unavailable row does not replace a number already on screen', () => {
  const first = mergeUsage(null, [{ key: 'tasks', used: 3, limit: 10 }]);
  expect(mergeUsage(first, [{ key: 'tasks', limit: 10, unavailable: true }])).toEqual(first);
  expect(mergeUsage(null, [{ key: 'tasks', limit: 10, unavailable: true }])).toHaveLength(1);
});
