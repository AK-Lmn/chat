import { describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { cleanExpired } from '../src/index.js';

function createD1(sqlite) {
  return {
    prepare(sql) {
      const stmt = sqlite.query(sql);
      return {
        bind(...args) {
          return {
            async run() {
              const info = stmt.run(...args);
              return { meta: { changes: info.changes } };
            },
            async all() {
              return { results: stmt.all(...args) };
            },
          };
        },
      };
    },
  };
}

describe('cleanExpired', () => {
  test('deletes expired sites, videos, images, and old analytics rows while keeping fresh ones', async () => {
    const sqlite = new Database(':memory:');
    sqlite.exec(readFileSync('schema.sql', 'utf8'));
    const env = { DB: createD1(sqlite) };

    const nowMs = Date.parse('2026-04-10T12:00:00.000Z');
    const daysAgo = (d) => new Date(nowMs - d * 86400_000).toISOString();

    // sites & videos: 7-day retention
    sqlite.query('INSERT INTO sites (id, login, html, created) VALUES (?, ?, ?, ?)').run('old-site', 'u1', '<p>old</p>', daysAgo(8));
    sqlite.query('INSERT INTO sites (id, login, html, created) VALUES (?, ?, ?, ?)').run('new-site', 'u1', '<p>new</p>', daysAgo(2));

    sqlite.query('INSERT INTO videos (id, part, login, title, data, created) VALUES (?, ?, ?, ?, ?, ?)').run('old-vid', 0, 'u1', 't', 'AA==', daysAgo(8));
    sqlite.query('INSERT INTO videos (id, part, login, title, data, created) VALUES (?, ?, ?, ?, ?, ?)').run('new-vid', 0, 'u1', 't', 'AA==', daysAgo(2));

    // images: 30-day retention
    sqlite.query('INSERT INTO images (id, login, type, prompt, data, created) VALUES (?, ?, ?, ?, ?, ?)').run('old-img', 'u1', 'png', 'p', 'AA==', daysAgo(31));
    sqlite.query('INSERT INTO images (id, login, type, prompt, data, created) VALUES (?, ?, ?, ?, ?, ?)').run('new-img', 'u1', 'png', 'p', 'AA==', daysAgo(10));

    // analytics: 90-day retention
    sqlite.query('INSERT INTO site_photos (day, login, n) VALUES (?, ?, ?)').run(daysAgo(91).slice(0, 10), 'u1', 1);
    sqlite.query('INSERT INTO site_photos (day, login, n) VALUES (?, ?, ?)').run(daysAgo(10).slice(0, 10), 'u1', 1);

    sqlite.query('INSERT INTO task_runs (created, who, task, ai, free, steps, errors, bad_json, empty, provider_retries, big, system, shared, copy, links, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(daysAgo(91), 'anon', 't', 'ai', 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10);
    sqlite.query('INSERT INTO task_runs (created, who, task, ai, free, steps, errors, bad_json, empty, provider_retries, big, system, shared, copy, links, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(daysAgo(10), 'anon', 't', 'ai', 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10);

    sqlite.query('INSERT INTO review_runs (created, repo, pr, auto, status) VALUES (?, ?, ?, ?, ?)').run(daysAgo(91), 'r', 1, 0, 'posted');
    sqlite.query('INSERT INTO review_runs (created, repo, pr, auto, status) VALUES (?, ?, ?, ?, ?)').run(daysAgo(10), 'r', 2, 0, 'posted');

    sqlite.query('INSERT INTO user_days (login, day) VALUES (?, ?)').run('u1', daysAgo(91).slice(0, 10));
    sqlite.query('INSERT INTO user_days (login, day) VALUES (?, ?)').run('u1', daysAgo(10).slice(0, 10));

    const res = await cleanExpired(env, nowMs, 200);
    expect(res).toEqual({
      sites: 1,
      videos: 1,
      images: 1,
      site_photos: 1,
      task_runs: 1,
      review_runs: 1,
      user_days: 1,
    });

    expect(sqlite.query('SELECT id FROM sites').all().map((r) => r.id)).toEqual(['new-site']);
    expect(sqlite.query('SELECT id FROM videos').all().map((r) => r.id)).toEqual(['new-vid']);
    expect(sqlite.query('SELECT id FROM images').all().map((r) => r.id)).toEqual(['new-img']);
    expect(sqlite.query('SELECT COUNT(*) AS c FROM site_photos').get().c).toBe(1);
    expect(sqlite.query('SELECT COUNT(*) AS c FROM task_runs').get().c).toBe(1);
    expect(sqlite.query('SELECT COUNT(*) AS c FROM review_runs').get().c).toBe(1);
    expect(sqlite.query('SELECT COUNT(*) AS c FROM user_days').get().c).toBe(1);
  });

  test('respects batchLimit', async () => {
    const sqlite = new Database(':memory:');
    sqlite.exec(readFileSync('schema.sql', 'utf8'));
    const env = { DB: createD1(sqlite) };
    const nowMs = Date.parse('2026-04-10T12:00:00.000Z');
    const old = new Date(nowMs - 10 * 86400_000).toISOString();

    for (let i = 0; i < 5; i++) {
      sqlite.query('INSERT INTO sites (id, login, html, created) VALUES (?, ?, ?, ?)').run(`s${i}`, 'u1', '<p>x</p>', old);
    }

    const res = await cleanExpired(env, nowMs, 2);
    expect(res.sites).toBe(2);
    expect(sqlite.query('SELECT COUNT(*) AS c FROM sites').get().c).toBe(3);
  });
});
