import { describe, expect, it } from 'bun:test';
import catalog from '../plugins/catalog.json';
import { SOON_CONNECTORS, connectorReply, parseConnectorCommand } from '../web/src/connector-commands.js';

describe('connector commands', () => {
  it('every coming-soon connector answers its own voice phrase', () => {
    expect(SOON_CONNECTORS.map((p) => p.id).sort()).toEqual(['github', 'google-drive', 'linear', 'notion', 'slack']);
    for (const p of SOON_CONNECTORS) for (const v of p.voice) expect(parseConnectorCommand(v)?.id).toBe(p.id);
  });

  it('routes Slack posts and searches through the Slack parser', () => {
    expect(parseConnectorCommand('post deploy done to slack #general')).toEqual({ id: 'slack', title: 'Slack', action: 'post-message' });
    expect(parseConnectorCommand('Search Slack for release notes')).toEqual({ id: 'slack', title: 'Slack', action: 'search-slack' });
    expect(parseConnectorCommand('please save to notion.')?.id).toBe('notion');
    expect(parseConnectorCommand('my issues')?.id).toBe('linear');
    expect(parseConnectorCommand('open ENG-12')).toEqual({ id: 'linear', title: 'Linear', action: 'get-issue' });
    expect(parseConnectorCommand('open pr 565')).toEqual({ id: 'github', title: 'GitHub', action: 'get-pr' });
    expect(parseConnectorCommand('search drive for Q4 Goals')).toEqual({ id: 'google-drive', title: 'Google Drive', action: 'search-drive' });
    expect(parseConnectorCommand('create a notion page titled v1.2.0')).toEqual({ id: 'notion', title: 'Notion', action: 'create-page' });
  });

  it('leaves ordinary requests to the model', () => {
    for (const t of ['how do I post to slack', 'build me a slack clone', 'my issues with css grid are', 'mystery novel ideas', 'open my drawer', ''])
      expect(parseConnectorCommand(t)).toBeNull();
  });

  it('Linear is not marked ready, because nothing reads Linear', () => {
    expect(catalog.plugins.find((p) => p.id === 'linear').status).toBe('soon');
  });

  it('the reply says nothing was sent', () => {
    expect(connectorReply({ title: 'Slack' })).toContain('Slack is not connected');
    expect(connectorReply({ title: 'Slack' })).toContain('nothing was sent');
  });

  it('chat checks connectors before sending a task to the model', async () => {
    const app = await Bun.file(new URL('../web/src/App.jsx', import.meta.url)).text();
    expect(app).toContain('toConnector(task)');
    expect(app).toContain('toConnector(text)');
  });

  it('the prompt tells the model the connectors are not connected', async () => {
    const prompt = await Bun.file(new URL('../src/prompt.js', import.meta.url)).text();
    expect(prompt).toContain('Chat is not connected to Slack, Linear, Google Drive or Notion');
  });
});
