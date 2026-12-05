#!/usr/bin/env bash
set -euo pipefail

repo=${1:-flisk-sh/chat}
gh api --paginate --slurp "repos/$repo/issues?state=open&per_page=100" |
  bun -e '
const issues = (await Bun.stdin.json()).flat().filter(issue => !issue.pull_request);
const good = issues.filter(issue => issue.labels.some(label => label.name === "good first issue"));
const hasPath = issue => /\b[\w.-]+(?:\/[\w.-]+)+\.(?:[cm]?[jt]sx?|md|ya?ml|toml|json|css|html|sh)\b/.test(issue.body ?? "");
const hasCriteria = issue => /acceptance criteria|definition of done|^\s*- \[ \]/im.test(issue.body ?? "");
const difficulty = issue => issue.labels.filter(label => /^difficulty: (easy|medium|hard)$/.test(label.name));
const lengths = good.map(issue => (issue.body ?? "").length).sort((a, b) => a - b);
const middle = Math.floor(lengths.length / 2);
const median = !lengths.length ? 0 : (lengths[middle] + lengths[Math.floor((lengths.length - 1) / 2)]) / 2;
const share = issues.length ? (100 * good.length / issues.length).toFixed(1) : "0.0";
console.log([
  ["Open issues", issues.length],
  ["Good first issues", good.length + " (" + share + "%)"],
  ["Tagged bug", good.filter(issue => issue.labels.some(label => label.name === "bug")).length],
  ["Name a file path (heuristic)", good.filter(hasPath).length],
  ["Have acceptance criteria (heuristic)", good.filter(hasCriteria).length],
  ...["easy", "medium", "hard"].map(level => ["Difficulty " + level,
    good.filter(issue => difficulty(issue).some(label => label.name === "difficulty: " + level)).length]),
  ["No difficulty", good.filter(issue => difficulty(issue).length === 0).length],
  ["Median body length", median],
].map(row => row.join("\t")).join("\n"));
for (const issue of good) {
  const reasons = [];
  if (!hasPath(issue)) reasons.push("no file path detected");
  if (difficulty(issue).length !== 1 || difficulty(issue)[0]?.name !== "difficulty: easy") reasons.push("review difficulty");
  if (reasons.length) console.log("#" + issue.number + "\t" + reasons.join(", "));
}
'
