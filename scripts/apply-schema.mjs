// Applies schema.sql to the production D1 only when a table or index in it is missing. Applying a file makes D1 stop serving
// queries while it runs, so a deploy that adds nothing must not do it. The check is one read, which blocks nothing.
// Every statement in schema.sql is CREATE ... IF NOT EXISTS, so the names are all there is to compare.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

export const declared = (sql) => [...sql.replace(/--.*$/gm, '').matchAll(/CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\s+(\w+)/gi)].map((m) => m[1]);

export function applySchema({ sql, wrangler, log = console.log }) {
  const out = wrangler(['--command', 'SELECT name FROM sqlite_master', '--json']);
  const have = new Set(JSON.parse(out.slice(out.indexOf('['))).flatMap((r) => r.results).map((r) => r.name));
  const missing = declared(sql).filter((n) => !have.has(n));
  if (!missing.length) return log('schema.sql: nothing missing');
  log(`schema.sql: applying, missing ${missing.join(', ')}`);
  wrangler(['--file', 'schema.sql', '--yes']);
}

if (import.meta.main) {
  applySchema({
    sql: readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'),
    // Run the package runner through this runtime's own path instead of looking up "bunx" on PATH (S4036).
    wrangler: (args) => execFileSync(process.execPath, ['x', 'wrangler@4', 'd1', 'execute', 'flisk-chat', '--remote', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }),
  });
}
