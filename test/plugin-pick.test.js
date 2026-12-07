// A tap on a plugin row: every ready row does something (#908), the PDF, batch and editor tool rows open their own Studio view (#914),
// and a Flisk plugin that chat cannot run is not offered as ready (#909).
import { expect, test } from 'bun:test';
import catalog from '../plugins/catalog.json';
import { pickPlugin, studioView } from '../web/src/Plugins.jsx';
import { studioSrc } from '../web/src/Studio.jsx';
import { parsePluginPhrase } from '../web/src/plugin-phrases.js';

const row = (id) => catalog.plugins.find((p) => p.id === id);
const taps = (p) => {
  const calls = [];
  const on = Object.fromEntries(['onSay', 'onStudio', 'onIcons', 'onReadAloud', 'onAltText', 'onVoiceCommands', 'onHistorySearch', 'onSignPdf', 'onHeic', 'onOcr']
    .map((name) => [name, (arg) => calls.push([name, arg])]));
  pickPlugin(p, { ...on, onClose: () => calls.push(['onClose']) });
  return calls;
};

test('every ready row closes the dialog and does one thing', () => {
  for (const p of catalog.plugins.filter((x) => x.status === 'ready')) {
    const calls = taps(p);
    expect([p.id, calls.length, calls[0]?.[0]]).toEqual([p.id, 2, 'onClose']);
  }
});

test('a ready row without a tool of its own puts its phrase in the message box', () => {
  for (const id of ['flisk.build', 'flisk.grow', 'search', 'maps', 'weather', 'github'])
    expect(taps(row(id))[1]).toEqual(['onSay', row(id).voice[0]]);
});

test('a coming-soon row does nothing', () => {
  expect(taps(row('flisk.cli'))).toEqual([]);
});

test('each Studio row opens the view it names', () => {
  const views = { 'studio.merge-pdf': 'merge', 'studio.shrink-pdf': 'shrink', 'studio.watermark-pdf': 'mark', 'studio.photo-batch': 'photo', 
    'studio.crop': 'editor/crop', 'studio.rotate-flip': 'editor/turn', 'studio.adjust': 'editor/adjust', 'studio.resize': 'editor/size', 'studio.text': 'editor/text',
    'studio.remove-background': 'editor' };
  for (const [id, view] of Object.entries(views)) {
    expect(taps(row(id))[1]).toEqual(['onStudio', view]);
    expect(studioView(id)).toBe(view);
    expect(studioSrc('dark', view)).toBe('https://studio.flisk.si/?embed=1&mode=dark#' + view);
  }
});

test('the editor opened on a named tool still counts as the editor', () => {
  for (const studio of ['editor', 'editor/crop', 'editor/turn'])
    expect([studio, parsePluginPhrase('rotate right', { studio })?.answer]).toEqual([studio, expect.stringContaining('nothing changed')]);
  expect(parsePluginPhrase('rotate right', { studio: 'merge' })).toBeNull();
});

test('Flisk plugins that chat cannot run are coming soon', () => {
  for (const id of ['flisk.cli', 'flisk.pages', 'flisk.analytics', 'toolradar.search', 'toolradar.listing', 'flisk.citable', 'flisk.agents'])
    expect([id, row(id).status]).toEqual([id, 'soon']);
});
