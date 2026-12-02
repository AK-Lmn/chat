// The plugin catalog: 54 plugins, each either ready or coming soon, so the picker never offers something that is not there.
import { describe, expect, test } from 'bun:test';
import catalog from '../plugins/catalog.json';
import { countPlugins, pluginStatus } from '../web/src/plugin-status.js';

const list = catalog.plugins;
describe('plugin catalog', () => {
  test('has 54 plugins with unique ids', () => {
    expect(list).toHaveLength(54);
    expect(new Set(list.map((p) => p.id)).size).toBe(54);
  });
  test('every plugin has a title, a group, a status, an owner and a voice phrase', () => {
    for (const p of list) {
      expect(p.title.length).toBeGreaterThan(2);
      expect(p.group.length).toBeGreaterThan(2);
      expect(['ready', 'soon']).toContain(p.status);
      expect(['flisk', 'third-party']).toContain(p.owner);
      expect(p.voice.length).toBeGreaterThan(0);
    }
  });
  test('most plugins are in-house', () => {
    expect(list.filter((p) => p.owner === 'flisk').length).toBeGreaterThanOrEqual(40);
  });
  test('the Studio tools are ready', () => {
    for (const id of ['remove-background', 'crop', 'rotate-flip', 'adjust', 'resize', 'text', 'photo-batch', 'merge-pdf', 'shrink-pdf', 'watermark-pdf', 'social-sizes', 'meme', 'sign-pdf', 'heic', 'ocr'])
      expect(list.find((p) => p.id === 'studio.' + id).status).toBe('ready');
  });
});

describe('the Thor commerce connector in the catalog', () => {
  test('is a coming-soon connector until login can connect a store', () => {
    expect(list.find((p) => p.id === 'commerce')).toMatchObject({ title: 'Thor commerce', group: 'Connectors', status: 'soon', owner: 'flisk' });
  });
});

describe('plugin picker', () => {
  test('the + menu opens the plugin picker, which reads the catalog', async () => {
    const app = await Bun.file(new URL('../web/src/App.jsx', import.meta.url)).text();
    expect(app).toContain("label: 'Plugins'");
    expect(app).toContain('<PluginsDialog');
    const dlg = await Bun.file(new URL('../web/src/Plugins.jsx', import.meta.url)).text();
    expect(dlg).toContain('plugins/catalog.json');
  });
  test('the menu text names the real counts', async () => {
    const app = await Bun.file(new URL('../web/src/App.jsx', import.meta.url)).text();
    expect(app).toContain('countPlugins(PLUGINS)');
    expect(app).toContain('${PLUGINS.length} plugins, ${pluginReady} ready');
  });
  test('the guest count keeps account connectors out of ready and coming soon', () => {
    expect(countPlugins(list)).toEqual({ready: 34, account: 2, soon: 18});
    const connectors = list.filter((p) => p.group === 'Connectors');
    expect(countPlugins(connectors)).toEqual({ready: 3, account: 2, soon: 4});
    expect(pluginStatus(connectors.find((p) => p.id === 'github'))).toBe('account');
    expect(pluginStatus(connectors.find((p) => p.id === 'weather'))).toBe('ready');
  });
});

test('the GitHub and Linear rows of the plugins dialog offer Connect and Disconnect', () => {
  const src = require('node:fs').readFileSync(new URL('../web/src/Plugins.jsx', import.meta.url), 'utf8');
  expect(src).toContain("'Disconnect ' + p.title");
  expect(src).toContain("'Connect ' + p.title");
  expect(src).toContain("/api/connector-key");
  expect(src).toContain("/connect/linear/start");
  expect(src).toContain("/auth/start?again=1");
});
