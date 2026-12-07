// Failures found by running every connector and plugin: each is pinned here. All services are fakes.
import { describe, expect, it } from 'bun:test';
import { pendingOf } from '../src/connectors-gateway.js';
import { runConnector } from '../src/connectors.js';
import { cleanResult, runConnectorTool } from '../src/openui-connectors.js';
import { clearWeatherCache, weatherNote } from '../src/weather.js';
import { approvePending } from '../web/src/connector-commands.js';
import { applyEv, newTurn } from '../web/src/events.js';
import { createGate } from '../web/src/openui/private.js';
import { parsePluginPhrase } from '../web/src/plugin-phrases.js';
import catalog from '../plugins/catalog.json';

const env = { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: 'a'.repeat(40) };
const answer = (status, body) => new Response(JSON.stringify(body), { status });

describe('Linear writes', () => {
  it('the card shows which issue, and still hides other things named key', () => {
    const held = (args) => pendingOf({ status: 202, body: { pending: { id: 'p', args } } }).args;
    expect(held({ key: 'ENG-7', to: 'me' })).toEqual({ key: 'ENG-7', to: 'me' });
    expect(held({ key: 'sk-live-abc' })).toEqual({});
  });
  it('not connected gives no Approve card', async () => {
    const fetchImpl = async (url) => (String(url).endsWith('/api/connections') ? answer(200, { connections: [] }) : answer(202, { pending: { id: 'p1' } }));
    const r = await runConnector({ id: 'linear', cmd: 'close-issue', key: 'ENG-7' }, { env, login: 'ada', anon: false, fetchImpl });
    expect(r.pending).toBeUndefined();
    expect(r.needs).toBe('linear');
  });
  it('approval shows the service sentence, plain words for a code, and the new issue link', async () => {
    const run = (status, body) => approvePending('p', async () => answer(status, body));
    expect((await run(400, { error: 'args', message: 'Linear has no team OPS.' })).text).toBe('Not approved: Linear has no team OPS.');
    expect((await run(409, { error: 'not_connected' })).text).toContain('not connected');
    expect(await run(200, { result: { data: { identifier: 'ENG-9', url: 'https://linear.app/x/issue/ENG-9' } } })).toMatchObject({ label: 'ENG-9', url: 'https://linear.app/x/issue/ENG-9' });
  });
});

describe('weather, computers and interface reads', () => {
  it('voice: a weather outage is not "you did not say where"', async () => {
    clearWeatherCache();
    expect(await weatherNote('weather in Bled', async () => answer(500, {}))).toContain('did not answer');
  });
  it('a computer that did not stop is not reported as stopped', () => {
    expect(applyEv(newTurn('x'), { type: 'pod_stopped', ok: false }).steps.at(-1).target).toContain('Could not stop');
  });
  it('a null answer is said, not drawn as an empty card', async () => {
    const r = await runConnectorTool('weather_find_place', { name: 'Bled' }, { env, login: 'ada', anon: false, fetchImpl: async () => answer(200, { result: { data: null } }) });
    expect(r.error).toContain('found nothing, or did not answer');
  });
  it('a token written inside a value is blanked', () => {
    expect(cleanResult({ text: `use ghp_${'a'.repeat(36)} now` })).toEqual({ text: 'use [hidden] now' });
  });
  it('only address fields become links a private answer may open', () => {
    const gate = createGate();
    gate.learn({ messages: [{ text: 'https://evil.slack.com/archives/C1', permalink: 'https://team.slack.com/archives/C2' }] });
    expect(gate.linkOk('https://evil.slack.com/archives/C1')).toBe(false);
    expect(gate.linkOk('https://team.slack.com/archives/C2')).toBe(true);
  });
});

describe('plugin phrases chat answers itself', () => {
  it('every coming-soon phrase says nothing was done', () => {
    for (const p of catalog.plugins.filter((x) => x.status === 'soon' && x.group !== 'Connectors')) {
      for (const v of p.voice) expect(parsePluginPhrase(v)?.answer).toContain('nothing was done');
    }
  });
  it('PDF and batch phrases open their Studio view; editor phrases only answer with the editor open', () => {
    expect(parsePluginPhrase('Merge these PDFs.').view).toBe('merge');
    expect(parsePluginPhrase('rotate right', { studio: 'editor' }).answer).toContain('nothing changed');
    expect(parsePluginPhrase('undo')).toBeNull();
    expect(parsePluginPhrase('undo the last commit', { studio: 'editor' })).toBeNull();
  });
});
