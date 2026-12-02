// GitHub through connectors.flisk.si (ADR 0102): with CONNECTORS_GATEWAY on, chat calls the gateway and renders the same card
// from the structured data. The gateway is stubbed here; nothing reaches api.github.com.
import { describe, expect, it } from 'bun:test';
import { runConnector } from '../src/connectors.js';

const ORIGIN = 'https://connectors.test';
const ENV = { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: 'app-secret-for-tests', CONNECTORS_ORIGIN: ORIGIN };

// A stub of POST /api/call. answers[action] is the structured data (wrapped as the gateway does), or {status, body} for a failure.
function gateway(answers) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    if (String(url) !== `${ORIGIN}/api/call`) throw new Error(`unexpected request to ${url}`);
    const body = JSON.parse(init.body);
    calls.push({ ...body, auth: init.headers.authorization });
    const a = answers[body.action];
    if (!a) return Response.json({ error: 'no answer in this test' }, { status: 500 });
    if (a.status) return Response.json(a.body, { status: a.status });
    return Response.json({ result: { untrusted: true, source: 'github', data: a } });
  };
  return { calls, fetchImpl };
}

const ctxOf = (fetchImpl, extra = {}) => ({ env: ENV, login: 'ann', anon: false, fetchImpl, ...extra });

const pr = {
  repo: 'flisk-sh/chat', number: 565, title: 'Fix <b>it</b>', url: 'https://github.com/flisk-sh/chat/pull/565', state: 'merged', draft: false,
  author: 'AK-Lmn', base: 'main', head: 'feat/x', labels: [], additions: 10, deletions: 2, changedFiles: 3, comments: 1, reviewComments: 0,
  updatedAt: '2026-11-29T10:00:00Z', body: 'Part of #498', bodyTruncated: false, checks: { passing: 3, failing: 1, running: 0 },
};

