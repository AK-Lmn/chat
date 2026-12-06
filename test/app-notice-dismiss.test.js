import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';

const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
const notice = readFileSync(new URL('../web/src/Notice.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/src/app.css', import.meta.url), 'utf8');

test('Notice renders role="status", an accessible close button, and auto-dismisses within 10s', () => {
  expect(notice).toContain('role="status"');
  expect(notice).toContain('label="Close message"');
  expect(notice).toContain('setTimeout(onClose, duration)');
  expect(notice).toContain('clearTimeout(t)');
  expect(notice).toMatch(/duration\s*=\s*8000/);
});

test('App renders Notice keyed by message, dismisses on Escape when not busy, and removes "(tap to close)"', () => {
  expect(app).toContain('<Notice key={notice}');
  expect(app).not.toContain('(tap to close)');
  expect(app).toContain('if (!notice || busy) return;');
  expect(app).toContain("e.key === 'Escape'");
  expect(app).toContain("setNotice('')");
  expect(app).toContain('KEYS.stop');
});

test('Notice CSS sits below the 56px top bar so header controls stay clickable', () => {
  const noticeRule = css.split('\n').find((line) => line.startsWith('.notice{'));
  expect(noticeRule).toBeDefined();
  expect(noticeRule).toContain('56px');
});
