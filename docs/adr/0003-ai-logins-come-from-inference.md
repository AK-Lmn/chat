---
status: accepted
---
# AI logins come from inference

Signing in to an AI account instead of pasting a key (Claude first, more later) is defined, run and paired in [flisk-inference](https://github.com/flisk-sh/flisk-inference), in its ADRs 0001 and 0002. Chat only uses what is defined there, which follows [AI reaches chat only through inference](../ai-via-inference.md).

An AI login is a connector, like everything a Flisk app can use: a `local` one, run by the app on the person's side and never by the gateway. Its definition is in [flisk-sh/connectors](https://github.com/flisk-sh/connectors) (ADR 0121 there, `connectors/claude-local.json`); inference serves it.

Chat asks inference which logins this person has (`/v1/ai-logins`), adds those rows to the model list, and opens a chosen row's page in a hidden iframe. Nothing in chat names Claude's login, its port, its token or its address, so a new login needs no chat change.

## Considered options

- **Build the Claude login in chat.** Rejected: it breaks the rule above and is repeated for every login.
- **Run it through the connectors gateway.** Rejected: the gateway does not stream and cannot reach a person's computer.

## Consequences

- A message sent with a login model never goes to chat's server: not the answer, the rolling summary or the longer second answer. It never falls back to another AI, and it stays private after the person switches to another AI: that AI is not sent those messages or answers.
- Pressing Try again after switching sends that one message to the new AI, because the person asked for it.
- Anything that would take a login message to chat's server or another AI is off while a login is chosen: Voice talk, voice typing, read aloud, and connector commands such as "send to Linear". The server also refuses Voice talk for a login before it listens. A turn made with a login cannot be tried again with another AI.
- These models answer in plain chat only. A message with a file is refused with a line that says so. The AI has no computer to use.
- If inference is down, these rows are missing and chat works as before. A login that was already chosen stays chosen and says it is not available.
