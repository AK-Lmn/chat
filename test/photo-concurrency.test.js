import { describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { takePhotoSlot, PHOTOS_PER_LOGIN } from '../src/photo.js';

function createAsyncD1(sqlite) {
  return {
    prepare(sql) {
      const stmt = sqlite.query(sql);
      return {
        bind(...args) {
          return {
            _stmt: stmt,
            _args: args,
            async run() {
              await new Promise((r) => setTimeout(r, 1));
              const info = stmt.run(...args);
              return { meta: { changes: info.changes } };
            },
            async all() {
              await new Promise((r) => setTimeout(r, 1));
              return { results: stmt.all(...args) };
            },
          };
        },
      };
    },
    async batch(stmts) {
      await new Promise((r) => setTimeout(r, 1));
      return stmts.map((s) => ({ results: s._stmt.all(...s._args) }));
    },
  };
}

describe('photo concurrency', () => {
  test('only PHOTOS_PER_LOGIN draws are admitted in parallel', async () => {
    const sqlite = new Database(':memory:');
    sqlite.exec(readFileSync('schema.sql', 'utf8'));
    const env = { DB: createAsyncD1(sqlite) };

    const results = await Promise.all(
      Array.from({ length: 15 }, () => takePhotoSlot(env, 'alice', '2026-04-10'))
    );
    expect(results.filter(Boolean).length).toBe(PHOTOS_PER_LOGIN);
    expect(results.filter((r) => !r).length).toBe(15 - PHOTOS_PER_LOGIN);
  });
});
