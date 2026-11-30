import { describe, expect, test } from 'bun:test';
import { cacheSeconds, cacheTopic, searchWeb } from '../src/search.js';

const internet = () => async (url) => {
  const u = new URL(url);
  if (u.host === 'hn.algolia.com') return Response.json({ hits: [{ title: 'Bun 1.3 released', url: 'https://bun.sh/blog/bun-v1.3', points: 900, num_comments: 300, objectID: '1' }] });
  if (u.host === 'api.github.com' && u.pathname.endsWith('/releases/latest')) return Response.json({ name: 'Bun v1.3.2', tag_name: 'bun-v1.3.2', html_url: 'https://github.com/oven-sh/bun/releases/tag/bun-v1.3.2', published_at: '2026-11-10T10:00:00Z', body: 'Faster installs.' });
  if (u.host === 'api.github.com') return Response.json({ items: [{ full_name: 'oven-sh/bun', html_url: 'https://github.com/oven-sh/bun', description: 'Bun runtime', stargazers_count: 80000 }] });
  if (u.host === 'en.wikipedia.org' && u.pathname.startsWith('/api/rest_v1/page/summary/')) return Response.json({ extract: 'Bun is a JavaScript runtime.' });
  if (u.host === 'en.wikipedia.org') return Response.json({ query: { search: [{ title: 'Bun (software)', snippet: 'Bun is a JavaScript runtime' }] } });
  return new Response('blocked', { status: 202 });
};
const memoryCache = () => {
  const m = new Map();
  return { m, match: async (req) => (m.has(req.url) ? new Response(m.get(req.url)) : undefined), put: async (req, res) => { m.set(req.url, await res.text()); } };
};

describe('search cache key, lifetime and log', () => {
  test('the same words in the same order hit the same cache entry', async () => {
    const cache = memoryCache();
    let calls = 0;
    const fetch = async (u, i) => { calls++; return internet()(u, i); };
    const first = await searchWeb('latest bun release', { fetch, cache, log: () => {} });
    expect(first.cached).toBeUndefined();
    expect(first.results.length).toBeGreaterThan(0);
    const before = calls;
    const second = await searchWeb('latest bun release', { fetch, cache, log: () => {} });
    expect(second.cached).toBe(true);
    expect(calls).toBe(before);
    expect(cache.m.size).toBe(1);
  });

  test('the same words in another order are a different question', () => {
    expect(cacheTopic('convert python to javascript')).not.toBe(cacheTopic('convert javascript to python'));
  });

  test('a rate-limited source keeps the reduced answer out of the cache', async () => {
    const cache = memoryCache();
    const fetch = async (u, i) => (new URL(u).host === 'hn.algolia.com' ? new Response('slow down', { status: 429 }) : internet()(u, i));
    const r = await searchWeb('latest bun release', { fetch, cache, log: () => {} });
    expect(r.results.length).toBeGreaterThan(0);
    expect(cache.m.size).toBe(0);
  });

  test('the log never carries the search text', async () => {
    const events = [];
    await searchWeb('my private question', { fetch: internet(), cache: memoryCache(), log: (e) => events.push(e) });
    expect(JSON.stringify(events)).not.toContain('private');
  });

  test('cacheSeconds: ten minutes for latest/release questions, a day for plain facts', () => {
    expect(cacheSeconds('latest bun release')).toBe(600);
    expect(cacheSeconds('capital of france')).toBe(86400);
  });

  test('log gets cached:false then cached:true, with a perSource object', async () => {
    const cache = memoryCache();
    const events = [];
    const log = (e) => events.push(e);
    await searchWeb('latest bun release', { fetch: internet(), cache, log });
    await searchWeb('latest bun release', { fetch: internet(), cache, log });
    expect(events.map((e) => e.cached)).toEqual([false, true]);
    expect(typeof events[0].perSource).toBe('object');
    expect(events[0].perSource).not.toBeNull();
    expect(events[0].results).toBeGreaterThan(0);
  });
});
