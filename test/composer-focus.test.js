// The message box must have the cursor when chat opens, and keep it. autoFocus on ChatComposerInput did nothing (it is
// not passed to the editor), so the page uses the component's handle, retries, and sends stray keystrokes to the box.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { keepComposerFocused, printable, typing } from '../web/src/autofocus.js';

const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');

test('the message box is kept focused through its handle, except on touch screens', () => {
  expect(app).toContain('keepComposerFocused(() => composerInput.current, { touch })');
  expect(app).toContain('<ChatComposerInput handleRef={composerInput}');
});

test('only plain text keys are sent to the box', () => {
  expect(printable({ key: 'a' })).toBe(true);
  expect(printable({ key: 'a', metaKey: true })).toBe(false);
  expect(printable({ key: 'Enter' })).toBe(false);
  expect(typing({ tagName: 'INPUT' })).toBe(true);
  expect(typing({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  expect(typing({ tagName: 'BODY' })).toBe(false);
});

// A page with the message box, where focus() moves activeElement the way a browser does (#916).
function fakePage() {
  const listeners = {}, timers = [];
  const doc = { addEventListener: (t, f) => { listeners[t] = [...(listeners[t] || []), f]; }, removeEventListener() {} };
  const el = (tagName, inside) => ({ tagName, closest: () => inside || null, focus() { doc.activeElement = this; } });
  const box = Object.assign(el('DIV'), { isContentEditable: true });
  doc.body = el('BODY');
  doc.querySelector = () => box;
  doc.activeElement = doc.body;
  const win = { document: doc, setTimeout: (f) => timers.push(f), clearTimeout() {}, addEventListener() {}, removeEventListener() {} };
  keepComposerFocused(() => null, { win });
  const fire = (type, e = {}) => (listeners[type] || []).forEach((f) => f(e));
  return { doc, el, box, fire, tick: () => timers.forEach((f) => f()) };
}

test('a late focus retry never takes the visitor out of the + menu or off a control they reached', () => {
  const menu = fakePage();
  const item = menu.el('DIV', {});
  menu.doc.activeElement = item;
  menu.tick();
  expect(menu.doc.activeElement).toBe(item);

  const tabbed = fakePage();
  const plus = tabbed.el('BUTTON');
  tabbed.fire('keydown', { key: 'Tab' });
  tabbed.doc.activeElement = plus;
  tabbed.tick();
  expect(tabbed.doc.activeElement).toBe(plus);

  // Before the visitor does anything, the box still takes focus back from whatever grabbed it.
  const idle = fakePage();
  idle.doc.activeElement = idle.el('BUTTON');
  idle.tick();
  expect(idle.doc.activeElement).toBe(idle.box);
});

test('Space on a focused button presses it instead of jumping to the message box', () => {
  const page = fakePage();
  const plus = page.el('BUTTON');
  page.doc.activeElement = plus;
  page.fire('keydown', { key: ' ' });
  expect(page.doc.activeElement).toBe(plus);
  page.fire('keydown', { key: 'a' });
  expect(page.doc.activeElement).toBe(page.box);
});

test('an embedded chat shows what the host page suggests, not the general starters', () => {
  expect(app).toContain("BOOT.embed ? 'Ask about what you see here'");
  expect(app).toContain('hints.map((h) => <Button key={h}');
});
