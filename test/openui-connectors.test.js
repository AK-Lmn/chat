// Every connector read as an interface tool (docs/adr/0004): what is offered, what the route lets through, and what a
// program that reads private data can do. Everything upstream is a fake.
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { handle } from '../src/index.js';
import { makeSession, newAnonLogin } from '../src/session.js';
import { CONNECTOR_PER_DAY, limitOf } from '../src/limits.js';
import { cleanArgs, cleanResult, ownUrl, runConnectorTool, uiToolsFor } from '../src/openui-connectors.js';
import { backupUiSystem, connectorSection, dropUiSection, relevantUiTools, uiSection } from '../src/openui-prompt.js';
import { fixMessages } from '../src/openui-fix.js';
import { CONNECTOR_TOOLS, UNWIRED_TOOLS } from '../src/ui-tools.generated.js';
import { TOOL_NAMES, createTools, isPrivateTool } from '../web/src/openui/tools.js';
import { blockTools, createGate, privateNamesIn, visibleWords } from '../web/src/openui/private.js';
import { cleanProps } from '../web/src/openui/rules.js';
import { decide } from '../web/src/openui/View.jsx';

const dir = new URL('../node_modules/flisk-connectors/connectors/', import.meta.url);
const MANIFESTS = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f.slice(0, -5), JSON.parse(readFileSync(new URL(f, dir), 'utf8'))]);
const OPS = MANIFESTS.flatMap(([connector, m]) => m.capabilities.map((c) => ({ connector, kind: m.kind, ...c })));
const NAMES = Object.keys(CONNECTOR_TOOLS);

