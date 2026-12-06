import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { applySchema, declared } from '../scripts/apply-schema.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const sql = read('schema.sql');
const run = (names) => {
  const calls = [];
  applySchema({ sql, log: () => {}, wrangler: (args) => { calls.push(args[0]); return JSON.stringify([{ results: names.map((name) => ({ name })) }]); } });
  return calls;
};

test('a database with everything in schema.sql is only read', () => {
  expect(run(declared(sql))).toEqual(['--command']);
});

test('a missing table gets the schema applied', () => {
  expect(run(declared(sql).filter((n) => n !== 'limits'))).toEqual(['--command', '--file']);
});

test('every CREATE statement in schema.sql is found and safe to re-run', () => {
  const creates = sql.replace(/--.*$/gm, '').match(/\bCREATE\b/gi);
  expect(declared(sql)).toHaveLength(creates.length);
  expect(declared(sql)).toContain('limits');
});

test('the deploy workflow applies the schema before the Worker, without blocking the deploy', () => {
  const yml = read('.github/workflows/deploy.yml');
  expect(yml.indexOf('bun scripts/apply-schema.mjs ||')).toBeGreaterThan(0);
  expect(yml.indexOf('bun scripts/apply-schema.mjs')).toBeLessThan(yml.indexOf('wrangler@4 deploy'));
});
