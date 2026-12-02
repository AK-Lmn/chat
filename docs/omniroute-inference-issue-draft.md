# Add OmniRoute as an upstream provider (draft, not filed)

Repo: flisk-sh/flisk-inference

## Why
Inference has a small shared daily cap and the Workers AI allowance is oversubscribed (see ADR 0003 in flisk-sh/chat). OmniRoute (MIT gateway, OpenAI and Anthropic compatible) could add capacity from outside Cloudflare. Flisk code keeps calling inference with its `fi-...` key and never sees an OmniRoute key.

## Ask
- Add an upstream provider module for an OpenAI/Anthropic-compatible gateway.
- Secrets: `OMNIROUTE_BASE_URL`, `OMNIROUTE_API_KEY` (public HTTPS gateway only).
- Place it after wolf and before OpenRouter free models in the fallback order.
- Rest rule by limit kind: "per minute" about 60 s, "daily" until 00:00 UTC, otherwise 10 min.
- Log `X-OmniRoute-Provider` and `X-OmniRoute-Response-Cost` into usage.
- A global daily cost ceiling for this upstream.
- Use only providers whose terms permit shared use; no cookie or consumer-subscription routes.

## Before building (spike)
Check streaming `/v1/messages`, one tool_use round trip, the 429 shape and fallback behavior. Record in docs/spikes/.

## Open
Self-host or OmniRoute Cloud, who pays, and which providers are acceptable for user code.

Full plan: docs/omniroute-inference-plan.md in flisk-sh/chat.
