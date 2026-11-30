import { describe, expect, it } from 'bun:test';
import catalog from '../plugins/catalog.json';
import { CONNECTORS, SOON_CONNECTORS, connectorReply, parseConnectorCommand, runLiveConnector } from '../web/src/connector-commands.js';

describe('connector commands', () => {
  it('every connector in the catalog answers its own voice phrases', () => {
    expect(CONNECTORS.map((p) => p.id).sort()).toEqual(['commerce', 'github', 'google-drive', 'linear', 'maps', 'notion', 'search', 'slack', 'weather']);
    for (const p of CONNECTORS) for (const v of p.voice) expect(parseConnectorCommand(v)?.id).toBe(p.id);
  });

  it('GitHub, Linear, web search and maps are live; Slack, Drive and Notion are not connected yet', () => {
    expect(SOON_CONNECTORS.map((p) => p.id).sort()).toEqual(['commerce', 'google-drive', 'notion', 'slack']);
    for (const id of ['github', 'linear', 'search', 'maps', 'weather']) expect(catalog.plugins.find((p) => p.id === id).status).toBe('ready');
    expect(parseConnectorCommand('my issues')).toMatchObject({ id: 'linear', live: true, args: { cmd: 'my-issues' } });
    expect(parseConnectorCommand('search the web for Cheap Flights')).toMatchObject({ id: 'search', live: true, args: { cmd: 'web-search', query: 'Cheap Flights' } });
    expect(parseConnectorCommand('directions from Ljubljana to Bled by bike')).toMatchObject({ id: 'maps', live: true, args: { cmd: 'directions', profile: 'bike' } });
    expect(parseConnectorCommand('open pr flisk-sh/chat#565')).toMatchObject({ id: 'github', live: true, args: { cmd: 'get-pr', number: 565, repo: 'flisk-sh/chat' } });
    expect(parseConnectorCommand('post Deploy v1.2.0! to slack #releases')).toEqual({ id: 'slack', title: 'Slack', live: false, action: 'post-message', args: { cmd: 'post-message', channel: 'releases', message: 'Deploy v1.2.0!' } });
    expect(parseConnectorCommand('please save to notion.')).toMatchObject({ id: 'notion', live: false });
    expect(parseConnectorCommand('search drive for Q4 Goals')).toMatchObject({ id: 'google-drive', live: false });
  });

  it('leaves ordinary requests to the model', () => {
    for (const t of ['how do I post to slack', 'build me a slack clone', 'my issues with css grid are', 'mystery novel ideas', 'open my drawer', 'search for cheap flights', 'directions please', 'what is the weather like', 'weather app ideas', ''])
      expect(parseConnectorCommand(t)).toBeNull();
  });

  it('Thor commerce is read only and not connected yet: its commands never run on the server', () => {
    expect(parseConnectorCommand('show shop products')).toMatchObject({ id: 'commerce', live: false, action: 'products' });
    expect(parseConnectorCommand('open product p-1')).toMatchObject({ id: 'commerce', live: false, action: 'get-product', args: { handle: 'p-1' } });
    expect(connectorReply(parseConnectorCommand('list shop collections'))).toContain('not connected');
    for (const t of ['add product p-1 to cart', 'pay for my cart', 'order product p-1']) expect(parseConnectorCommand(t)).toBeNull();
  });

  it('the coming-soon reply says nothing was sent', () => {
    expect(connectorReply({ title: 'Slack' })).toContain('Slack is not connected');
    expect(connectorReply({ title: 'Slack' })).toContain('nothing was sent');
  });

  it('runLiveConnector posts the parsed request to /api/connector and returns the markdown', async () => {
    let seen;
    const fetchImpl = async (url, init) => { seen = { url, method: init.method, body: JSON.parse(init.body) }; return Response.json({ ok: true, text: '**Hi**' }); };
    const c = parseConnectorCommand('search the web for Bled');
    expect(await runLiveConnector(c, fetchImpl)).toEqual({ ok: true, text: '**Hi**' });
    expect(seen).toEqual({ url: '/api/connector', method: 'POST', body: { id: 'search', cmd: 'web-search', query: 'Bled' } });
  });

  it('runLiveConnector always answers, also when the server or the network fails', async () => {
    const c = parseConnectorCommand('my issues');
    expect((await runLiveConnector(c, async () => new Response('x', { status: 500 }))).text).toContain('Try again');
    expect((await runLiveConnector(c, async () => new Response('{}', { status: 401 }))).text).toContain('Reload');
    expect((await runLiveConnector(c, async () => Response.json({ error: 'connector limit for today' }, { status: 429 }))).text).toContain('tomorrow');
    expect((await runLiveConnector(c, async () => { throw new Error('offline'); })).ok).toBe(false);
  });

  it('chat checks connectors before sending a task to the model', async () => {
    const app = await Bun.file(new URL('../web/src/App.jsx', import.meta.url)).text();
    expect(app).toContain('toConnector(task)');
    expect(app).toContain('toConnector(text)');
  });

  it('the prompt names the connectors chat answers itself and the ones that are not connected', async () => {
    const prompt = await Bun.file(new URL('../src/prompt.js', import.meta.url)).text();
    expect(prompt).toContain('Chat is not connected to Slack, Google Drive or Notion');
    expect(prompt).toContain('GitHub, Linear, web search and maps');
  });
});
