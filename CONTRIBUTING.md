# Contributing to flisk-chat

Thanks for helping improve flisk-chat.

## Getting Started

flisk-chat requires [Bun](https://bun.sh/) (v1.1+) or Node.js (>=20).

```bash
# Clone the repository
git clone https://github.com/flisk-sh/chat.git
cd chat

# Install dependencies
bun install
```

## Running Tests

Verify changes before submitting:

```bash
bun test
```

Or run test suites individually:

```bash
bun test test
node --test scripts/*.test.mjs evals/answers/*.test.mjs
```

## What makes a good first issue

- Name the file and function or component to edit.
- Keep the fix to one or two files where possible.
- Describe the expected behavior and how to reproduce the problem.
- Include a test or command that verifies the fix without secrets or deployment access.
- Add one difficulty label. Reserve `good first issue` for `difficulty: easy` issues that meet the criteria above.

Run `bash scripts/gfi-audit.sh` to review open issues before triage. Review results manually before changing labels.

## Developer Certificate of Origin (DCO)

All commits must be signed off to certify agreement with the [Developer Certificate of Origin](https://developercertificate.org/):

```bash
git commit -s -m "type(scope): concise description"
```

Use `git commit -s` (or `--signoff`) so git adds `Signed-off-by: Your Name <email@example.com>`.

## Pull Request Guidelines

- Branch naming: `fix/<issue-id>-summary`, `feat/<summary>`, or `docs/<summary>`.
- Commit messages: Follow conventional commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`).
- Keep changes focused and minimal (YAGNI).
- Reference associated issues in PR descriptions (e.g., `Closes #194`).

## Issue labels

Use three to eight labels when they describe distinct things. Choose an area for the affected subsystem, a kind such as bug or enhancement, and technology, priority, or difficulty labels where they help triage.

Use `accessibility`, `developer-experience`, `area: frontend`, `tech: javascript`, and `documentation` for new issues. Use `duplicate`, `invalid`, `question`, and `wontfix` for triage dispositions.

Run `bash scripts/label-audit.sh` to count missing descriptions, default colors, duplicate usage, and labels per issue. The monthly workflow records these numbers in its run summary. Before retiring an alias, check workflow and saved-filter references and migrate its issue and PR uses to the canonical label.

## Web bundle

`src/app.generated.js` and `public/_app/` are built from `web/`, not committed (so PRs never conflict on them). After a fresh clone or a change under `web/`, run `bun install && cd web && bun install && bun run build` before `bun test`. CI, deploy and the pre-push hook build it for you.
