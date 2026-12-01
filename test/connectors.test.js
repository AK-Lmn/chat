import { describe, expect, it } from 'bun:test';
import { runConnector, saveLinearKey } from '../src/connectors.js';
import { seal } from '../src/keys.js';

const SECRET = 'test-secret-test-secret-test-secret';
const GH_TOKEN = 'ghp_supersecrettoken';
const LIN_KEY = 'lin_api_supersecretkey12345';

// A tiny D1: github_tokens and linear_tokens only.
async function envWith({ github = false, linear = false } = {}) {
  const rows = { gh: {}, lin: {} };
  if (github) rows.gh.ada = { token_enc: await seal(SECRET, GH_TOKEN), scope: 'public_repo' };
  if (linear) rows.lin.ada = { token_enc: await seal(SECRET, LIN_KEY) };
  const DB = {
    prepare: (sql) => ({
      run: async () => ({}),
      bind: (...a) => ({
        first: async () => (/FROM github_tokens/.test(sql) ? rows.gh[a[0]] : /FROM linear_tokens/.test(sql) ? rows.lin[a[0]] : null) || null,
        run: async () => { if (/INSERT INTO linear_tokens/.test(sql)) rows.lin[a[0]] = { token_enc: a[1] }; if (/DELETE FROM linear_tokens/.test(sql)) delete rows.lin[a[0]]; },
      }),
    }),
  };
  return { env: { KEY_SECRET: SECRET, DB }, rows };
}

const mcpReply = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
const jsonReply = (data, status = 200) => new Response(JSON.stringify(data), { status });
const ctxOf = (env, fetchImpl, extra = {}) => ({ env, login: 'ada', anon: false, origin: 'https://chat.test', fetchImpl, ...extra });

