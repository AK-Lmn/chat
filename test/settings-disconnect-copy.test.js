import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// Regression test for #852: disconnecting GitHub used to say
// "Chat no longer has your Linear key." because both connectors shared one
// hard-coded string. Each connector must now show its own message.
const settings = readFileSync(new URL('../web/src/Settings.jsx', import.meta.url), 'utf8');

function disconnectMessages() {
  const block = settings.match(/DISCONNECT_MSG\s*=\s*\{([\s\S]*?)\n\s*\};/);
  expect(block).not.toBeNull();
  const entries = {};
  for (const match of block[1].matchAll(/(\w+)\s*:\s*(['"`])(.*?)\2/gs)) {
    entries[match[1]] = match[3];
  }
  return entries;
}

test('disconnect copy is keyed per connector, not one shared string', () => {
  const messages = disconnectMessages();
  expect(Object.keys(messages).sort()).toEqual(['github', 'linear']);
  expect(messages.github).not.toBe(messages.linear);
  expect(messages.github).toContain('GitHub');
  expect(messages.github).not.toContain('Linear key');
  expect(messages.linear).toContain('Linear');
});

test('the delete branch looks the message up by connector id', () => {
  expect(settings).toContain('DISCONNECT_MSG[body.id]');
  // The old shared copy must not come back.
  expect(settings).not.toContain('Deleted. Chat no longer has your Linear key.');
});

test('each Disconnect button sends its own connector id', () => {
  expect(settings).toContain("onClick={() => post({id: 'github', delete: true})}");
  expect(settings).toContain("onClick={() => post({id: 'linear', delete: true})}");
  expect(settings).toContain('label="Disconnect GitHub"');
  expect(settings).toContain('label="Disconnect Linear"');
});