describe('GitHub connector through the gateway', () => {
  it('lists my open pull requests with the app token, and reads nothing from api.github.com', async () => {
    const g = gateway({
      my_pull_requests: {
        login: 'ann',
        authored: [{ repo: 'a/b', number: 12, title: 'Add thing', url: 'https://github.com/a/b/pull/12', draft: true, state: 'open', updatedAt: '2026-11-28T00:00:00Z' }],
        reviewRequested: [],
      },
    });
    const r = await runConnector({ id: 'github', cmd: 'my-prs' }, ctxOf(g.fetchImpl));
    expect(r.ok).toBe(true);
    expect(r.text).toContain('**Your open pull requests**');
    expect(r.text).toContain('- [a/b#12 Add thing](https://github.com/a/b/pull/12) (draft) · 2026-11-28');
    expect(r.text).not.toContain('Waiting for your review');
    expect(g.calls).toEqual([{ connector: 'github', action: 'my_pull_requests', args: {}, auth: expect.stringMatching(/^App fa1\./) }]);
  });

  it('says so when there are no open pull requests', async () => {
    const g = gateway({ my_pull_requests: { login: 'ann', authored: [], reviewRequested: [] } });
    const r = await runConnector({ id: 'github', cmd: 'my-prs' }, ctxOf(g.fetchImpl));
    expect(r.text).toContain('No open pull requests for @ann.');
  });

  it('renders a pull request card with its size, checks and excerpt', async () => {
    const g = gateway({ get_pull_request: pr });
    const r = await runConnector({ id: 'github', cmd: 'get-pr', number: 565, repo: 'flisk-sh/chat' }, ctxOf(g.fetchImpl));
    expect(r.ok).toBe(true);
    expect(r.text).toContain('**[flisk-sh/chat#565 Fix \\<b\\>it\\</b\\>](https://github.com/flisk-sh/chat/pull/565)**');
    expect(r.text).toContain('merged · by @AK-Lmn · main ← feat/x · updated 2026-11-29');
    expect(r.text).toContain('+10 −2 in 3 files, 1 comment');
    expect(r.text).toContain('Checks: 3 passing, 1 failing, 0 running');
    expect(r.text).toContain('> Part of 498');
    expect(g.calls[0].args).toEqual({ repo: 'flisk-sh/chat', number: 565 });
  });

  it('finds the repo of a bare number first, then reads the issue', async () => {
    const g = gateway({
      find_item_repo: { number: 7, repos: ['x/y'] },
      get_issue: { repo: 'x/y', number: 7, title: 'Broken', url: 'https://github.com/x/y/issues/7', state: 'open', author: 'ann', labels: ['bug'], comments: 2, updatedAt: '2026-11-20T00:00:00Z', body: '', bodyTruncated: false, isPullRequest: false },
    });
    const r = await runConnector({ id: 'github', cmd: 'get-issue', number: 7 }, ctxOf(g.fetchImpl));
    expect(r.text).toContain('**[x/y#7 Broken](https://github.com/x/y/issues/7)**');
    expect(r.text).toContain('open · by @ann · labels: bug · updated 2026-11-20');
    expect(r.text).toContain('2 comments');
    expect(g.calls.map((c) => c.action)).toEqual(['find_item_repo', 'get_issue']);
    expect(g.calls[0].args).toEqual({ number: 7, kind: 'issue' });
  });

  it('an item that is a pull request gets its pull request details', async () => {
    const g = gateway({
      get_issue: { repo: 'flisk-sh/chat', number: 565, title: 'Fix', url: 'https://github.com/flisk-sh/chat/pull/565', state: 'closed', author: 'AK-Lmn', labels: [], comments: 0, updatedAt: '2026-11-29T00:00:00Z', body: '', bodyTruncated: false, isPullRequest: true },
      get_pull_request: pr,
    });
    const r = await runConnector({ id: 'github', cmd: 'get-item', number: 565, repo: 'flisk-sh/chat' }, ctxOf(g.fetchImpl));
    expect(r.text).toContain('Checks: 3 passing, 1 failing, 0 running');
    expect(g.calls.map((c) => c.action)).toEqual(['get_issue', 'get_pull_request']);
  });

  it('says which repo to name when the number is in more than one', async () => {
    const g = gateway({ find_item_repo: { number: 565, repos: ['a/b', 'c/d'] } });
    const r = await runConnector({ id: 'github', cmd: 'get-pr', number: 565 }, ctxOf(g.fetchImpl));
    expect(r.ok).toBe(false);
    expect(r.text).toContain('more than one');
    expect(g.calls.map((c) => c.action)).toEqual(['find_item_repo']);
  });

  it('says to name the repo when the number is not among my pull requests and issues', async () => {
    const g = gateway({ find_item_repo: { number: 565, repos: [] } });
    const r = await runConnector({ id: 'github', cmd: 'get-pr', number: 565 }, ctxOf(g.fetchImpl));
    expect(r.text).toContain('owner/repo#565');
  });

  it('refuses a bad repo name before it calls the gateway', async () => {
    const g = gateway({});
    const r = await runConnector({ id: 'github', cmd: 'get-pr', number: 5, repo: '../../user' }, ctxOf(g.fetchImpl));
    expect(r.ok).toBe(false);
    expect(r.text).toContain('not a repository name');
    expect(g.calls).toEqual([]);
  });

  it('shows the upstream message for a missing repo, and a reconnect hint when the gateway refuses the grant', async () => {
    const missing = gateway({ get_pull_request: { status: 404, body: { error: 'a/b#5 was not found. Only repositories the user can see are read.' } } });
    const r1 = await runConnector({ id: 'github', cmd: 'get-pr', number: 5, repo: 'a/b' }, ctxOf(missing.fetchImpl));
    expect(r1.text).toContain('was not found');

    const refused = gateway({ my_pull_requests: { status: 401, body: { error: 'needs_reconnect' } } });
    const r2 = await runConnector({ id: 'github', cmd: 'my-prs' }, ctxOf(refused.fetchImpl));
    expect(r2.ok).toBe(false);
    expect(r2.text).toContain('[Connect GitHub](/connect/github)');
    expect(r2.text).not.toContain('/auth/start');
  });

  it('a missing gateway connection sends the person to the gateway connect page, not chat sign-in', async () => {
    const g = gateway({ my_pull_requests: { status: 409, body: { error: 'not_connected' } } });
    const r = await runConnector({ id: 'github', cmd: 'my-prs' }, ctxOf(g.fetchImpl));
    expect(r.ok).toBe(false);
    expect(r.text).toContain('[Connect GitHub](/connect/github)');
    expect(r.text).not.toContain('/auth/start');
  });

  it('a guest never reaches the gateway, and gets the sign-in hint', async () => {
    const never = async () => { throw new Error('the gateway must not be called for a guest'); };
    const r = await runConnector({ id: 'github', cmd: 'my-prs' }, ctxOf(never, { anon: true, login: 'anon-0123456789abcdef' }));
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Sign in with GitHub');
  });
});

