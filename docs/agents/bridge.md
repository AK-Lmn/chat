# AI login spike: what was tested

2026-12-06. The decisions are in [ADR 0003](../adr/0003-ai-logins-come-from-inference.md) and in flisk-inference's ADRs 0001 and 0002. This is the evidence. Claude 2.1.332, macOS.

| Question | Result |
|---|---|
| Can an https page reach a program on this computer in Chrome? | Yes, in Chrome 158, after the `loopback-network` permission is granted. Without it the call fails and the program sees nothing. The visible prompt was not seen (headless). |
| In Safari? | Expect no. A WKWebView blocked every try from an https page. Safari itself was not tested. |
| Firefox, Edge, Brave, phones | Not tested. |
| Does `claude -p` keep its login without keys in the environment? | Yes. `--bare` breaks it, so it is not used. |
| Can a message make Claude read a file? | **Yes, by default:** `@/path` and `@name` are read even with `--tools ""`. Blocked by `CLAUDE_CODE_DISABLE_ATTACHMENTS=1`, and separately by a zero-width space after each `@`. The bridge does both. |
| Do personal instructions and hooks leak in? | Yes without `--setting-sources ""`; no with it. |
| Does stopping end the program? | Yes, within two seconds. |
| Does it work end to end? | Yes, with both Workers' code run locally, real Chrome 158 (headless) and a real Claude login: pairing, an answer, a follow-up that remembers the first message, and clear errors when not paired or when Chrome denies access. Chat's server got no message. Not tried on the live sites. |
