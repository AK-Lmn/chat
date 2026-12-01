// Linear through connectors.flisk.si (ADR 0101 step 2): with CONNECTORS_GATEWAY=1 chat calls the gateway, else the old path runs.
import { describe, expect, it } from 'bun:test';
import { runConnector } from '../src/connectors.js';

const APP_SECRET = 'a'.repeat(40);
const gwOn = { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET };
const ctxOf = (env, fetchImpl, extra = {}) => ({ env, login: 'ada', anon: false, fetchImpl, ...extra });
const reply = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Records the gateway call and answers with the given status and body.
function gateway(status, body) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init, sent: JSON.parse(init.body) });
    return reply(status, body)();
  };
  return { fetchImpl, seen };
}

describe('Linear through the connectors gateway', () => {
  it('my issues: calls list_my_issues with a fa1 app token and renders the same markdown', async () => {
    const { fetchImpl, seen } = gateway(200, { result: { untrusted: true, source: 'linear', data: { issues: [{ identifier: 'ENG-1', title: 'Fix *login*', url: 'https://linear.app/x/issue/ENG-1', priority: 'High', state: 'In Progress' }] } } });
    const r = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(gwOn, fetchImpl));
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://connectors.flisk.si/api/call');
    expect(seen[0].init.headers.authorization).toStartWith('App fa1.');
    expect(seen[0].sent).toEqual({ connector: 'linear', action: 'list_my_issues', args: {} });
    expect(r).toEqual({ ok: true, text: '**Your open Linear issues**\n\n- [ENG-1 Fix \\*login\\*](https://linear.app/x/issue/ENG-1) · In Progress · High' });
  });

  it('my issues with none open says so', async () => {
    const { fetchImpl } = gateway(200, { result: { untrusted: true, source: 'linear', data: { issues: [] } } });
    const r = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(gwOn, fetchImpl));
    expect(r.text).toBe('No open Linear issues are assigned to you.');
  });

  it('open an issue: unwraps the data, and a null answer is "no such issue"', async () => {
    const { fetchImpl, seen } = gateway(200, { result: { untrusted: true, source: 'linear', data: { identifier: 'ENG-123', title: 'T', url: 'https://linear.app/i', description: 'Steps', priority: 'No priority', state: 'Todo', assignee: null, team: 'ENG', labels: ['bug'] } } });
    const r = await runConnector({ id: 'linear', cmd: 'get-issue', key: 'ENG-123' }, ctxOf(gwOn, fetchImpl));
    expect(seen[0].sent).toEqual({ connector: 'linear', action: 'get_issue', args: { key: 'ENG-123' } });
    expect(r.text).toBe('**[ENG-123 T](https://linear.app/i)**\n\nTodo · unassigned · labels: bug\n\n> Steps');
    const none = await runConnector({ id: 'linear', cmd: 'get-issue', key: 'ENG-404' }, ctxOf(gwOn, gateway(200, { result: { untrusted: true, source: 'linear', data: null } }).fetchImpl));
    expect(none).toMatchObject({ ok: false, text: 'Linear has no issue ENG-404.' });
  });

  it('a write answers 202 pending: nothing is shown as done', async () => {
    const { fetchImpl, seen } = gateway(202, { pending: { id: 'p1', connector: 'linear', action: 'close_issue', args: { key: 'ENG-7' } } });
    const r = await runConnector({ id: 'linear', cmd: 'close-issue', key: 'ENG-7' }, ctxOf(gwOn, fetchImpl));
    expect(seen[0].sent).toEqual({ connector: 'linear', action: 'close_issue', args: { key: 'ENG-7' } });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Nothing has changed yet');
  });

  it('create passes the team key only when one was named', async () => {
    const { fetchImpl, seen } = gateway(202, { pending: { id: 'p2' } });
    await runConnector({ id: 'linear', cmd: 'create-issue', title: 'Fix login', team: 'eng' }, ctxOf(gwOn, fetchImpl));
    await runConnector({ id: 'linear', cmd: 'create-issue', title: 'Fix login' }, ctxOf(gwOn, fetchImpl));
    expect(seen[0].sent.args).toEqual({ title: 'Fix login', team: 'ENG' });
    expect(seen[1].sent.args).toEqual({ title: 'Fix login' });
  });

  it('assign sends the name as typed, and unassign sends an empty name', async () => {
    const { fetchImpl, seen } = gateway(202, { pending: { id: 'p3' } });
    await runConnector({ id: 'linear', cmd: 'assign-issue', key: 'ENG-7', to: 'me' }, ctxOf(gwOn, fetchImpl));
    await runConnector({ id: 'linear', cmd: 'assign-issue', key: 'ENG-7', to: '' }, ctxOf(gwOn, fetchImpl));
    expect(seen[0].sent.args).toEqual({ key: 'ENG-7', to: 'me' });
    expect(seen[1].sent.args).toEqual({ key: 'ENG-7', to: '' });
  });

  it('a missing connection asks the person to connect Linear', async () => {
    const r = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(gwOn, gateway(409, { error: 'not_connected' }).fetchImpl));
    expect(r).toMatchObject({ ok: false, needs: 'linear' });
    expect(r.text).toContain('not connected yet');
    const again = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(gwOn, gateway(409, { error: 'needs_reconnect' }).fetchImpl));
    expect(again).toMatchObject({ ok: false, needs: 'linear' });
    expect(again.text).toContain('connected again');
  });

  it('maps args, upstream and unreachable errors to a plain sentence', async () => {
    const bad = await runConnector({ id: 'linear', cmd: 'get-issue', key: 'ENG-1' }, ctxOf(gwOn, gateway(400, { error: 'args', message: 'key must be an issue key' }).fetchImpl));
    expect(bad).toMatchObject({ ok: false, text: 'key must be an issue key' });
    const up = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(gwOn, gateway(502, { error: 'upstream', message: 'Linear did not answer.' }).fetchImpl));
    expect(up.text).toContain('Linear could not answer just now');
    const down = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(gwOn, async () => { throw new Error('offline'); }));
    expect(down.ok).toBe(false);
  });

  it('local checks stay in chat: a bad key never reaches the gateway', async () => {
    const { fetchImpl, seen } = gateway(200, {});
    const r = await runConnector({ id: 'linear', cmd: 'get-issue', key: 'ENG; DROP' }, ctxOf(gwOn, fetchImpl));
    expect(r.ok).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it('a guest is asked to sign in and the gateway is not called', async () => {
    const { fetchImpl, seen } = gateway(200, {});
    const r = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(gwOn, fetchImpl, { anon: true, login: 'anon-1' }));
    expect(r).toMatchObject({ ok: false, needs: 'linear' });
    expect(seen).toHaveLength(0);
  });

  it('with the flag off the old path runs and the gateway is never called', async () => {
    const seen = [];
    const fetchImpl = async (url) => { seen.push(url); return new Response('{}', { status: 200 }); };
    const r = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf({}, fetchImpl));
    expect(r).toMatchObject({ ok: false, needs: 'linear' });
    expect(seen.some((u) => String(u).startsWith('https://connectors.flisk.si'))).toBe(false);
  });
});
