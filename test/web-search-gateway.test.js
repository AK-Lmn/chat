// Web search through connectors.flisk.si (ADR 0108): the gateway path for a signed-in visitor, the in-chat path otherwise.
import { expect, test } from 'bun:test';
import { runConnector } from '../src/connectors.js';
import { viaGateway, gatewayLookup, gatewayRead, gatewaySearch, gatewaySearchChat } from '../src/web-search-gateway.js';

const APP_SECRET = 'app-secret-for-tests';
const on = { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET, CONNECTORS_ORIGIN: 'https://connectors.test' };
// A gateway that answers 200 with a wrapped result, and records each call.
const gateway = (data, status = 200) => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url: String(url), body: JSON.parse(init.body), auth: init.headers.authorization });
    return new Response(JSON.stringify(status === 200 ? { result: { untrusted: true, source: 'web-search', data } } : data), { status, headers: { 'content-type': 'application/json' } });
  };
  return { seen, fetchImpl };
};

test('viaGateway is on only for a signed-in login with the gateway on', () => {
  expect(viaGateway(on, 'ann')).toBe(true);
  expect(viaGateway(on, 'anon-0123abcd')).toBe(false);
  expect(viaGateway({}, 'ann')).toBe(false);
  expect(viaGateway(on, '')).toBe(false);
});

test('gatewaySearch sends the search action and unwraps the results', async () => {
  const g = gateway({ results: [{ title: 'Bun', url: 'https://bun.sh', snippet: 'runtime', source: 'wikipedia' }] });
  const r = await gatewaySearch(on, 'ann', 'bun', g.fetchImpl);
  expect(r.results[0].url).toBe('https://bun.sh');
  expect(g.seen[0].url).toBe('https://connectors.test/api/call');
  expect(g.seen[0].body).toEqual({ connector: 'web-search', action: 'search', args: { query: 'bun' } });
  expect(g.seen[0].auth.startsWith('App fa1.')).toBe(true);
});

test('gatewaySearchChat answers an error when there are no results, like searchWeb', async () => {
  const r = await gatewaySearchChat(on, 'ann', 'zzzz', gateway({ results: [] }).fetchImpl);
  expect(r.error).toContain('no web results');
});

test('a gateway failure is an error, not a crash', async () => {
  const r = await gatewaySearch(on, 'ann', 'bun', gateway({ error: 'upstream' }, 502).fetchImpl);
  expect(r.error).toBe('upstream');
});

test('gatewayLookup uses mentions for a who-cited question and lookup otherwise', async () => {
  const m = gateway([{ title: 'HN: x', url: 'https://news.ycombinator.com/item?id=1', text: 'hi' }]);
  expect((await gatewayLookup(on, 'ann', 'who cited flisk.sh', m.fetchImpl))[0].title).toBe('HN: x');
  expect(m.seen[0].body.action).toBe('mentions');
  const l = gateway([{ title: 'Inception', url: 'https://en.wikipedia.org/wiki/Inception', text: 'a film' }]);
  expect((await gatewayLookup(on, 'ann', 'is Inception a good movie', l.fetchImpl))[0].title).toBe('Inception');
  expect(l.seen[0].body.action).toBe('lookup');
});

test('gatewayLookup returns the bare list the connector sends, for both mentions and lookup (regression: was always [])', async () => {
  const list = [{ title: 'Ada Lovelace', url: 'https://en.wikipedia.org/wiki/Ada_Lovelace', text: 'mathematician' }];
  const l = gateway(list);
  const pages = await gatewayLookup(on, 'ann', 'Who was Ada Lovelace?', l.fetchImpl);
  expect(pages).toEqual(list);
  const m = gateway(list);
  const sources = await gatewayLookup(on, 'ann', 'who cited flisk.sh', m.fetchImpl);
  expect(sources).toEqual(list);
  expect(await gatewayLookup(on, 'ann', 'Who was Ada Lovelace?', gateway({ unexpected: true }).fetchImpl)).toEqual([]);
});

test('gatewayRead gives the widget its summary from feed items', async () => {
  const g = gateway({ items: [{ title: 'News', link: 'https://example.com/a' }] });
  const r = await gatewayRead(on, 'ann', 'https://example.com/feed', g.fetchImpl);
  expect(r.summary).toContain('- News (https://example.com/a)');
  expect(g.seen[0].body).toEqual({ connector: 'web-search', action: 'read', args: { url: 'https://example.com/feed' } });
});

test('the search command goes through the gateway for a signed-in visitor', async () => {
  const g = gateway({ results: [{ title: 'Bled', url: 'https://example.com/bled', snippet: 'lake', source: 'duckduckgo' }] });
  const r = await runConnector({ id: 'search', cmd: 'web-search', query: 'Bled' }, { env: on, login: 'ann', fetchImpl: g.fetchImpl });
  expect(g.seen[0].url).toBe('https://connectors.test/api/call');
  expect(r.text).toContain('Bled');
});

test('the search command stays on the old path when the gateway is off', async () => {
  const seen = [];
  const fetchImpl = async (url) => { seen.push(String(url)); return new Response(JSON.stringify({ result: { content: [] } }), { headers: { 'content-type': 'application/json' } }); };
  await runConnector({ id: 'search', cmd: 'web-search', query: 'Bled' }, { env: {}, login: 'ann', fetchImpl });
  expect(seen[0]).toBe('https://search.flisk.si/mcp');
});
