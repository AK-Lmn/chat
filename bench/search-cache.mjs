#!/usr/bin/env bun
// Before/after for the search cache in src/search.js: replays one query stream through two copies of searchWeb.
//   bun bench/search-cache.mjs <before-search.js> [after-search.js]
// The before copy is `git show <rev>:src/search.js`. The after copy defaults to src/search.js.
// Sources are simulated (two free APIs answer after 40 ms each), so the numbers repeat run to run. Live network is not
// measured. The in-memory cache ignores max-age, so this shows hit rate and wrong-answer rate, not expiry (tests cover TTL).
import { resolve, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [beforePath, afterPath = join(root, "src/search.js")] = process.argv.slice(2);
if (!beforePath) {
  console.error("usage: bun bench/search-cache.mjs <before-search.js> [after-search.js]");
  process.exit(1);
}

// 40 topics, each asked three ways: as typed, in capitals, and with its words reversed. Each round asks every topic once,
// so a 200-query stream repeats each topic five times.
const TOPICS = [
  "bun javascript runtime", "deno security model", "rust borrow checker", "go goroutine scheduler", "python gil removal",
  "postgres vacuum", "redis persistence", "kafka partitions", "kubernetes ingress", "terraform state locking",
  "nginx reverse proxy", "linux cgroups", "webassembly component model", "sqlite wal mode", "graphql n plus one",
  "react server components", "svelte stores", "vue reactivity", "angular signals", "htmx swapping",
  "tailwind purge", "docker layers", "git rebase onto", "vim macros", "emacs org mode",
  "rails active record", "django migrations", "flask blueprints", "spring boot actuator", "laravel queues",
  "swift concurrency actors", "kotlin coroutines flow", "java virtual threads", "c sharp nullable refs", "elixir otp supervisors",
  "haskell lazy evaluation", "zig comptime", "ocaml modules functors", "julia multiple dispatch", "clojure persistent maps",
];
const variants = (t) => {
  const w = t.split(" ");
  return [t, t.toUpperCase(), w.slice().reverse().join(" ")];
};
const phraseTopic = new Map();
const stream = [];
for (let round = 0; round < 5; round++) {
  TOPICS.forEach((t, i) => {
    const q = variants(t)[(round + i) % 3];
    phraseTopic.set(q.toLowerCase(), t);
    stream.push(q);
  });
}

// Fake sources: each answers with a result whose title and url carry the phrase asked, so a wrong answer is detectable.
let upstream = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fakeFetch = async (url) => {
  upstream++;
  await sleep(40);
  const u = new URL(url);
  if (u.host === "en.wikipedia.org" && u.pathname === "/w/api.php") {
    const q = u.searchParams.get("srsearch");
    return Response.json({ query: { search: [{ title: `${q} overview`, snippet: `${q} guide and notes` }] } });
  }
  if (u.host === "hn.algolia.com") {
    const q = u.searchParams.get("query");
    return Response.json({ hits: [{ title: `${q} story`, url: `https://news.example/${encodeURIComponent(q)}`, objectID: "1", points: 3, num_comments: 1 }] });
  }
  return new Response("no", { status: 404 });
};

// Cache API stand-in: same match/put shape the Worker uses.
class MemCache {
  constructor() { this.m = new Map(); }
  async match(req) { const r = this.m.get(req.url); return r ? r.clone() : undefined; }
  async put(req, res) { this.m.set(req.url, res.clone()); }
}

// The phrase a served answer was built from: every source titles its result "<phrase> overview" or "<phrase> story".
const phraseOf = (results) => {
  const t = String(results?.[0]?.title ?? "").toLowerCase();
  return t.replace(/ (overview|story)$/, "");
};

async function run(label, file) {
  const { searchWeb } = await import(pathToFileURL(resolve(file)).href);
  const cache = new MemCache();
  const logs = [];
  const log = (e) => logs.push(e);
  upstream = 0;
  let hits = 0, wrong = 0, errors = 0;
  const t0 = performance.now();
  for (const q of stream) {
    const r = await searchWeb(q, { fetch: fakeFetch, cache, only: ["wikipedia", "hackernews"], log });
    if (r.error) { errors++; continue; }
    if (r.cached) {
      hits++;
      // A hit is wrong when the saved answer was built for a different topic than the question asked.
      if (phraseTopic.get(phraseOf(r.results)) !== phraseTopic.get(q.toLowerCase())) wrong++;
    }
  }
  const ms = performance.now() - t0;
  return {
    label,
    queries: stream.length,
    hits,
    hitRatePct: +((100 * hits) / stream.length).toFixed(1),
    upstreamCalls: upstream,
    wallMs: Math.round(ms),
    meanMsPerQuery: +(ms / stream.length).toFixed(1),
    wrongAnswers: wrong,
    errors,
    logLines: logs.length,
  };
}

const before = await run("before", beforePath);
const after = await run("after", afterPath);
const rows = [before, after];
console.table(rows);
const pct = (a, b) => (a === 0 ? "n/a" : `${(((b - a) / a) * 100).toFixed(0)}%`);
console.log(`upstream calls: ${before.upstreamCalls} -> ${after.upstreamCalls} (${pct(before.upstreamCalls, after.upstreamCalls)})`);
console.log(`wall time:      ${before.wallMs} ms -> ${after.wallMs} ms (${pct(before.wallMs, after.wallMs)})`);
console.log(`wrong answers:  ${before.wrongAnswers} -> ${after.wrongAnswers}`);