describe('web search and maps (MCP over HTTP)', () => {
  it('formats results as links and escapes what other people wrote', async () => {
    let sent;
    const fetchImpl = async (url, init) => {
      sent = { url, body: JSON.parse(init.body) };
      return mcpReply({ content: [], structuredContent: { results: [
        { title: 'A *bold* [title]', url: 'https://example.com/a(b)', snippet: '<script>x</script>', source: 'wikipedia' },
        { title: 'Bad', url: 'javascript:alert(1)', snippet: 's' },
      ] } });
    };
    const r = await runConnector({ id: 'search', cmd: 'web-search', query: 'Ljubljana' }, ctxOf({}, fetchImpl));
    expect(sent.url).toBe('https://search.flisk.si/mcp');
    expect(sent.body.params).toEqual({ name: 'search_web', arguments: { q: 'Ljubljana' } });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('[A \\*bold\\* \\[title\\]](https://example.com/a%28b%29)');
    expect(r.text).toContain('\\<script\\>');
    expect(r.text).not.toContain('javascript:');
  });

  // The 2026-12-01 reply of https://search.flisk.si/api/search?q=cheap+flights, verbatim: the same `msockid` on 5 of
  // 8 results. A click on any of them handed that one id, which is not the visitor's, to the site.
  it('drops the search engine click id and marketing parameters from result links', async () => {
    const id = '15f1ea178d4a68562c5df2358c9a69db';
    const results = [
      { title: 'Flights: Find Cheap Flights | Priceline', url: `https://www.priceline.com/flights?msockid=${id}`, snippet: 'cheap flights', source: 'searxng' },
      { title: 'Cheap flights - Expedia', url: `https://www.expedia.com/cheap-flights?msockid=${id}&utm_source=bing&utm_medium=cpc`, snippet: 'deals', source: 'searxng' },
      { title: 'Booking.com', url: 'https://www.booking.com/index.html?aid=304142&gclid=abc123&fbclid=def456&mc_cid=1&mc_eid=2', snippet: 'hotels', source: 'searxng' },
    ];
    const fetchImpl = async () => mcpReply({ content: [], structuredContent: { results } });
    const r = await runConnector({ id: 'search', cmd: 'web-search', query: 'cheap flights' }, ctxOf({}, fetchImpl));
    expect(r.ok).toBe(true);
    expect(r.text).not.toContain('msockid');
    expect(r.text).not.toContain(id);
    expect(r.text).not.toContain('utm_source');
    expect(r.text).not.toContain('utm_medium');
    expect(r.text).not.toContain('gclid');
    expect(r.text).not.toContain('fbclid');
    expect(r.text).not.toContain('mc_cid');
    expect(r.text).toContain('(https://www.priceline.com/flights)');
    expect(r.text).toContain('(https://www.expedia.com/cheap-flights)');
    // A parameter that names the page stays: only tracking is removed.
    expect(r.text).toContain('(https://www.booking.com/index.html?aid=304142)');
  });

  it('counts two results that differ only by a tracking id as the same page', async () => {
    const fetchImpl = async () => mcpReply({ content: [], structuredContent: { results: [
      { title: 'Expedia one', url: 'https://www.expedia.com/cheap-flights?msockid=aaaa', snippet: 'a' },
      { title: 'Expedia two', url: 'https://www.expedia.com/cheap-flights?msockid=bbbb', snippet: 'b' },
    ] } });
    const r = await runConnector({ id: 'search', cmd: 'web-search', query: 'cheap flights' }, ctxOf({}, fetchImpl));
    expect(r.text).toContain('1. [Expedia one]');
    expect(r.text).not.toContain('2. ');
  });

  it('shows the site, drops the date and Read more from snippets, and skips the same link twice', async () => {
    const r = await runConnector({ id: 'search', cmd: 'web-search', query: 'bled' }, ctxOf({}, async () => mcpReply({ content: [], structuredContent: { results: [
      { title: 'Bled Castle', url: 'https://www.example.com/castle', snippet: 'Jun 20, 2026 · The oldest castle in Slovenia …Read more' },
      { title: 'Bled Castle again', url: 'https://www.example.com/castle', snippet: 'dup' },
    ] } })));
    expect(r.text).toContain('1. [Bled Castle](https://www.example.com/castle) · example.com\n\n   The oldest castle in Slovenia');
    expect(r.text).not.toContain('Read more');
    expect(r.text).not.toContain('Jun 20');
    expect(r.text).not.toContain('again');
  });

  it('says so when there are no results, and when the service is down', async () => {
    const none = await runConnector({ id: 'search', cmd: 'web-search', query: 'zzz' }, ctxOf({}, async () => mcpReply({ content: [], structuredContent: { results: [] } })));
    expect(none.text).toContain('No web results');
    const down = await runConnector({ id: 'search', cmd: 'web-search', query: 'zzz' }, ctxOf({}, async () => new Response('x', { status: 502 })));
    expect(down).toMatchObject({ ok: false });
    expect(down.text).toContain('HTTP 502');
  });

  it('condenses long directions and links the map', async () => {
    const steps = Array.from({ length: 29 }, (_, i) => `${i + 1}. Continue onto Road ${i + 1} (100 m)`);
    const text = ['Ljubljana Castle to Bled by car: 56.8 km, about 46 min.', ...steps, 'Open on the map: https://maps.flisk.si/?place=1,2&name=Bled'].join('\n');
    let sent;
    const r = await runConnector({ id: 'maps', cmd: 'directions', from: 'Ljubljana castle', to: 'Bled', profile: 'bike' }, ctxOf({}, async (_u, init) => { sent = JSON.parse(init.body); return mcpReply({ content: [{ type: 'text', text }] }); }));
    expect(sent.params.arguments).toEqual({ from: 'Ljubljana castle', to: 'Bled', profile: 'bike' });
    expect(r.text).toContain('**Ljubljana Castle to Bled by car: 56\\.8 km'.replace('\\.', '.'));
    expect(r.text).toContain('- Continue onto Road 1 (100 m)');
    expect(r.text).toContain('- Continue onto Road 29 (100 m)');
    expect(r.text).not.toContain('Road 15 ');
    expect(r.text).toContain('\n\n_29 steps in all');
    expect(r.text).toContain('[Open on the map](https://maps.flisk.si/?place=1,2&name=Bled)');
  });

  it('leaves out the roundabout exit lines of a route', async () => {
    const text = ['A to B by car: 5 km, about 6 min.', '1. Head north (10 m)', '2. At the roundabout, take exit 1 onto X (5 m)', '3. Leave the roundabout onto X (50 m)', '4. Arrive at your destination'].join('\n');
    const r = await runConnector({ id: 'maps', cmd: 'directions', from: 'A', to: 'B' }, ctxOf({}, async () => mcpReply({ content: [{ type: 'text', text }] })));
    expect(r.text).toContain('- At the roundabout');
    expect(r.text).not.toContain('Leave the roundabout');
  });

  it('keeps the long legs of a route, so the motorway stays in', async () => {
    const steps = ['Head north (10 m)', ...Array.from({ length: 20 }, (_, i) => `Turn onto Street ${i} (50 m)`), 'Merge onto A2 (43229 m)', 'Arrive at your destination'].map((t, i) => `${i + 1}. ${t}`);
    const r = await runConnector({ id: 'maps', cmd: 'directions', from: 'A', to: 'B' }, ctxOf({}, async () => mcpReply({ content: [{ type: 'text', text: ['A to B by car: 50 km, about 40 min.', ...steps].join('\n') }] })));
    expect(r.text).toContain('- Merge onto A2 (43229 m)');
    expect(r.text).toContain('- Arrive at your destination');
    expect(r.text).not.toContain('Street 9 ');
  });

  it('lists places and passes the service message through when nothing is found', async () => {
    const places = await runConnector({ id: 'maps', cmd: 'find-place', query: 'pharmacy' }, ctxOf({}, async () => mcpReply({ content: [], structuredContent: { places: [{ name: 'Lekarna', address: 'Cesta 1', kind: 'pharmacy', map_url: 'https://maps.flisk.si/?place=1,2' }] } })));
    expect(places.text).toBe('1. **Lekarna** — Cesta 1 (pharmacy) · [map](https://maps.flisk.si/?place=1,2)');
    const nope = await runConnector({ id: 'maps', cmd: 'directions', from: 'zzz', to: 'Bled' }, ctxOf({}, async () => mcpReply({ isError: true, content: [{ type: 'text', text: 'No place found for "zzz".' }] })));
    expect(nope.text).toContain('No place found');
  });

  it('rejects an unknown command and unknown connector', async () => {
    expect((await runConnector({ id: 'maps', cmd: 'x' }, ctxOf({}, fetch))).ok).toBe(false);
    expect((await runConnector({ id: 'nope' }, ctxOf({}, fetch))).text).toContain('not available');
    expect((await runConnector(null, ctxOf({}, fetch))).ok).toBe(false);
  });
});