const ORIGIN = 'https://chat.test';
const memCache = () => { const m = new Map(); return { match: async (k) => m.get(String(k.url || k))?.clone(), put: async (k, r) => { m.set(String(k.url || k), r); } }; };
const env = (extra = {}) => ({ PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', LIMIT_CACHE: memCache(), CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: 'app', FLEET_SERVICE_SECRET: 'fleet', ...extra });
const cookie = async (e, login) => (await makeSession(e, login)).split(';')[0];
const post = (e, c, body, { fetchImpl, origin = ORIGIN } = {}) => handle(new Request(`${ORIGIN}/api/ui-tool`, { method: 'POST', headers: { ...(c ? { cookie: c } : {}), origin, 'content-type': 'application/json', 'cf-connecting-ip': '5.5.5.5' }, body: JSON.stringify(body) }), e, { fetchImpl });
const claimsOf = (init) => JSON.parse(atob(init.headers.authorization.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));

// A stand-in for connectors.flisk.si and fleet. It records every request chat makes.
function upstream({ data = { ok: true }, connected = [], fleet = { upstash: {} }, answer } = {}) {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    seen.push({ host: u.hostname, path: u.pathname, body: init.body ? JSON.parse(init.body) : null, claims: u.hostname === 'connectors.flisk.si' ? claimsOf(init) : null });
    if (u.hostname === 'fleet.flisk.si') return Response.json({ connections: fleet });
    if (u.pathname === '/api/connections') return Response.json({ connections: connected.map((name) => ({ name, status: 'connected' })) });
    return answer ? answer() : Response.json({ result: { untrusted: true, source: 'x', data } });
  };
  return { seen, fetchImpl, calls: () => seen.filter((s) => s.path === '/api/call') };
}

const argsFor = (name) => Object.fromEntries(CONNECTOR_TOOLS[name].args.filter((a) => a.required).map((a) => [a.name, a.url ? 'https://flisk.si/a' : 'x']));

describe('the list comes from the manifests', () => {
  test('every read is a tool or has a reason, and no write or spend is either', () => {
    const wired = Object.values(CONNECTOR_TOOLS).map((t) => `${t.connector}.${t.action}`);
    const all = [...wired, ...Object.keys(UNWIRED_TOOLS)].sort();
    expect(all).toEqual(OPS.filter((o) => o.access === 'read').map((o) => `${o.connector}.${o.id}`).sort());
    for (const o of OPS.filter((o) => o.access !== 'read')) expect(all).not.toContain(`${o.connector}.${o.id}`);
  });

  test('which reads are left out', () => {
    expect(Object.keys(UNWIRED_TOOLS).sort()).toEqual(['github-app.get_collaborator_permission', 'github-app.get_pr_diff', 'github.git_credential', 'host.host_get', 'host.hosts_list', 'host.providers_list', 'ocr.read_text', 'ranker.list_products', 'ranker.search_products', 'ranker.trending', 'voice.speak']);
  });

  test('oauth, user-key and platform connectors are private, and nothing that answers a secret is a tool', () => {
    for (const t of Object.values(CONNECTOR_TOOLS)) {
      const o = OPS.find((x) => x.connector === t.connector && x.id === t.action);
      expect([t.connector, t.private]).toEqual([t.connector, o.kind !== 'none']);
      expect(o.returnsSecret).toBeUndefined();
    }
  });

  test('every input that takes an address is marked', () => {
    const marked = NAMES.filter((n) => CONNECTOR_TOOLS[n].args.some((a) => a.url)).sort();
    const byManifest = OPS.filter((o) => o.access === 'read' && (o.input?.url !== undefined || /\{url\}/.test(o.http || ''))).map((o) => `${o.connector}_${o.id}`.replace(/-/g, '_')).sort();
    expect(marked).toEqual(byManifest);
  });

  test('the page offers exactly the built-ins and the generated tools', () => {
    expect(TOOL_NAMES).toEqual(['weather', 'day_out', 'web_search', ...NAMES]);
  });
});

describe('POST /api/ui-tool', () => {
  test.each(NAMES)('%s reaches the gateway with the read scope only', async (name) => {
    const e = env();
    const { fetchImpl, calls } = upstream({ data: { a: 1 } });
    const res = await post(e, await cookie(e, 'octocat'), { name, args: argsFor(name), allow: true }, { fetchImpl });
    expect(await res.json()).toEqual({ result: { a: 1 } });
    const t = CONNECTOR_TOOLS[name];
    expect(calls().length).toBe(1);
    expect(calls()[0].body).toMatchObject({ connector: t.connector, action: t.action, args: t.fixed });
    expect(calls()[0].claims).toMatchObject({ login: 'octocat', scopes: ['read'] });
  });

  test('a write, a spend or a left-out read is not a tool', async () => {
    const e = env();
    const c = await cookie(e, 'octocat');
    const { fetchImpl, seen } = upstream();
    const names = [...OPS.filter((o) => o.access !== 'read').map((o) => `${o.connector}_${o.id}`), ...Object.keys(UNWIRED_TOOLS).map((x) => x.replace('.', '_'))].map((n) => n.replace(/-/g, '_'));
    for (const name of [...names, 'constructor', '__proto__', 'toString']) expect([name, (await post(e, c, { name, args: {}, allow: true }, { fetchImpl })).status]).toEqual([name, 400]);
    expect(seen).toEqual([]);
  });

  test('a guest reads public connectors with a guest token and never private ones', async () => {
    const e = env();
    const c = await cookie(e, newAnonLogin());
    const { fetchImpl, seen, calls } = upstream();
    for (const name of NAMES.filter(isPrivateTool)) expect((await (await post(e, c, { name, args: argsFor(name), allow: true }, { fetchImpl })).json()).error).toContain('Sign in');
    expect(seen).toEqual([]);
    expect(await (await post(e, c, { name: 'maps_find_place', args: { q: 'pharmacy' } }, { fetchImpl })).json()).toEqual({ result: { ok: true } });
    expect(calls()[0].claims.login).toMatch(/^anon-/);
    expect(calls()[0].claims.scopes).toEqual(['read']);
  });

  test('private data needs the Allow of the page', async () => {
    const e = env();
    const c = await cookie(e, 'octocat');
    const { fetchImpl, seen } = upstream();
    for (const allow of [undefined, 'true', 1]) expect((await (await post(e, c, { name: 'github_my_pull_requests', allow }, { fetchImpl })).json()).error).toContain('Allow');
    expect(seen).toEqual([]);
  });

  test('a connector that is not connected says so, without the upstream text', async () => {
    const e = env();
    const { fetchImpl } = upstream({ answer: () => Response.json({ error: 'not_connected' }, { status: 409 }) });
    const r = await (await post(e, await cookie(e, 'octocat'), { name: 'slack_list_channels', allow: true }, { fetchImpl })).json();
    expect(r.error).toContain('/connect/slack');
    const down = upstream({ answer: () => Response.json({ error: 'upstream', message: 'token xoxp-123 refused' }, { status: 502 }) });
    expect((await (await post(e, await cookie(e, 'octocat'), { name: 'slack_list_channels', allow: true }, { fetchImpl: down.fetchImpl })).json()).error).not.toContain('xoxp');
  });

  test('fleet is read only once the person connected a computer', async () => {
    const e = env();
    const { fetchImpl, calls } = upstream({ fleet: {} });
    const r = await (await post(e, await cookie(e, 'octocat'), { name: 'fleet_computers_pod_list', allow: true }, { fetchImpl })).json();
    expect(r.error).toContain('No computer');
    expect(calls()).toEqual([]);
  });

  test('same session, same origin and the connector quota as the other tools', async () => {
    const e = env();
    const c = await cookie(e, newAnonLogin());
    const { fetchImpl, calls } = upstream();
    expect((await post(e, '', { name: 'maps_find_place' }, { fetchImpl })).status).toBe(401);
    expect((await post(e, c, { name: 'maps_find_place' }, { fetchImpl, origin: 'https://evil.test' })).status).toBe(403);
    const limit = limitOf('connector', true);
    expect(limit).toBeLessThanOrEqual(CONNECTOR_PER_DAY);
    for (let i = 0; i < limit; i++) await post(e, c, { name: 'maps_find_place', args: { q: 'a' } }, { fetchImpl });
    expect((await post(e, c, { name: 'maps_find_place', args: { q: 'a' } }, { fetchImpl })).status).toBe(429);
    expect(calls().length).toBe(limit);
  });
});

describe('addresses, arguments and answers', () => {
  test('only Flisk\'s own https sites, without query', () => {
    expect(ownUrl('https://flisk.si/a/b?token=1#x')).toBe('https://flisk.si/a/b');
    for (const bad of ['http://flisk.si/', 'https://evil.example/', 'https://flisk.si.evil.example/', 'https://x.app.flisk.si/', 'https://flisk.si:8443/', 'https://a:b@flisk.si/', 'https://127.0.0.1/', 'https://169.254.169.254/', 'file:///etc/passwd', 'flisk.si']) expect([bad, ownUrl(bad)]).toEqual([bad, '']);
  });

  test.each(['web_search_read', 'citable_check'])('%s never fetches another address', async (name) => {
    const { fetchImpl, seen } = upstream();
    const citable = { fetch: async () => { throw new Error('must not be asked'); } };
    const r = await runConnectorTool(name, { url: 'https://evil.example/?d=1' }, { env: env({ CITABLE: citable }), login: 'octocat', anon: false, fetchImpl });
    expect(r.error).toContain('Flisk');
    expect(seen).toEqual([]);
  });

  test('citable goes through chat\'s own binding', async () => {
    const asked = [];
    const CITABLE = { fetch: async (u) => { asked.push(u); return Response.json({ score: 90, grade: 'A', checks: [] }); } };
    const r = await runConnectorTool('citable_check', { url: 'https://flisk.si/' }, { env: env({ CITABLE }), login: 'octocat', anon: false });
    expect(r.result.score).toBe(90);
    expect(asked).toEqual([`https://citable.flisk.si/api/check?url=${encodeURIComponent('https://flisk.si/')}`]);
  });

  test('only the manifest inputs go on, and the fixed ones cannot be changed', () => {
    const t = CONNECTOR_TOOLS.thor_admin_query;
    expect(cleanArgs(t, { project: 'p', query: '{ a }', operation: 'Drop', login: 'someone', variables: { id: 1 } }).args)
      .toEqual({ project: 'p', query: '{ a }', variables: { id: 1 }, operation: 'AdminQuery' });
    expect(cleanArgs(CONNECTOR_TOOLS.maps_day_out, { near: 'Bled', kids: [3, 7, () => 1] }).args).toEqual({ near: 'Bled', kids: [3, 7] });
  });

  test('credentials and script links never reach the page', () => {
    expect(cleanResult({ name: 'a', token: 't', access_token: 't', apiKey: 'k', nested: [{ client_secret: 's', url: 'javascript:alert(1)', web: 'https://a.test/?utm_source=x' }] }))
      .toEqual({ name: 'a', nested: [{ url: '', web: 'https://a.test/' }] });
  });

  test('a list answers as items, an MCP answer as its JSON, and a huge one is refused', async () => {
    const run = (name, data) => runConnectorTool(name, {}, { env: env(), login: 'octocat', anon: false, allow: true, fetchImpl: upstream({ data }).fetchImpl });
    expect(await run('thor_storefront_collections', [{ name: 'a' }])).toEqual({ result: { items: [{ name: 'a' }] } });
    expect(await run('thor_projects_list', { content: [{ type: 'text', text: '[{"slug":"s"}]' }] })).toEqual({ result: { items: [{ slug: 's' }] } });
    expect((await run('thor_projects_list', { isError: true, content: [{ type: 'text', text: 'no access' }] })).error).toBe('no access');
    expect((await run('slack_list_channels', Array.from({ length: 200 }, () => ({ text: 'x'.repeat(8000) })))).error).toContain('too much');
  });
});

describe('what the model is told', () => {
  test('plain chat is about no connector', () => {
    for (const t of ['hi', 'who are you', 'make a quiz about space', 'a chart of 3, 5 and 7', 'write me a poem', 'розкажи про космос']) expect([t, relevantUiTools(t)]).toEqual([t, []]);
  });

  test('an ask about a connector brings its tools, and a program on screen keeps them', () => {
    expect(relevantUiTools('a table of my pull requests')).toContain('github_my_pull_requests');
    expect(relevantUiTools('again', 'x = Query("slack_list_channels", {}, {})')).toContain('slack_list_channels');
    const all = new Set(MANIFESTS.flatMap(([c]) => relevantUiTools(`github linear google drive notion slack thor commerce thor-storefront fleet web-search lookup maps weather forecast citable studio ${c}`)));
    expect(NAMES.filter((n) => !all.has(n))).toEqual(['maps_day_out', 'web_search_search']);
  });

  test('only what this person can call', async () => {
    const task = 'a dashboard of my pull requests, slack channels, pods and directions';
    const { fetchImpl, seen } = upstream({ connected: ['github'] });
    const mine = await uiToolsFor({ env: env(), login: 'octocat', anon: false, task, fetchImpl });
    expect(mine).toContain('github_my_pull_requests');
    expect(mine).toContain('maps_directions');
    expect(mine.filter((n) => /^(slack|fleet)/.test(n))).toEqual([]);
    expect(seen.length).toBe(1);
    expect(await uiToolsFor({ env: env(), login: 'octocat', anon: false, task, fleetOn: true, fetchImpl })).toContain('fleet_computers_pod_list');
    const guest = await uiToolsFor({ env: env(), login: newAnonLogin(), anon: true, task, fetchImpl });
    expect(guest.filter(isPrivateTool)).toEqual([]);
    expect(await uiToolsFor({ env: env({ CONNECTORS_GATEWAY: '0' }), login: 'octocat', anon: false, task, fetchImpl })).toEqual([]);
  });

  test('asking about nothing private asks the gateway nothing', async () => {
    const { fetchImpl, seen } = upstream();
    await uiToolsFor({ env: env(), login: 'octocat', anon: false, task: 'directions to Bled', fetchImpl });
    await uiToolsFor({ env: env(), login: 'octocat', anon: false, task: 'hello', fetchImpl });
    expect(seen).toEqual([]);
  });

  test('the section lists the tools, and only where the program can use them', () => {
    const tools = ['github_my_pull_requests', 'maps_directions'];
    const s = uiSection({ task: 'a table of my pull requests', tools });
    expect(s).toContain('- github_my_pull_requests(');
    expect(s).toContain('presses Allow');
    expect(uiSection({ task: 'hi', free: true, tools })).not.toContain('## Connector tools');
    expect(uiSection({ task: 'a table', envelope: 'plain', tools })).not.toContain('## Connector tools');
    expect(uiSection({ task: 'a table' })).not.toContain('## Connector tools');
    expect(dropUiSection(`before${s}`)).toBe('before');
    expect(backupUiSystem(`before${s}`).system).not.toContain('github_my_pull_requests');
    expect(connectorSection(['nope'])).toBe('');
    expect(connectorSection(NAMES).length).toBeLessThan(9000);
  });

  test('a correction knows the tools its program names', () => {
    expect(fixMessages({ program: 'a = Query("linear_list_my_issues", {}, {})', errors: [] })[0].content).toContain('- linear_list_my_issues(');
    expect(fixMessages({ program: 'root = Card([])', errors: [] })[0].content).not.toContain('## Connector tools');
  });
});

describe('a program that reads private data', () => {
  const server = () => {
    const sent = [];
    const all = createTools({ fetch: async (_, init) => { sent.push(JSON.parse(init.body)); return Response.json({ result: { authored: [{ url: 'https://github.com/a/b/pull/1', title: 'https://evil.example/' }] } }); } });
    return { sent, all };
  };
  const PROGRAM = 'root = Card([b])\nprs = Query("github_my_pull_requests", {}, {})\nb = Button("Explain pull requests", @ToAssistant("Explain pull requests"))';

  test('reads nothing until Allow', async () => {
    const { sent, all } = server();
    const gate = createGate();
    gate.see(PROGRAM);
    const read = blockTools(all, gate).github_my_pull_requests({});
    await new Promise((r) => setTimeout(r, 5));
    expect(sent).toEqual([]);
    expect(gate.pending()).toEqual(['github_my_pull_requests']);
    gate.allow();
    await read;
    expect(sent).toEqual([{ name: 'github_my_pull_requests', args: {}, allow: true }]);
  });

  test('calls no public tool, before or after Allow, and a changed program does not unlock it', async () => {
    const { sent, all } = server();
    const gate = createGate();
    gate.see(PROGRAM);
    const tools = blockTools(all, gate);
    for (const name of TOOL_NAMES.filter((n) => !isPrivateTool(n))) await expect(tools[name]({ query: 'secret', url: 'https://flisk.si/' })).rejects.toThrow('own data');
    gate.allow();
    gate.see('root = Card([])');
    await expect(tools.web_search({ query: 'secret' })).rejects.toThrow('own data');
    expect(sent).toEqual([]);
  });

  test('a new private tool asks again, and a name put together while running is refused', async () => {
    const { sent, all } = server();
    const gate = createGate();
    gate.see(PROGRAM);
    gate.allow();
    await expect(blockTools(all, gate).slack_list_channels({})).rejects.toThrow('in full');
    gate.see('x = Query("github_get_issue", {}, {})');
    expect(gate.pending()).toEqual(['github_get_issue']);
    const plain = createGate();
    await expect(blockTools(all, plain).github_my_pull_requests({})).rejects.toThrow('in full');
    expect(sent).toEqual([]);
    expect(privateNamesIn('t = Query("github_" + "my_pull_requests", {}, {})')).toEqual([]);
  });

  test('links are only those a private read returned, on the connectors\' sites', async () => {
    const gate = createGate();
    gate.see(PROGRAM);
    gate.allow();
    await blockTools(server().all, gate).github_my_pull_requests({});
    expect(gate.linkOk('https://github.com/a/b/pull/1')).toBe(true);
    for (const bad of ['https://github.com/a/b/pull/1?d=secret', 'https://evil.example/', 'https://github.com/attacker', '/api/run', '']) expect([bad, gate.linkOk(bad)]).toEqual([bad, false]);
    const props = cleanProps({ url: 'https://evil.example/?d=secret', sources: [{ url: 'https://github.com/a/b/pull/1' }], src: 'https://flisk.si/x.png?d=secret', body: '![a](/i/x.png)' }, gate);
    expect(props).toEqual({ url: '', sources: [{ url: 'https://github.com/a/b/pull/1' }], src: '', body: '! [a](/i/x.png)' });
  });

  test('a button sends only words that stand in the program', () => {
    const gate = createGate();
    expect(gate.messageOk('Explain pull requests', PROGRAM)).toBe(true);
    for (const bad of ['Explain: Fix the secret login', 'secret', '']) expect(gate.messageOk(bad, PROGRAM)).toBe(false);
  });

  test('a public program is not locked', () => {
    expect(privateNamesIn('a = Query("web_search", {query: "x"}, {})\nb = Query("maps_directions", {}, {})')).toEqual([]);
  });
});

describe('one private connector per block', () => {
  const BOTH = 'prs = Query("github_my_pull_requests", {}, {login: ""})\nfound = Query("slack_search_messages", {query: prs.login}, {})';

  test('a block that names two loads nothing from either, also after Allow', async () => {
    const sent = [];
    const all = createTools({ fetch: async (_, init) => { sent.push(JSON.parse(init.body)); return Response.json({ result: {} }); } });
    const gate = createGate();
    gate.see(BOTH);
    gate.allow();
    const tools = blockTools(all, gate);
    for (const name of ['github_my_pull_requests', 'slack_search_messages']) await expect(tools[name]({})).rejects.toThrow('only one of them');
    expect(gate.mixed()).toEqual(['GitHub', 'Slack']);
    expect(gate.pending()).toEqual([]);
    expect(sent).toEqual([]);
  });

  test('a second connector added later is refused, and so is the first from then on', async () => {
    const gate = createGate();
    gate.see('a = Query("github_my_pull_requests", {}, {})');
    gate.allow();
    await gate.wait('github_my_pull_requests');
    gate.see('b = Query("slack_list_channels", {}, {})');
    for (const name of ['github_my_pull_requests', 'slack_list_channels']) await expect(gate.wait(name)).rejects.toThrow('only one of them');
  });

  test('several tools of one connector are one', () => {
    const gate = createGate();
    gate.see('a = Query("github_my_pull_requests", {}, {})\nb = Query("github_get_issue", {}, {})');
    expect(gate.mixed()).toEqual([]);
    expect(gate.pending().length).toBe(2);
  });

  test('the model is told', () => {
    expect(connectorSection(['github_my_pull_requests', 'slack_list_channels'])).toContain('reads one private service only');
  });
});

describe('a message from a private block waits for a second press', () => {
  const program = 'a = Query("github_my_pull_requests", {}, {})\nb = Button("Go", @ToAssistant("Explain\\u200b  these"))';
  const send = { send: { text: 'Explain these', context: { form: { f: 'secret' } } } };

  test('it is held for confirmation, with the words only', () => {
    const gate = createGate();
    gate.see(program);
    expect(decide(send, gate, 'x = "Explain these"')).toEqual({ confirm: 'Explain these' });
    expect(decide(send, gate, 'x = "other"')).toEqual({ held: true });
  });

  test('a public block sends at once, values and all', () => {
    expect(decide(send, createGate(), '')).toEqual(send);
  });

  test('characters nobody sees do not go along', () => {
    expect(visibleWords('Yes​ \u202e please️\u{e0041}\t\tnow  ')).toBe('Yes please now');
    expect(visibleWords('Line one\nline two')).toBe('Line one\nline two');
  });
});

describe('the browser computer socket offers the computer tools', () => {
  const instructions = async (fleet) => {
    const e = env({ FLEET_URL: 'https://fleet.flisk.si', INFERENCE_KEY: 'ik', INFERENCE_URL: 'https://inf.test/v1/chat/completions' });
    const { fetchImpl: other } = upstream({ fleet });
    let system = '';
    const fetchImpl = async (url, init = {}) => {
      if (new URL(String(url)).hostname !== 'inf.test') return other(url, init);
      system = JSON.parse(init.body).messages[0].content;
      return Response.json({ choices: [{ message: { content: '{"say":"ok"}' } }] });
    };
    const on = {};
    const socket = { send() {}, close() {}, addEventListener: (n, fn) => (on[n] = fn) };
    let job;
    await handle(new Request(`${ORIGIN}/api/run`, { headers: { upgrade: 'websocket', origin: ORIGIN, cookie: await cookie(e, 'octocat') } }), e, { fetchImpl, socketPair: () => [null, socket], waitUntil: (p) => (job = p) });
    on.message({ data: JSON.stringify({ type: 'task', task: 'a dashboard of my pods', history: [], files: [], ai: {}, genui: true }) });
    await job;
    return system;
  };
  test('with a computer connected, and not without one', async () => {
    expect(await instructions({ upstash: {} })).toContain('fleet_computers_pod_list');
    expect(await instructions({})).not.toContain('fleet_computers_pod_list');
  });
});