describe('GitHub gateway errors show the message, not the gateway code', () => {
  it('a 502 upstream failure shows the gateway message, never the word upstream', async () => {
    const g = gateway({ get_pull_request: { status: 502, body: { error: 'upstream', message: 'flisk-sh/nope#1 was not found. Chat can only read public repositories.' } } });
    const r = await runConnector({ id: 'github', cmd: 'get-pr', number: 1, repo: 'flisk-sh/nope' }, ctxOf(g.fetchImpl));
    expect(r.ok).toBe(false);
    expect(r.text).toContain('was not found. Chat can only read public repositories.');
    expect(r.text).not.toContain('upstream');
  });

  it('a 502 upstream failure with no message gives the direct-path wording, not the code', async () => {
    const g = gateway({ get_pull_request: { status: 502, body: { error: 'upstream' } } });
    const r = await runConnector({ id: 'github', cmd: 'get-pr', number: 1, repo: 'flisk-sh/nope' }, ctxOf(g.fetchImpl));
    expect(r.text).toContain('could not answer just now');
    expect(r.text).not.toContain('upstream');
  });

  it('a gateway 404 with only a code shows the was-not-found wording, and a 429 shows the rate-limit wording', async () => {
    const missing = gateway({ get_pull_request: { status: 404, body: { error: 'not_found' } } });
    const r1 = await runConnector({ id: 'github', cmd: 'get-pr', number: 1, repo: 'flisk-sh/nope' }, ctxOf(missing.fetchImpl));
    expect(r1.text).toContain('flisk-sh/nope#1 was not found. Chat can only read public repositories.');

    const limited = gateway({ my_pull_requests: { status: 429, body: { error: 'upstream', message: 'rate limited' } } });
    const r2 = await runConnector({ id: 'github', cmd: 'my-prs' }, ctxOf(limited.fetchImpl));
    expect(r2.text).toContain('GitHub is limiting requests right now.');
    expect(r2.text).not.toContain('upstream');
  });
});

// A person with no GitHub grant on the gateway still gets a public pull request or issue, as with the gateway off.
// api.github.com is stubbed for the public read: it sees no token, and only public repositories are asked for.
describe('a public GitHub read still works when the gateway has no grant', () => {
  const publicGithub = (calls, answers) => async (url, init) => {
    const u = String(url);
    if (u === `${ORIGIN}/api/call`) {
      calls.push({ host: 'gateway', auth: init.headers.authorization });
      return Response.json({ error: 'not_connected' }, { status: 409 });
    }
    calls.push({ host: 'github', url: u, auth: init.headers.authorization });
    const a = answers[u.replace('https://api.github.com', '')];
    if (!a) return Response.json({ message: 'Not Found' }, { status: 404 });
    return Response.json(a);
  };

  it('get-pr with a repo reads the public pull request without a grant', async () => {
    const calls = [];
    const fetchImpl = publicGithub(calls, {
      '/repos/flisk-sh/chat/pulls/12': {
        title: 'Public PR', html_url: 'https://github.com/flisk-sh/chat/pull/12', state: 'closed', merged: true, draft: false,
        user: { login: 'ann' }, base: { ref: 'main' }, head: { ref: 'feat/p', sha: 'abc123' }, labels: [], additions: 1, deletions: 0,
        changed_files: 1, comments: 0, review_comments: 0, updated_at: '2026-11-29T00:00:00Z', body: '',
      },
    });
    const r = await runConnector({ id: 'github', cmd: 'get-pr', number: 12, repo: 'flisk-sh/chat' }, ctxOf(fetchImpl));
    expect(r.ok).toBe(true);
    expect(r.text).toContain('**[flisk-sh/chat#12 Public PR](https://github.com/flisk-sh/chat/pull/12)**');
    expect(r.text).not.toContain('not connected');
    expect(calls.find((c) => c.host === 'github')).toEqual({ host: 'github', url: 'https://api.github.com/repos/flisk-sh/chat/pulls/12', auth: undefined });
  });

  it('get-issue with a repo reads the public issue without a grant', async () => {
    const calls = [];
    const fetchImpl = publicGithub(calls, {
      '/repos/x/y/issues/7': { title: 'Public issue', html_url: 'https://github.com/x/y/issues/7', state: 'open', user: { login: 'ann' }, labels: [], comments: 0, updated_at: '2026-11-20T00:00:00Z', body: '' },
    });
    const r = await runConnector({ id: 'github', cmd: 'get-issue', number: 7, repo: 'x/y' }, ctxOf(fetchImpl));
    expect(r.ok).toBe(true);
    expect(r.text).toContain('**[x/y#7 Public issue](https://github.com/x/y/issues/7)**');
  });

  it('a bare number with no grant asks to name the repo, the same as with the gateway off', async () => {
    const calls = [];
    const fetchImpl = publicGithub(calls, {});
    const r = await runConnector({ id: 'github', cmd: 'get-pr', number: 12 }, ctxOf(fetchImpl));
    expect(r.ok).toBe(false);
    expect(r.text).toContain('owner/repo#12');
    expect(r.text).not.toContain('not connected');
  });
});