describe('GitHub connector', () => {
  const pr = { title: 'Fix <b>it</b>', html_url: 'https://github.com/flisk-sh/chat/pull/565', state: 'closed', merged: true, user: { login: 'AK-Lmn' }, base: { ref: 'main' }, head: { ref: 'feat/x', sha: 'abc' }, additions: 10, deletions: 2, changed_files: 3, comments: 1, review_comments: 0, body: 'Part of #498', updated_at: '2026-11-29T10:00:00Z' };

  it('lists my open pull requests with the saved token, and never prints it', async () => {
    const { env } = await envWith({ github: true });
    const seen = [];
    const fetchImpl = async (url, init) => {
      seen.push({ url: decodeURIComponent(url), auth: init.headers.authorization });
      return jsonReply({ items: [{ number: 12, title: 'Add thing', html_url: 'https://github.com/a/b/pull/12', repository_url: 'https://api.github.com/repos/a/b', updated_at: '2026-11-28T00:00:00Z', draft: true }] });
    };
    const r = await runConnector({ id: 'github', cmd: 'my-prs' }, ctxOf(env, fetchImpl));
    expect(seen.map((s) => s.url).join('\n')).toContain('is:pr is:open author:ada');
    expect(seen.map((s) => s.url).join('\n')).toContain('review-requested:ada');
    expect(seen.every((s) => s.auth === `Bearer ${GH_TOKEN}`)).toBe(true);
    expect(r.text).toContain('- [a/b#12 Add thing](https://github.com/a/b/pull/12) (draft) · 2026-11-28');
    expect(JSON.stringify(r)).not.toContain(GH_TOKEN);
  });

  it('asks a guest, or a login with no token, to sign in', async () => {
    const guest = await runConnector({ id: 'github', cmd: 'my-prs' }, ctxOf({}, fetch, { anon: true, login: 'anon-1' }));
    expect(guest.ok).toBe(false);
    expect(guest.text).toContain('Sign in with GitHub');
    const { env } = await envWith();
    const noTok = await runConnector({ id: 'github', cmd: 'my-prs' }, ctxOf(env, fetch));
    expect(noTok.text).toContain('(/auth/start?again=1)');
  });

  it('shows a pull request with its checks, for a repo given in the request, even without a token', async () => {
    const { env } = await envWith();
    const seen = [];
    const fetchImpl = async (url, init) => {
      seen.push({ path: new URL(url).pathname, auth: init.headers.authorization });
      return new URL(url).pathname.endsWith('/check-runs') ? jsonReply({ check_runs: [{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'failure' }, { status: 'in_progress' }] }) : jsonReply(pr);
    };
    const r = await runConnector({ id: 'github', cmd: 'get-pr', number: 565, repo: 'flisk-sh/chat' }, ctxOf(env, fetchImpl));
    expect(seen[0].path).toBe('/repos/flisk-sh/chat/pulls/565');
    expect(seen[0].auth).toBeUndefined();
    expect(r.text).toContain('**[flisk-sh/chat#565 Fix \\<b\\>it\\</b\\>](https://github.com/flisk-sh/chat/pull/565)**');
    expect(r.text).toContain('merged · by @AK-Lmn · main ← feat/x');
    expect(r.text).toContain('+10 −2 in 3 files');
    expect(r.text).toContain('Checks: 1 passing, 1 failing, 1 running');
  });

  it('finds the repo of a bare number among my own pull requests', async () => {
    const { env } = await envWith({ github: true });
    const item = (repo) => ({ number: 565, repository_url: `https://api.github.com/repos/${repo}` });
    const one = async (url) => (new URL(url).pathname === '/search/issues' ? jsonReply({ items: [item('flisk-sh/chat'), { number: 7, repository_url: 'https://api.github.com/repos/x/y' }] }) : jsonReply(pr));
    expect((await runConnector({ id: 'github', cmd: 'get-pr', number: 565 }, ctxOf(env, one))).text).toContain('flisk-sh/chat#565');
    const two = async () => jsonReply({ items: [item('a/b'), item('c/d')] });
    expect((await runConnector({ id: 'github', cmd: 'get-pr', number: 565 }, ctxOf(env, two))).text).toContain('more than one');
    const zero = async () => jsonReply({ items: [] });
    expect((await runConnector({ id: 'github', cmd: 'get-pr', number: 565 }, ctxOf(env, zero))).text).toContain('owner/repo#565');
  });

  it('refuses bad input before calling GitHub, and says a private or missing repo was not found', async () => {
    let calls = 0;
    const count = async () => { calls++; return jsonReply({}, 404); };
    expect((await runConnector({ id: 'github', cmd: 'get-pr', number: 5, repo: '../../user' }, ctxOf({}, count))).ok).toBe(false);
    expect((await runConnector({ id: 'github', cmd: 'get-pr', number: -1, repo: 'a/b' }, ctxOf({}, count))).ok).toBe(false);
    for (const repo of ['../..', './.', '../x', 'a/..']) expect((await runConnector({ id: 'github', cmd: 'get-pr', number: 5, repo }, ctxOf({}, count))).ok).toBe(false);
    expect(calls).toBe(0);
    const nf = await runConnector({ id: 'github', cmd: 'get-item', number: 5, repo: 'a/b' }, ctxOf({}, count));
    expect(nf.text).toContain('public repositories');
  });

  it('shows an issue that is really a pull request as a pull request', async () => {
    const fetchImpl = async (url) => (new URL(url).pathname.includes('/issues/') ? jsonReply({ title: 't', html_url: 'https://github.com/a/b/pull/9', state: 'open', pull_request: {}, user: { login: 'u' }, labels: [] }) : new URL(url).pathname.endsWith('/check-runs') ? jsonReply({ check_runs: [] }) : jsonReply({ ...pr, merged: false, state: 'open' }));
    const r = await runConnector({ id: 'github', cmd: 'get-issue', number: 9, repo: 'a/b' }, ctxOf({}, fetchImpl));
    expect(r.text).toContain('+10 −2');
  });
});

