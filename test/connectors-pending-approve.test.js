// The approve helper and POST /api/connectors/pending/<id>/approve: signed-in only, same-origin, flag off is 404, and the
// approval goes to connectors.flisk.si with an app token that has scope approve (ADR 0005).
import { createHmac } from 'node:crypto';
import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { approve, pendingOf } from '../src/connectors-gateway.js';
import { makeSession } from '../src/session.js';
import { approvePending } from '../web/src/connector-commands.js';

const ORIGIN = 'https://chat.test';
const APP_SECRET = 'app-secret-for-tests';
const NOW = 1_800_000_000_000;
const on = (extra = {}) => ({ PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET, CONNECTORS_ORIGIN: 'https://connectors.test', ...extra });
const off = () => ({ PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', CONNECTORS_APP_SECRET: APP_SECRET });
const recorder = (reply = { result: { ok: true } }, status = 200) => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push({ url: String(url), init }); return new Response(JSON.stringify(reply), { status, headers: { 'content-type': 'application/json' } }); };
  return { seen, fetchImpl };
};
const b64d = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const post = (e, cookie, path, { origin = ORIGIN } = {}) => handle(new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { ...(cookie ? { cookie } : {}), origin, 'cf-connecting-ip': '9.9.9.9' } }), e, { fetchImpl: recorder().fetchImpl });

test('approve POSTs /api/pending/<id>/approve with an approve-scoped app token for the same login', async () => {
  const r = recorder({ result: { done: true } });
  const out = await approve(on(), 'octocat', 'abc_DEF-123', r.fetchImpl, NOW);
  expect(out).toEqual({ status: 200, body: { result: { done: true } } });
  expect(r.seen).toHaveLength(1);
  expect(r.seen[0].url).toBe('https://connectors.test/api/pending/abc_DEF-123/approve');
  expect(r.seen[0].init.method).toBe('POST');
  const token = r.seen[0].init.headers.authorization.replace(/^App /, '');
  const [prefix, payload, sig] = token.split('.');
  expect(prefix).toBe('fa1');
  expect(sig).toBe(createHmac('sha256', APP_SECRET).update(`fa1.${payload}`).digest('base64url'));
  const claims = JSON.parse(b64d(payload));
  expect(claims).toMatchObject({ app: 'chat', login: 'octocat', scopes: ['approve'] });
});

test('approve is off without the flag, and refuses an id that is not a pending id', async () => {
  const r = recorder();
  expect(await approve(off(), 'octocat', 'abc', r.fetchImpl, NOW)).toEqual({ status: 404, body: { error: 'not found' } });
  expect(await approve(on(), 'octocat', '../x', r.fetchImpl, NOW)).toMatchObject({ status: 400 });
  expect(await approve(on(), 'octocat', '', r.fetchImpl, NOW)).toMatchObject({ status: 400 });
  expect(r.seen).toHaveLength(0);
});

test('a 410 from connectors (expired or used) passes through', async () => {
  const r = recorder({ error: 'expired_or_used' }, 410);
  expect(await approve(on(), 'octocat', 'abc', r.fetchImpl, NOW)).toEqual({ status: 410, body: { error: 'expired_or_used' } });
});

test('a connectors outage is a 502 for the page', async () => {
  const fetchImpl = async () => { throw new Error('down'); };
  expect(await approve(on(), 'octocat', 'abc', fetchImpl, NOW)).toEqual({ status: 502, body: { error: 'connectors are unavailable' } });
});

test('pendingOf turns a 202 answer into the card the page shows, and nothing else', () => {
  expect(pendingOf({ status: 202, body: { pending: { id: 'p1', connector: 'linear', action: 'close_issue', args: {} } } })).toEqual({ id: 'p1', summary: 'linear close_issue', args: {} });
  expect(pendingOf({ status: 200, body: { result: {} } })).toBeNull();
  expect(pendingOf({ status: 202, body: { pending: { id: '../bad' } } })).toBeNull();
});

test('the route is 404 with the flag off, and a signed-in visitor reaches connectors with a same-origin POST', async () => {
  const cookie = (await makeSession(on(), 'octocat')).split(';')[0];
  expect((await post(off(), cookie, '/api/connectors/pending/abc/approve')).status).toBe(404);
  expect((await post(on(), '', '/api/connectors/pending/abc/approve')).status).toBe(401);
  expect((await post(on(), cookie, '/api/connectors/pending/abc/approve', { origin: 'https://evil.test' })).status).toBe(403);
  const guest = (await makeSession(on(), 'anon-0123456789abcdef')).split(';')[0];
  expect((await post(on(), guest, '/api/connectors/pending/abc/approve')).status).toBe(403);
  const seen = recorder({ result: { ok: 1 } });
  const res = await handle(new Request(`${ORIGIN}/api/connectors/pending/abc/approve`, { method: 'POST', headers: { cookie, origin: ORIGIN } }), on(), { fetchImpl: seen.fetchImpl });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ result: { ok: 1 } });
  expect(seen.seen[0].url).toBe('https://connectors.test/api/pending/abc/approve');
});

test('the page helper approves through chat and says what happened', async () => {
  const calls = [];
  const ok = async (url, init) => { calls.push({ url, init }); return new Response('{"result":{}}', { status: 200 }); };
  expect(await approvePending('abc', ok)).toMatchObject({ ok: true });
  expect(calls[0].url).toBe('/api/connectors/pending/abc/approve');
  expect(calls[0].init.method).toBe('POST');
  const gone = async () => new Response('{"error":"expired_or_used"}', { status: 410 });
  expect(await approvePending('abc', gone)).toMatchObject({ ok: false, text: expect.stringContaining('expired') });
  const broken = async () => { throw new Error('offline'); };
  expect(await approvePending('abc', broken)).toMatchObject({ ok: false });
});
