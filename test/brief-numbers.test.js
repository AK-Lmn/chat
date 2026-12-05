import { test, expect } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// docs/brief.json is written by bench/brief.mjs and read as the product brief numbers. The "how" row is the count of
// test files; it must match the repo now, not a count from an earlier run.
const root = join(import.meta.dir, '..');
const brief = JSON.parse(readFileSync(join(root, 'docs/brief.json'), 'utf8'));
const testFiles = readdirSync(join(root, 'test')).filter((f) => f.endsWith('.test.js')).length;

test('the brief test-file count matches the test directory', () => {
  expect(brief.how.unit).toBe('test files');
  expect(brief.how.value).toBe(testFiles);
});

test('every brief row carries a numeric value, unit and source', () => {
  for (const k of ['what', 'who', 'why', 'how', 'where', 'when']) {
    expect(typeof brief[k].value).toBe('number');
    expect(Number.isFinite(brief[k].value)).toBe(true);
    expect(typeof brief[k].unit).toBe('string');
    expect(typeof brief[k].source).toBe('string');
  }
});

test('visitor rows are dated by when the analytics file was read, not when the brief was generated', () => {
  const analytics = JSON.parse(readFileSync(join(root, 'docs/analytics-30d.json'), 'utf8'));
  for (const k of ['what', 'who', 'why', 'where', 'when']) {
    expect(brief[k].source).toBe('docs/analytics-30d.json');
    expect(brief[k].measuredAt).toBe(analytics.readOn);
  }
});
