// The message box must have the cursor when chat opens, and keep it. autoFocus on ChatComposerInput did nothing (it is
// not passed to the editor), so the page uses the component's handle, retries, and sends stray keystrokes to the box.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { printable, typing } from '../web/src/autofocus.js';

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

test('an embedded chat shows what the host page suggests, not the general starters', () => {
  expect(app).toContain("BOOT.embed ? 'Ask about what you see here'");
  expect(app).toContain('hints.map((h) => <Button key={h}');
});
