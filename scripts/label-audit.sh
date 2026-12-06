#!/usr/bin/env bash
set -euo pipefail

repo=${1:-flisk-sh/chat}
labels=$(gh api --paginate --slurp "repos/$repo/labels?per_page=100")
issues=$(gh api --paginate --slurp "repos/$repo/issues?state=all&per_page=100")
printf '%s\n%s\n' "$labels" "$issues" | bun -e '
const [labels, entries] = (await Bun.stdin.text()).trim().split("\n").map(value => JSON.parse(value).flat());
const issues = entries.filter(entry => !entry.pull_request);
const counts = issues.map(issue => issue.labels.length).sort((a, b) => a - b);
const mean = counts.length ? counts.reduce((sum, count) => sum + count, 0) / counts.length : 0;
const middle = Math.floor(counts.length / 2);
const median = counts.length ? (counts[middle] + counts[Math.floor((counts.length - 1) / 2)]) / 2 : 0;
const pairs = [
  ["a11y", "accessibility"], ["dx", "developer-experience"], ["frontend", "area: frontend"],
  ["javascript", "tech: javascript"], ["docs", "documentation"], ["nodejs", "tech: nodejs"],
  ["github_actions", "github-actions"], ["ci", "area: ci"],
];
const named = (entry, name) => entry.labels.some(label => label.name === name);
const used = new Set(entries.flatMap(entry => entry.labels.map(label => label.name)));
const catalog = new Set(labels.map(label => label.name));
console.log("| Metric | Value |\n| --- | --- |");
for (const [name, value] of [
  ["Labels", labels.length], ["Without a description", labels.filter(label => !label.description?.trim()).length],
  ["Default gray", labels.filter(label => label.color.toLowerCase() === "ededed").length],
  ["Unused on issues and PRs", labels.filter(label => !used.has(label.name)).length],
  ["Issues", issues.length], ["Mean labels per issue", mean.toFixed(1)],
  ["Median labels per issue", median], ["Maximum labels per issue", counts.at(-1) ?? 0],
  ["Issues with more than 15", counts.filter(count => count > 15).length],
]) console.log("| " + name + " | " + value + " |");
console.log("\n| Alias | Canonical | Both exist | Alias only (issues) | Canonical only (issues) | Both (issues) |\n| --- | --- | --- | --- | --- | --- |");
for (const [alias, canonical] of pairs) {
  const a = issues.filter(issue => named(issue, alias)).length;
  const b = issues.filter(issue => named(issue, canonical)).length;
  const both = issues.filter(issue => named(issue, alias) && named(issue, canonical)).length;
  console.log("| " + [alias, canonical, catalog.has(alias) && catalog.has(canonical), a - both, b - both, both].join(" | ") + " |");
}
'
