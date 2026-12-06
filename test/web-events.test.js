import { test, expect } from 'bun:test';
import { applyEv, newTurn, nextSteps, shownText, resetText, linkQuestion } from '../web/src/events.js';

const feed = (...evs) => evs.reduce(applyEv, newTurn('make a shop'));

test('site progress names each layout and falls back for unknown layouts', () => {
  for (const [layout, label] of [
    ['landing', 'Drawing a landing page'],
    ['portfolio', 'Drawing a portfolio page'],
    ['menu', 'Drawing a menu page'],
    ['event', 'Drawing an event page'],
    ['prices', 'Drawing a pricing page'],
    ['constructor', 'Drawing a page'],
  ]) {
    const turn = feed({ type: 'site', layout, title: 'Example' });
    expect(turn.steps[0].target).toBe(label + ': Example');
  }
});

test('a build stream becomes ordered steps, a live link and a final answer', () => {
  const t = feed(
    { type: 'pod_starting' }, { type: 'pod_started', provider: 'upstash' },
    { type: 'run', command: 'flisk up' }, { type: 'write', path: 'api/server.js', bytes: 1234 },
    { type: 'share', port: 3000 }, { type: 'output', stdout: 'ok\n', exitCode: 0, live: 'https://x-3000.preview.box.upstash.com' },
    { type: 'pod_kept', days: 7 }, { type: 'delta', text: 'Both ' }, { type: 'delta', text: 'URLs answer' }, { type: 'answer', text: 'Done.' },
  );
  expect(t.steps.map((s) => s.name)).toEqual(['computer', 'run', 'write', 'share', 'computer']);
  expect(t.steps[1].node).toBe('upstash');
  expect(t.steps[2].target).toBe('api/server.js (1,234 characters)');
  expect(t.link).toBe('https://x-3000.preview.box.upstash.com');
  expect(t.kept.days).toBe(7);
  expect(t.steps[4].target).toContain('deleted after 7 days');
  expect(shownText(t)).toBe('Done.');
});

test('a retry drops the half-written text, and a repeated note shows once', () => {
  const t = feed({ type: 'delta', text: 'half' }, { type: 'retry' }, { type: 'note', text: 'a' }, { type: 'note', text: 'a' });
  expect(t.text).toBe('');
  expect(t.steps.length).toBe(1);
});

test('errors keep their kind, and a failed output is flagged', () => {
  const t = feed({ type: 'output', stderr: 'boom', exitCode: 1 }, { type: 'error', error: 'bad key', kind: 'key' });
  expect(t.outs[0]).toEqual({ text: 'boom', bad: true, exitCode: 1 });
  expect(t.error).toEqual({ message: 'bad key', kind: 'key' });
  expect(feed({ type: 'unknown-future-event' }).steps.length).toBe(0);
});

test('a silent command failure shows its exit code', () => {
  const t = feed({ type: 'output', exitCode: 1, stdout: '', stderr: '' });
  expect(t.outs).toEqual([{ text: 'Exit code 1 (no output)', bad: true, exitCode: 1 }]);
});

test('a silent command success adds no output', () => {
  expect(feed({ type: 'output', exitCode: 0, stdout: '', stderr: '' }).outs).toEqual([]);
});

test('stderr from a successful command remains normal output', () => {
  expect(feed({ type: 'output', exitCode: 0, stderr: 'warning\n' }).outs)
    .toEqual([{ text: 'warning', bad: false, exitCode: 0 }]);
});

test('the recovery choices match the live page, and the free model never offers its own key', () => {
  expect(nextSteps('key', false)).toEqual(['setup-key', 'wolf']);
  expect(nextSteps('limit', false)).toEqual(['wolf', 'change-provider']);
  expect(nextSteps('busy', false)).toEqual(['retry', 'openrouter', 'discord']);
  expect(nextSteps('key', true)).toEqual(['retry', 'change-model']);
});

test('needcomputer and browser answers are remembered for the caller', () => {
  const t = feed({ type: 'needcomputer' }, { type: 'browseranswer', text: 'x' });
  expect(t.needPod).toBe(true);
  expect(t.browser.text).toBe('x');
});

test('resetText turns milliseconds into human-readable duration (#360)', () => {
  expect(resetText(79200000)).toBe('about 22 hours');
  expect(resetText(79959898)).toBe('about 22 hours 13 minutes');
  expect(resetText(3600000)).toBe('about 1 hour');
  expect(resetText(5400000)).toBe('about 1 hour 30 minutes');
  expect(resetText(7200000)).toBe('about 2 hours');
  expect(resetText(90000)).toBe('about 2 minutes');
  expect(resetText(60000)).toBe('about 1 minute');
  expect(resetText(30000)).toBe('less than a minute');
  expect(resetText(0)).toBe('');
  expect(resetText(null)).toBe('');
  expect(resetText(undefined)).toBe('');
  expect(resetText(-500)).toBe('');
});

test('LimitCard formats resetsIn and ensures full stop after error (#360)', async () => {
  const src = await Bun.file(new URL('../web/src/App.jsx', import.meta.url)).text();
  expect(src).not.toContain("'It resets in ' + info.resetsIn");
  expect(src).toContain('resetText(info.resetsIn)');
});

test('a ?q= link puts the question in the box and drops mode and q from the address', async () => {
  expect(linkQuestion('?mode=search&q=coffee')).toEqual({ q: 'coffee', rest: '', found: true, submit: false });
  expect(linkQuestion('?voice=1&q=a%0Bb&mode=search')).toEqual({ q: 'a b', rest: 'voice=1', found: true, submit: false });
  expect(linkQuestion('?q=' + 'x'.repeat(3000)).q.length).toBe(2000);
  expect(linkQuestion('?q=%20%20').q.trim()).toBe('');
  expect(linkQuestion('?voice=1')).toEqual({ q: '', rest: 'voice=1', found: false, submit: false });
  expect(linkQuestion('')).toEqual({ q: '', rest: '', found: false, submit: false });
  expect(linkQuestion('?q=hi&submit=1')).toEqual({ q: 'hi', rest: '', found: true, submit: true });
  expect(linkQuestion('?q=test?submit=true').submit).toBe(false);   // a second ? is part of the question, not a flag
  const src = await Bun.file(new URL('../web/src/App.jsx', import.meta.url)).text();
  expect(src).toContain('linkQuestion(location.search)');
  expect(src).toContain('if (q.trim()) setValue(q);');
  expect(src).toContain('BOOT.autoSubmit');
});
