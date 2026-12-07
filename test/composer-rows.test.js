// The message box is always two rows: the text across the whole box, then +, the modes and send.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../web/src/app.css', import.meta.url), 'utf8');

test('the text has the first row to itself', () => {
  expect(css).toContain('.one-row > div > div:nth-child(2){grid-column:1/-1;grid-row:1;padding-inline:8px}');
});

test('+, the modes and send share the second row', () => {
  expect(css).toContain('.one-row > div > div:first-child{grid-column:1;grid-row:2;');
  expect(css).toContain('.one-row > div > div:last-child > div:first-child{grid-column:3;grid-row:2;');
  expect(css).toContain('.one-row > div > div:last-child > div:last-child{grid-column:4;grid-row:2;');
});

test('on a phone an unchosen mode shows its icon on a 44px target', () => {
  const phone = css.slice(css.indexOf('Up to 480px an unchosen mode'));
  expect(phone).toContain('@media (max-width:480px){');
  expect(phone).toContain('.astryx-segmented-control-item{min-width:44px!important;min-height:44px!important}');
  expect(phone).toContain('.astryx-segmented-control-item[aria-checked="false"] svg{display:block!important}');
});
