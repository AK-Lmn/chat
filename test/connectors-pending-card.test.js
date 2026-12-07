// The pending card shows the held action's arguments (behind CONNECTORS_GATEWAY): pendingOf keeps them as text without
// any key named token, secret or key, runConnector hands the pending object to the page on a 202, and the card renders
// the list as text. Every fetch is mocked; no connectors service is called.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'bun:test';
import { pendingOf } from '../src/connectors-gateway.js';
import { runConnector } from '../src/connectors.js';

const APP_SECRET = 'a'.repeat(40);
const gwOn = { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET };
const SUMMARY = 'Create Linear issue "Fix the login page" in team ENG';
const held = (args) => ({ status: 202, body: { pending: { id: 'p-1', connector: 'linear', action: 'create_issue', summary: SUMMARY, args } } });

describe('pendingOf carries the held args', () => {
  it('keeps the plain arguments the person approves', () => {
    expect(pendingOf(held({ title: 'Fix the login page', team: 'ENG' }))).toEqual({
      id: 'p-1',
      summary: SUMMARY,
      args: { title: 'Fix the login page', team: 'ENG' },
    });
  });

  it('shows the worker summary of a close, not the connector and action names', () => {
    const r = pendingOf({
      status: 202,
      body: { pending: { id: 'p-2', connector: 'linear', action: 'close_issue', summary: "Close Linear issue ENG-12 (move it to its team's Done state)", args: { key: 'ENG-12' } } },
    });
    expect(r.summary).toBe("Close Linear issue ENG-12 (move it to its team's Done state)");
  });

  it('falls back to connector and action only when the worker sends no summary', () => {
    const r = pendingOf({ status: 202, body: { pending: { id: 'p-3', connector: 'linear', action: 'close_issue', args: {} } } });
    expect(r.summary).toBe('linear close_issue');
  });

  it('clips a long worker summary to 200 characters and strips control characters', () => {
    const r = pendingOf({ status: 202, body: { pending: { id: 'p-4', connector: 'linear', action: 'create_issue', summary: `line\nbreak ${'s'.repeat(300)}`, args: {} } } });
    expect(r.summary).toHaveLength(200);
    expect(r.summary.startsWith('line break ')).toBe(true);
  });

  it('strips keys named token, secret or key, at any depth and in any letter case', () => {
    const r = pendingOf(held({ title: 'x', token: 'tok-1', Secret: 's-1', key: 'k-1', nested: { api: 1, TOKEN: 'deep' } }));
    expect(r.args).toEqual({ title: 'x', nested: '{"api":"1"}' });
    expect(JSON.stringify(r)).not.toMatch(/tok-1|s-1|k-1|deep/);
  });

  it('gives every value as text and cuts long values to 200 characters', () => {
    const r = pendingOf(held({ count: 3, done: false, body: 'b'.repeat(500), gone: null, list: [1, 2] }));
    expect(r.args.count).toBe('3');
    expect(r.args.done).toBe('false');
    expect(r.args.body).toHaveLength(200);
    expect('gone' in r.args).toBe(false);
    expect(r.args.list).toBe('{}');
  });

  it('gives an empty object when the held action has no args, and nothing when the answer is not pending', () => {
    expect(pendingOf(held(undefined)).args).toEqual({});
    expect(pendingOf({ status: 200, body: { result: {} } })).toBeNull();
  });
});

describe('a 202 from the gateway reaches the page as a pending object with args', () => {
  it('runConnector returns pending (id, summary, args) with the args minus secret-like keys', async () => {
    const seen = [];
    const fetchImpl = async (url, init) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ pending: { id: 'p-9', connector: 'linear', action: 'create_issue', summary: SUMMARY, args: { title: 'Fix login', team: 'ENG', token: 'nope' } } }), { status: 202, headers: { 'content-type': 'application/json' } });
    };
    const out = await runConnector({ id: 'linear', cmd: 'create-issue', title: 'Fix login', team: 'eng' }, { env: gwOn, login: 'ada', anon: false, fetchImpl });
    // The call, then the check that Linear is connected before a card is shown.
    expect(seen.map((x) => String(x.url).split('/api/')[1])).toEqual(['call', 'connections']);
    expect(seen[0].url).toBe('https://connectors.flisk.si/api/call');
    expect(out.ok).toBe(false);
    expect(out.text).toContain('waits for your approval');
    expect(out.pending).toEqual({ id: 'p-9', summary: SUMMARY, args: { title: 'Fix login', team: 'ENG' } });
  });

  it('a 202 without a usable id gives no pending object to the page', async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ pending: { id: '../x', connector: 'linear', action: 'create_issue', args: {} } }), { status: 202, headers: { 'content-type': 'application/json' } });
    const out = await runConnector({ id: 'linear', cmd: 'create-issue', title: 'Fix login' }, { env: gwOn, login: 'ada', anon: false, fetchImpl });
    expect(out.pending).toBeNull();
  });
});

describe('PendingCard lists the held args as text', () => {
  const src = readFileSync(new URL('../web/src/PendingCard.jsx', import.meta.url), 'utf8');

  it('renders each key and value in a dl, never as HTML', () => {
    expect(src).toContain('<dl');
    expect(src).toContain('<dt><Text>{k}</Text></dt>');
    expect(src).toContain('<Text>{shown(v)}</Text>');
    expect(src).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });

  it('shows the list only when there are args, and cuts values at 200 characters', () => {
    expect(src).toContain('args.length > 0 &&');
    expect(src).toContain('const VALUE_MAX = 200;');
  });
});
