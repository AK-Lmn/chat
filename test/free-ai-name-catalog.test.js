// The live inference catalog names the free model "Flisk Wolf"; the page must show "The free AI" (#657), whatever the catalog says.
import {test, expect} from 'bun:test';
import {cleanModels, FREE_NAME} from '../src/page.js';

test('the free model from the real catalog is shown as the free AI, its id unchanged', () => {
  const got = cleanModels([{id: 'flisk-wolf-chat', name: 'Flisk Wolf', provider: 'flisk', providerName: 'Flisk', key: '', model: 'flisk-wolf-chat'}]);
  expect(got[0].name).toBe(FREE_NAME);
  expect(got[0].id).toBe('flisk-wolf-chat');
  expect(got[0].free).toBe(true);
});

test('other model names are left as they are', () => {
  const got = cleanModels([{id: 'flisk-wolf-chat', name: 'Flisk Wolf', key: ''}, {id: 'c', name: 'Claude Sonnet 5.5', key: 'anthropic'}]);
  expect(got.find((m) => m.id === 'c').name).toBe('Claude Sonnet 5.5');
});

test('a paid model whose name happens to contain wolf is not renamed', () => {
  const got = cleanModels([{id: 'flisk-wolf-chat', name: 'Flisk Wolf', key: ''}, {id: 'w', name: 'Wolf Pro', key: 'anthropic'}]);
  expect(got.find((m) => m.id === 'w').name).toBe('Wolf Pro');
});
