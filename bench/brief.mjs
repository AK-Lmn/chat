#!/usr/bin/env node
// Writes docs/brief.json: one measured number per brief question (what, who, why, how, where, when).
//   node bench/brief.mjs
// Visitor numbers come from docs/analytics-30d.json (Flisk Analytics for chat.flisk.si, copied as returned); the test count
// from this repo. Nothing is typed in. Each row carries its own source.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const day = new Date().toISOString().slice(0, 10);
const file = JSON.parse(readFileSync(join(root, "docs/analytics-30d.json"), "utf8"));
const a = file.current;
// Visitor rows are dated by when the analytics file was read, not by when this script ran; only the test count is measured now.
const readOn = file.readOn;
const tests = readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.js")).length;
const SRC = "docs/analytics-30d.json";

const out = {
  what: { value: a.pageviews, unit: "pageviews, 30 days", source: SRC },
  who: { value: a.visitors, unit: "visitors, 30 days", source: SRC },
  why: { value: a.bounceRate, unit: "% of visits that left after one page", source: SRC },
  how: { value: tests, unit: "test files", source: "bench/brief.mjs" },
  where: { value: a.visits, unit: "visits, 30 days", source: SRC },
  when: { value: Math.round((a.visits / a.visitors) * 100) / 100, unit: "visits per visitor", source: SRC },
};
for (const k of Object.keys(out)) out[k].measuredAt = out[k].source === SRC ? readOn : day;
writeFileSync(join(root, "docs/brief.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
