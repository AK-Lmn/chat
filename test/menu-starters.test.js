// The + menu chips Website, Search and Maps put a starter sentence in the composer. One more word must be enough for the
// finished sentence to go to the right place, and the cursor must sit after the starter text.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { STARTERS } from '../web/src/plus-starters.js';
import { caretToEnd } from '../web/src/Modes.jsx';
import { parseConnectorCommand } from '../web/src/connector-commands.js';
import { parseVoiceCommand } from '../web/src/voice-commands.js';
import { asksToBuild } from '../src/prompt.js';
import { BUILD } from '../src/answer.js';
import { wantsLookup } from '../src/lookup.js';

const menu = readFileSync(new URL('../web/src/PlusMenu.jsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');

test('the chips fill the composer with the starters, not with their own copies', () => {
  expect(menu).toContain('onAsk(STARTERS.website)');
  expect(menu).toContain('onAsk(STARTERS.search)');
  expect(menu).toContain('onAsk(STARTERS.maps)');
  expect(menu).toContain('onAsk(STARTERS.weather)');
  for (const s of Object.values(STARTERS)) expect(s.endsWith(' ')).toBe(true);
});

test('Search: the starter and one word runs the web search connector', () => {
  expect(parseConnectorCommand(STARTERS.search.trim())).toBeNull();
  expect(parseConnectorCommand(STARTERS.search + 'Bled')).toMatchObject({ id: 'search', live: true, args: { cmd: 'web-search', query: 'Bled' } });
});

test('Maps: the starter and one word runs the maps connector', () => {
  expect(parseConnectorCommand(STARTERS.maps.trim())).toBeNull();
  expect(parseConnectorCommand(STARTERS.maps + 'Bled')).toMatchObject({ id: 'maps', live: true, args: { cmd: 'find-place', query: 'Bled' } });
  expect(STARTERS.maps).not.toMatch(/here/i);
});

test('Weather: the starter and one word runs the weather connector', () => {
  expect(parseConnectorCommand(STARTERS.weather.trim())).toBeNull();
  expect(parseConnectorCommand(STARTERS.weather + 'Bled')).toMatchObject({ id: 'weather', live: true, args: { cmd: 'forecast', place: 'Bled' } });
});

test('Website: the starter and one word is a build, not a connector, a voice command or a web lookup', () => {
  const said = STARTERS.website + 'coffee';
  expect(asksToBuild(said)).toBe(true);
  expect(BUILD.test(said)).toBe(true);
  expect(wantsLookup(said, { building: asksToBuild(said) })).toBe(false);
  expect(parseConnectorCommand(said)).toBeNull();
  expect(parseVoiceCommand(said)).toBeNull();
});

test('the cursor goes after the starter text, in a textarea and in a contenteditable', () => {
  const ta = { value: STARTERS.search, setSelectionRange(a, b) { this.at = [a, b]; } };
  caretToEnd(ta);
  expect(ta.at).toEqual([STARTERS.search.length, STARTERS.search.length]);
  const calls = [];
  const range = { selectNodeContents: (n) => calls.push(['select', n]), collapse: (toStart) => calls.push(['collapse', toStart]) };
  const sel = { removeAllRanges: () => calls.push(['clear']), addRange: (r) => calls.push(['add', r === range]) };
  const el = {};
  caretToEnd(el, { getSelection: () => sel, createRange: () => range });
  expect(calls).toEqual([['select', el], ['collapse', false], ['clear'], ['add', true]]);
  expect(app).toContain('setValue(t); focusComposerEnd();');
});
