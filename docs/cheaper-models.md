# Using cheaper models with agent testers

`scripts/llm_env.sh` and `.github/workflows/agent-testers.yml` let you point the mobile-agent testers at any Anthropic-compatible endpoint (`llm_base_url`) instead of Anthropic's Claude API.

## Inputs and environment

| Input / env var | Purpose |
| --- | --- |
| `llm_base_url` / `LLM_BASE_URL` | Base URL of an Anthropic-compatible API (OpenRouter, DeepSeek, Kimi, GLM, MiniMax, Qwen, or `https://inference.flisk.si`). Leave empty to use Claude directly. |
| `LLM_API_KEY` | Secret bearer token for `llm_base_url`. Required whenever `llm_base_url` is set. |
| `model` / `MODEL` | Exact model ID expected by the provider. Aliases such as `sonnet`, `opus`, `haiku`, and `default` are rejected when `llm_base_url` is set. |

## Choosing a model

- The agent reads phone screenshots and decides the next tap, swipe, or text input on every turn, so pick a **multimodal (vision) model** with strong tool-use and instruction-following support.
- `scripts/llm_env.sh` routes all Claude Code model slots (`ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`) to the same `MODEL` value so background calls do not fail on unknown tier names.
- Text-only or very small models often fail to locate UI elements in screenshots or stop after one turn without driving the device.
