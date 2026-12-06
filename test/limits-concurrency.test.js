import { describe, expect, test } from 'bun:test';
import { overQuota, overBurstLimit, TALK_BURST_LIMIT, limitOf } from '../src/limits.js';

function createAtomicCounter() {
  const counts = new Map();
  return {
    async increment(key) {
      await new Promise((r) => setTimeout(r, 1));
      const next = (counts.get(key) || 0) + 1;
      counts.set(key, next);
      return next;
    },
    async decrement(key) {
      const next = Math.max(0, (counts.get(key) || 0) - 1);
      counts.set(key, next);
      return next;
    },
    async get(key) {
      return counts.get(key) || 0;
    },
  };
}

describe('limits concurrency', () => {
  test('overQuota admits exactly `limit` requests when 40 arrive at once', async () => {
    const counter = createAtomicCounter();
    const limit = limitOf('chat', false);
    const results = await Promise.all(
      Array.from({ length: 40 }, () => overQuota({}, 'chat', { anon: false, id: 'concurrent-user', counter }))
    );
    expect(results.filter((r) => r === false).length).toBe(limit);
    expect(results.filter((r) => r === true).length).toBe(40 - limit);
  });

  test('overBurstLimit admits at most TALK_BURST_LIMIT in one window', async () => {
    const counter = createAtomicCounter();
    const now = 1_700_000_000_000;
    const results = await Promise.all(
      Array.from({ length: 20 }, () => overBurstLimit('burst-user', { counter, now }))
    );
    expect(results.filter((r) => r === false).length).toBe(TALK_BURST_LIMIT);
    expect(results.filter((r) => r === true).length).toBe(20 - TALK_BURST_LIMIT);
  });
});
