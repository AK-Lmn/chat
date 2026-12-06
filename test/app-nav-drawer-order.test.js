// The phone chat drawer's state must be declared before the chat runner is built at render time. The runner takes
// setNavOpen as a value, so a later const would throw "Cannot access before initialization" and leave the page blank.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');

test('the drawer state is declared before the chat runner takes setNavOpen', () => {
  const declared = app.indexOf('const [navOpen, setNavOpen] = useState(false)');
  const runner = app.indexOf('runnerRef.current ||= createChatRunner({');
  expect(declared).toBeGreaterThan(-1);
  expect(runner).toBeGreaterThan(-1);
  expect(declared).toBeLessThan(runner);
});

test('the drawer state is declared once inside App', () => {
  expect(app.split('const [navOpen, setNavOpen] = useState(false)').length - 1).toBe(1);
});