describe('Linear connector', () => {
  const gqlReply = (handlers) => async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    for (const [re, data] of handlers) if (re.test(query)) return jsonReply({ data: typeof data === 'function' ? data(variables) : data });
    return jsonReply({ errors: [{ message: 'unexpected query' }] }, 400);
  };

  it('asks for a key when none is saved, and for a sign-in when a guest asks', async () => {
    const { env } = await envWith();
    const r = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(env, fetch));
    expect(r).toMatchObject({ ok: false, needs: 'linear' });
    expect(r.text).toContain('Settings, Connectors');
    expect((await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(env, fetch, { anon: true }))).text).toContain('Sign in with GitHub');
  });

  it('lists my issues with the key as the raw Authorization header', async () => {
    const { env } = await envWith({ linear: true });
    let auth;
    const fetchImpl = async (u, init) => { auth = init.headers.authorization; return gqlReply([[/assignedIssues/, { viewer: { assignedIssues: { nodes: [{ identifier: 'ENG-1', title: 'Fix *login*', url: 'https://linear.app/x/issue/ENG-1', priorityLabel: 'High', state: { name: 'In Progress' } }] } } }]])(u, init); };
    const r = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(env, fetchImpl));
    expect(auth).toBe(LIN_KEY);
    expect(r.text).toContain('- [ENG-1 Fix \\*login\\*](https://linear.app/x/issue/ENG-1) · In Progress · High');
    expect(JSON.stringify(r)).not.toContain(LIN_KEY);
  });

  const issueQ = (state = { type: 'started', name: 'In Progress' }) => ({ issue: { id: 'uuid-1', identifier: 'ENG-7', title: 'Fix it', url: 'https://linear.app/x/issue/ENG-7', state, assignee: null, team: { states: { nodes: [{ id: 's-todo', name: 'Todo', type: 'unstarted' }, { id: 's-done', name: 'Done', type: 'completed' }, { id: 's-cancel', name: 'Canceled', type: 'canceled' }] } } } });

  it('closes an issue by moving it to the done state, and says so when it is already done', async () => {
    const { env } = await envWith({ linear: true });
    let upd;
    const fetchImpl = gqlReply([[/issueUpdate/, (v) => { upd = v; return { issueUpdate: { success: true } }; }], [/issue\(id/, issueQ()]]);
    const r = await runConnector({ id: 'linear', cmd: 'close-issue', key: 'ENG-7' }, ctxOf(env, fetchImpl));
    expect(upd).toEqual({ id: 'uuid-1', input: { stateId: 's-done' } });
    expect(r.text).toBe('Closed [ENG-7 Fix it](https://linear.app/x/issue/ENG-7).');
    const again = await runConnector({ id: 'linear', cmd: 'close-issue', key: 'ENG-7' }, ctxOf(env, gqlReply([[/issue\(id/, issueQ({ type: 'completed', name: 'Done' })]])));
    expect(again.text).toContain('already Done');
  });

  it('assigns to me, to a named person, and unassigns', async () => {
    const { env } = await envWith({ linear: true });
    const seen = [];
    const fetchImpl = gqlReply([
      [/issueUpdate/, (v) => { seen.push(v.input); return { issueUpdate: { success: true } }; }],
      [/viewer/, { viewer: { id: 'me-id', name: 'Ada' } }],
      [/users\(/, { users: { nodes: [{ id: 'u-anna', name: 'Anna Kowalski' }] } }],
      [/issue\(id/, issueQ()],
    ]);
    expect((await runConnector({ id: 'linear', cmd: 'assign-issue', key: 'ENG-7', to: 'me' }, ctxOf(env, fetchImpl))).text).toContain('Assigned [ENG-7 Fix it](https://linear.app/x/issue/ENG-7) to Ada.');
    expect((await runConnector({ id: 'linear', cmd: 'assign-issue', key: 'ENG-7', to: 'anna' }, ctxOf(env, fetchImpl))).text).toContain('to Anna Kowalski');
    expect((await runConnector({ id: 'linear', cmd: 'assign-issue', key: 'ENG-7', to: '' }, ctxOf(env, fetchImpl))).text).toContain('Unassigned');
    expect(seen).toEqual([{ assigneeId: 'me-id' }, { assigneeId: 'u-anna' }, { assigneeId: null }]);
  });

  it('does not guess when several people match or nobody does', async () => {
    const { env } = await envWith({ linear: true });
    const many = gqlReply([[/users\(/, { users: { nodes: [{ id: '1', name: 'Anna K' }, { id: '2', name: 'Anna L' }] } }], [/issue\(id/, issueQ()]]);
    expect((await runConnector({ id: 'linear', cmd: 'assign-issue', key: 'ENG-7', to: 'anna' }, ctxOf(env, many))).text).toContain('More than one person');
    const none = gqlReply([[/users\(/, { users: { nodes: [] } }], [/issue\(id/, issueQ()]]);
    expect((await runConnector({ id: 'linear', cmd: 'assign-issue', key: 'ENG-7', to: 'zed' }, ctxOf(env, none))).text).toContain('Nobody in Linear matches');
  });

  it('shows one issue, and rejects a malformed key like ENG; DROP', async () => {
    const { env } = await envWith({ linear: true });
    let vars;
    const fetchImpl = gqlReply([[/issue\(id/, (v) => { vars = v; return { issue: { identifier: 'ENG-123', title: 'T', url: 'https://linear.app/i', priorityLabel: 'No priority', state: { name: 'Todo' }, assignee: null, labels: { nodes: [{ name: 'bug' }] }, description: 'Steps' } }; }]]);
    const r = await runConnector({ id: 'linear', cmd: 'get-issue', key: 'ENG-123' }, ctxOf(env, fetchImpl));
    expect(vars).toEqual({ id: 'ENG-123' });
    expect(r.text).toContain('Todo · unassigned · labels: bug');
    expect(r.text).toContain('> Steps');
    expect((await runConnector({ id: 'linear', cmd: 'get-issue', key: 'ENG; DROP' }, ctxOf(env, fetchImpl))).ok).toBe(false);
  });

  it('creates an issue in the only team, in a named team, and asks when it is ambiguous', async () => {
    const { env } = await envWith({ linear: true });
    let input;
    const make = (teams) => gqlReply([[/teams\(first/, { teams: { nodes: teams } }], [/issueCreate/, (v) => { input = v.input; return { issueCreate: { success: true, issue: { identifier: 'ENG-9', title: v.input.title, url: 'https://linear.app/i/9' } } }; }]]);
    const one = await runConnector({ id: 'linear', cmd: 'create-issue', title: 'Fix login' }, ctxOf(env, make([{ id: 't1', key: 'ENG', name: 'Eng' }])));
    expect(input).toEqual({ teamId: 't1', title: 'Fix login' });
    expect(one.text).toBe('Created [ENG-9 Fix login](https://linear.app/i/9) in ENG.');
    const two = [{ id: 't1', key: 'ENG', name: 'Eng' }, { id: 't2', key: 'OPS', name: 'Ops' }];
    input = null;
    const ask = await runConnector({ id: 'linear', cmd: 'create-issue', title: 'X' }, ctxOf(env, make(two)));
    expect(input).toBeNull();
    expect(ask.text).toContain('more than one Linear team (ENG, OPS)');
    const named = await runConnector({ id: 'linear', cmd: 'create-issue', title: 'X', team: 'ops' }, ctxOf(env, make(two)));
    expect(input.teamId).toBe('t2');
    expect(named.ok).toBe(true);
    expect((await runConnector({ id: 'linear', cmd: 'create-issue', title: 'X', team: 'NOPE' }, ctxOf(env, make(two)))).text).toContain('no team NOPE');
  });

  it('says the key is rejected when Linear refuses it', async () => {
    const { env } = await envWith({ linear: true });
    const r = await runConnector({ id: 'linear', cmd: 'my-issues' }, ctxOf(env, async () => jsonReply({ errors: [{ message: 'Authentication required' }] }, 401)));
    expect(r).toMatchObject({ ok: false, needs: 'linear' });
  });

  it('keeps a key only after Linear accepts it, sealed so the table never holds it as text', async () => {
    const { env, rows } = await envWith();
    const good = await saveLinearKey(env, 'ada', LIN_KEY, gqlReply([[/viewer/, { viewer: { name: 'Ada' } }]]));
    expect(good).toEqual({ ok: true, name: 'Ada' });
    expect(rows.lin.ada.token_enc).not.toContain(LIN_KEY);
    const bad = await saveLinearKey(env, 'ada', 'lin_api_wrongwrongwrong', async () => jsonReply({}, 401));
    expect(bad.error).toBeDefined();
    expect((await saveLinearKey(env, 'ada', 'short', fetch)).error).toContain('does not look like');
    expect((await saveLinearKey({}, 'ada', LIN_KEY, fetch)).error).toContain('not switched on');
  });
});

describe('Thor commerce connector', () => {
  it('answers "not connected" with no store grant and calls nothing', async () => {
    let called = 0;
    const { env } = await envWith();
    const r = await runConnector({ id: 'commerce', cmd: 'products' }, { env, login: 'ada', fetchImpl: async () => (called++, new Response('{}')) });
    expect(r).toMatchObject({ ok: false });
    expect(r.text).toMatch(/No Thor store is connected/);
    expect(called).toBe(0);
  });
  it('with a grant reads through login.flisk.si only and never puts the grant in the answer', async () => {
    const urls = [];
    const { env } = await envWith();
    const fetchImpl = async (url, init) => {
      urls.push(String(url));
      return Response.json({ data: { products: { nodes: [{ id: 'p1', name: 'Mug', variants: { nodes: [] } }], pageInfo: {} } } });
    };
    const r = await runConnector({ id: 'commerce', cmd: 'products' }, { env, login: 'ada', fetchImpl, commerce: { base: 'https://login.test/commerce', grant: 'grant_abc_secret', store: {} } });
    expect(r.ok).toBe(true);
    expect(urls).toEqual(['https://login.test/commerce/storefront/graphql']);
    expect(r.text).not.toContain('grant_abc_secret');
  });
});
