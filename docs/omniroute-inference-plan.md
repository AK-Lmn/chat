# Plan: OmniRoute as an upstream behind flisk-inference, for flisk code

Status: draft, not built. Source for OmniRoute facts: omniroute.online and its GitHub README, read 2026-12-02.

## In plain words

Goal: give Flisk's AI one more place to get answers when the others run out. OmniRoute is a switchboard that can send a question to many AI providers. We put it inside flisk-inference, behind Wolf. Users of flisk code see no change and never get an OmniRoute key.

Diagram: `omniroute-inference.svg` (source `omniroute-inference.dot`). Issue text: `omniroute-inference-issue-draft.md`.

Checklist (owner = who must act):

| # | Step | Owner | Status |
|---|------|-------|--------|
| 1 | Confirm option A (upstream in flisk-inference) | you | done |
| 2 | Post the issue in flisk-sh/flisk-inference | you say "post it", Claude files | waiting |
| 3 | Decide self-host or OmniRoute Cloud, and who pays | you | open |
| 4 | Pick the allowed providers | you plus a technical person | open |
| 5 | Spike: streaming, tool call, 429, fallback | Claude, after 3 and 4 | not started |
| 6 | Build the upstream in flisk-inference, with tests | inference maintainer, Claude helps | not started |
| 7 | Set the cost ceiling and per-key caps | inference operator | not started |
| 8 | Update flisk code plan docs and add a nightly smoke test | Claude | not started |

## Interpretation

"Add to inference" means: flisk-inference (`flisk-sh/flisk-inference`) gains OmniRoute as one more upstream provider. Flisk code keeps talking only to flisk-inference with its `fi-...` key (`docs/code-plan-v0.4.md` section 5). Flisk code never sees an OmniRoute key. Please say so if you meant flisk code to call OmniRoute directly (BYO adapter); that is a smaller plan, see option B.

## What OmniRoute is

- MIT-licensed AI gateway, one endpoint in front of about 375 to 395 providers, with fallback tiers, circuit breakers and a semantic cache.
- Speaks OpenAI Chat Completions, Anthropic `/v1/messages`, Responses and Gemini on one host. Model `auto` or a user-defined combo.
- Auth: `Authorization: Bearer <gateway key>`. Provider credentials live in its dashboard.
- Self-host (`npm i -g omniroute`, default `localhost:20128`) or OmniRoute Cloud (hosting billed monthly, inference billed separately, no prices found).
- Reports its choice in headers: `X-OmniRoute-Provider`, `-Model`, `-Fallback-Attempts`, `-Response-Cost`.

## Constraints that shape the design

1. A Worker cannot reach `localhost`. Needs a public HTTPS gateway: OmniRoute Cloud, or a self-hosted instance behind a domain with its own access control.
2. Some OmniRoute routes use consumer subscriptions or web cookies. Provider terms may forbid that for a shared service. Only allow API-key providers and free tiers whose terms permit it.
3. ADR 0003 (`docs/adr/0003-inference-direct-binding-and-quotas.md`): inference has a 100 requests/day shared cap and an oversubscribed Workers AI allowance. OmniRoute adds capacity from outside Cloudflare, which is the real value here. It must not be reached through the connectors gateway or as a `kind: none` connector.
4. Flisk code needs tool calls and SSE streaming on `/v1/messages` (spike gate in `docs/code-plan-v0.4.md`). OmniRoute accepts `/v1/messages` natively, but tool-use fidelity across arbitrary providers is unverified.

## Options

- A (recommended): upstream inside flisk-inference. Add `OMNIROUTE_BASE_URL` and `OMNIROUTE_API_KEY` secrets. In the fallback order, place OmniRoute after wolf and before OpenRouter free models (or replace the OpenRouter step if it proves better). Per-key caps, usage and abuse control stay in one place.
- B: BYO adapter in flisk code only. User pastes their own OmniRoute URL and key. No inference change, no shared cost, but no free path for new users.
- C: replace inference's upstreams with OmniRoute entirely. Rejected for now: one more point of failure, no evidence yet.

## Steps (option A)

1. Spike (blocks the rest, about half a day). Stand up OmniRoute (self-host on a small box, or Cloud trial). With one key, test: streaming `/v1/messages`, one tool_use round trip, 429 shape, `X-OmniRoute-*` headers, behaviour when the first provider fails. Record in `docs/spikes/`. Fail means fall back to B.
2. Pick the route set. Create one combo (e.g. `flisk-code`) containing only API-key and free-tier providers with permitting terms. Exclude any provider marked `tos: avoid` and all cookie or subscription routes.
3. Host it. Public HTTPS, gateway key per consumer (one for inference), spend limit set in the dashboard. Decide owner and who pays (needs the owner's approval; costs money).
4. Change flisk-inference (issue: flisk-sh/flisk-inference#132). Where: `docs/adding-a-model.md` has two recipes. Recipe 1 (visitor pays with their own key) adds an entry to `PROVIDERS` in `services/app/web/src/providers.ts` plus the `key` union and `CATALOG` in `src/catalog.ts`, with tests in `tests/provider.test.ts` and `tests/catalog.test.ts`. Recipe 2 (Flisk pays, Workers AI) uses `wrangler.toml` vars and `src/worker.ts`. Neither covers a Flisk-paid shared gateway with secrets and a fallback position. So this change is the first of its kind: reuse the `PROVIDERS` shape (OmniRoute speaks the OpenAI chat format, so `openai.ts` can serve it), add the two secrets, and write a third recipe in `docs/adding-a-model.md` as part of the change. Contents: provider module for an OpenAI/Anthropic-compatible upstream, secrets, fallback position, a rest rule per limit kind (reuse the "per minute" versus "daily" logic from ADR 0003 point 4), and log `X-OmniRoute-Provider` and `-Cost` into usage.
5. Per-key caps and usage in inference count OmniRoute calls like any others. Add a global daily cost ceiling so OmniRoute cannot run up spend.
6. Flisk code side: no code change if inference keeps its `/v1/messages` contract. Update `docs/code-plan-v0.4.md` section 5 and ADR-107 to name OmniRoute as an upstream, and add a nightly live smoke that checks the combo.
7. Chat (this repo): optional. `src/model.js` fallback chain stays as is; revisit after inference lands.

## Tests

- Inference: fake OmniRoute server returning OpenAI and Anthropic shaped SSE, a 429 per minute, a 429 daily, a 5xx. Assert fallback order and rest times.
- Flisk code: existing recorded SSE cassettes; add one tool_use cassette from the real spike.
- Live smoke nightly with a spend cap.

## Risks

- Gateway availability becomes a dependency. Mitigation: it is one step in a chain, never the only one.
- Cost and terms drift with providers (the site's own token counts are snapshots). Mitigation: restricted combo, cost ceiling, nightly smoke.
- Self-host means an exposed admin dashboard to secure.
- Prompt data leaves to many third parties. Mitigation: limit the combo to providers acceptable for code; state it in the first-run disclosure.

## Open questions for the owner

1. Option A, B or C?
2. Self-host or OmniRoute Cloud, and who pays?
3. Which providers are acceptable for user code?
4. Does flisk-inference accept the change (the operator owns acceptance per `docs/code-plan-v0.4.md` line 287)?
