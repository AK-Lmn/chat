import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';

const settings = readFileSync(new URL('../web/src/Settings.jsx', import.meta.url), 'utf8');

test('Settings names the dialog with its h2 and gives the active pane an h3', () => {
  expect(settings.split('\n').find((line) => line.trimStart().startsWith('<Dialog '))).toContain('aria-labelledby="settings-title"');
  expect(settings).toContain('<Heading level={2} id="settings-title">Settings</Heading>');
  expect(settings).toContain('<Heading level={3} id="settings-pane-title">{title}</Heading>');
  expect(settings).not.toContain('<main className="settings-pane"');
});
