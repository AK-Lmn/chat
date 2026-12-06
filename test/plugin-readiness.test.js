import { expect, test } from 'bun:test';
import catalog from '../plugins/catalog.json';
import { countPlugins, pluginStatus } from '../web/src/plugin-status.js';

test('the guest count keeps account connectors out of ready and coming soon', () => {
  expect(countPlugins(catalog.plugins)).toEqual({ready: 27, account: 2, soon: 25});
  const connectors = catalog.plugins.filter((plugin) => plugin.group === 'Connectors');
  expect(countPlugins(connectors)).toEqual({ready: 3, account: 2, soon: 4});
  expect(pluginStatus(connectors.find((plugin) => plugin.id === 'github'))).toBe('account');
  expect(pluginStatus(connectors.find((plugin) => plugin.id === 'linear'))).toBe('account');
  expect(pluginStatus(connectors.find((plugin) => plugin.id === 'weather'))).toBe('ready');
});
