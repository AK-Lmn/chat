// The composer is one row (+, text, send), has no mode picker, and Explain mode opens an animated modal on press (docs/adr/0001).
import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const app = read('web/src/App.jsx');
const tip = read('web/src/Tip.jsx');
const css = read('web/src/app.css');
const built = read('src/app.generated.js'); // what / really serves

test('the page always sends ask: the Jev router decides, there is no mode picker', () => {
  expect(app).toContain("const mode = 'ask';");
  expect(app).not.toContain('SegmentedControl');
  expect(app).not.toMatch(/chat_mode\b/);
});

test('every extra control lives in the + menu: rows with a live demo, and a fixed icon footer; Voice talk sits with the counters', () => {
  expect(app).toContain('<Demo kind="attach" />');
  // Dictate, Computers and AI model are the fixed footer; the Tip still explains all five with its scenes.
  expect(app).toContain('footer={<PlusFooter');
  for (const kind of ['dictate', 'talk', 'attach', 'computers', 'model']) expect(app).toContain(`{kind: '${kind}'`);
  expect(app).toContain("label: 'Connectors'");
});

test('the + menu header shows what is left today from the same counters the gates use', () => {
  const plus = readFileSync(new URL('../web/src/PlusMenu.jsx', import.meta.url), 'utf8');
  expect(app).toContain('header={<PlusHeader');
  expect(plus).toContain("fetch('/settings/data'");
  for (const key of ['tasks', 'pictures', 'talk', 'computer']) expect(plus).toContain(`key: '${key}'`);
  expect(plus).not.toContain('Wolf');
});

test('the text area keeps the pill colour and + , text, send share one 32px row', () => {
  expect(css).toContain('.one-row .astryx-chat-composer-input');
  expect(css).toContain('background: transparent !important');
  expect(css).toContain('min-height:32px');
});

test('a press in Explain mode opens the animated modal, and so does press-and-hold', () => {
  expect(tip).toContain('onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); open(); }}');
  expect(tip).toContain('HOLD_MS');
  expect(tip).toContain('@keyframes peekGrow');
  expect(tip).toContain('<Demo kind={scene} />');
});

test('the Explain button itself still works while Explain mode is on', () => {
  expect(app).toContain('<Tip passThrough keys={KEYS.explain} text="Explain mode');
});

test('what / serves includes the modal', () => {
  expect(built).toContain('peekGrow');
});

test('the placeholder fits one line on a 320px phone (17 characters or fewer)', () => {
  // The placeholder follows the answer mode (docs/adr/0002): every one of them must fit.
  const m = read('web/src/Modes.jsx').match(/PLACEHOLDER = \{([^}]+)\}/)[1];
  const all = [...m.matchAll(/'([^']+)'/g)].map((x) => x[1]);
  expect(all.length).toBe(3);
  for (const p of all) expect([...p].length).toBeLessThanOrEqual(17);
});

test('the computers dialog lets the Fleet auto button wrap and keeps Connect and Get key on one row', () => {
  const pickers = read('web/src/Pickers.jsx');
  expect(pickers).toContain('computers-fleet-row');
  expect(css).toContain('.computers-fleet-text{flex:1 1 160px;min-width:0}');
  expect(pickers.indexOf("'Connecting…' : 'Connect'")).toBeLessThan(pickers.indexOf('label="Get key"'));
});

test('the placeholder shares the text line, so the text is level with the + and send', () => {
  expect(css).toContain('.one-row .astryx-chat-composer-input > div:first-child:not(:only-child){top:0!important;bottom:0!important;margin-block:auto;height:22px}');
  expect(css).toContain('.one-row > div > div:nth-child(2){align-self:stretch}');
  expect(css).toContain('.one-row > div > div:nth-child(2) > .astryx-chat-composer-input{flex:1 1 auto}');
  expect(css).toContain('.one-row .astryx-chat-composer-input{position:relative}');
});

test('the usage rows stack in a column on desktop, so the + menu is not as wide as the composer', () => {
  const plus = readFileSync(new URL('../web/src/PlusMenu.jsx', import.meta.url), 'utf8');
  // 100%-wide rows in a wrapping flex row are measured side by side, which made the popover about 790px wide.
  expect(plus).toContain("{display: 'flex', flexDirection: 'column'}");
});

test('the footer label presses its tool too, not only the icon', () => {
  const plus = readFileSync(new URL('../web/src/PlusMenu.jsx', import.meta.url), 'utf8');
  expect(plus).toContain("onClick={(e) => { if (!e.target.closest('button')) onClick(); }}");
});

test('the tooltip draws its own dark keycaps: the theme Kbd is light text and the bubble is light in every theme', () => {
  expect(tip).not.toContain('@astryxdesign/core/Kbd');
  expect(tip).toContain('<TipKeys keys={keys} />');
  expect(tip).toMatch(/background: '#eee', color: '#111'/);
});
