---
status: proposed
---
# Answers can carry an interface (OpenUI Lang)

A model answer is Markdown that may hold a fenced `openui-lang` block. The chat page draws that block with the official OpenUI packages ([thesysdev/openui](https://github.com/thesysdev/openui)): `@openuidev/react-lang` 1.2.1 and `@openuidev/react-ui` 0.20.3, pinned exactly. Chat does not reimplement the language or the components.

## Decision

1. **One stored format.** The answer string is `prose` plus zero or more blocks fenced as `openui-lang` (`openui` is also accepted). History, copy, speech and replay all start from it.
2. **Wire shape from the model.** The preferred reply is the usual JSON action followed by a raw block: `{"say": "..."}`, newline, the fenced block. A block escaped inside `say` is also accepted. Measured today: a block inside `say` survives `parseAction` and `sayStreamer`; with unescaped quotes the final text survives through `salvageSay` but streaming stops at the first quote; a block after the JSON is silently dropped. So the server must change before the prompt asks for it.
3. **A separate lazy bundle.** A second Vite build makes `openui.js` and `openui.css` with their own React. The app imports it only when an answer holds a block. It is a static asset in `public/_app/`, not embedded in the Worker. The main build keeps `codeSplitting: false`. Rough size: 860 KB gzip JS, 38 KB gzip CSS (spike), cached for a year.
4. **Opt-in per request.** The page sends `genui: true` (`ui` already means the UI language). Without it the model gets no instructions and any block is turned into text.
5. **Both official libraries.** Chat library (root `Card`) by default, full library (root `Stack`) for dashboards. The renderer picks by the program's `root`.
6. **Three prompt sizes**, generated at build time: `core` (visuals, forms, follow-ups; target under 10k characters), `full` (adds state, built-ins, Query, Mutation, actions) and `dashboard`. The free model gets `core` unless the ask wants an interface or one is already open. Other models always get `full` or `dashboard`.
7. **Tools are read-only and allowlisted**: `weather`, `day_out`, `web_search`, and the connector reads generated from the connector manifests (see "Connector reads"). `Query` runs them after the stream; `Mutation` runs them only on a click. None writes or spends. An address argument may only name a Flisk site. A program that reads the person's own data is held behind an Allow button and cannot send it out.
8. **An AI login stays private** (ADR 0003). For `own` turns: instructions are added in the page, tools are off, correction goes through the login, and a button sends only while a login is chosen.
9. **CSP does not change.** Zod runs with `jitless: true`. Model image URLs are limited to `data:image/`, `/i/…` and `https://flisk.si/…`. Source favicons stay blocked and fall back to the library's globe icon.
10. **A button's message is model text.** It is sent through `run`, never `submit` (so it cannot trigger a connector command), and with `fromUi: true`, which withholds the GitHub token for that turn. `OpenUrl` shows the full address and a link the person presses; only `http` and `https`.

## Contracts

These are fixed. A package may add private helpers, not change a signature.

### `src/openui-text.js` (pure, no imports; used by Worker and page)

```js
export const MAX_PROGRAM = 20000;
splitUi(text)            // [{type:'md', text} | {type:'ui', code, closed}]
hasUi(text)              // boolean
stripUi(text, note = '') // every block, closed or not, replaced by note
uiToText(code, max = 2000)       // readable words from a program (labels, text, table cells), no syntax, URLs or enum words
plainAnswer(text, max)           // prose plus uiToText of each block
joinAnswer(prose, programs)      // the stored format; closes every fence
takeReplyUi(raw)                 // {head, programs, tail?}: blocks that start on a real line after (or instead of) a say action; tail is prose after them
lastProgram(msgs)                // newest assistant program in [{role, content}], or ''
capAnswer(text, proseMax = 4000) // never cuts a block; a program over MAX_PROGRAM becomes its uiToText
```

Fence rules: opener and closer are whole lines; a ``` inside an open `"` string does not close; an unfinished opener at the end of a stream is hidden, not shown as prose. `takeReplyUi` returns `programs: []` and `head: raw` for any other action (a `write` whose content holds a fence is untouched).

### `src/openui-prompt.js` and `src/openui-prompt.generated.js`

```js
// generated and committed, so the Worker code imports without a web build; CI fails when it is stale
export const PROMPTS = { core, full, dashboard };   // strings
// hand written
asksForUi(task)                                     // boolean; English and Ukrainian words at least
uiTier({task, current, free})                       // 'core' | 'full' | 'dashboard'
uiSection({task, current, free, envelope = 'json', tools = []}) // envelope 'json' (server) or 'plain' (AI login); tools: connector tool names
relevantUiTools(task, current)                      // connector tool names the ask or the program on screen is about
connectorSection(names)                             // their lines for the prompt, or ''
dropUiSection(system)                               // removes the section, for backups that stop at 1024 tokens
```

The section starts with `\n\n## Interactive interface` and ends with `\n## End of interactive interface`. It must say: it overrides "JSON only" for the one block after the JSON; use it only when an interface helps; `root =` first; stay short (the free model stops at 2048 tokens); never ask for passwords, keys or card numbers; no invented image addresses; tools are not callable by the model while replying, and `Mutation` here is a read on click; with a `current` program, send only changed or new statements. `current` is passed through `fence()` as data. The generated text must not contain the upstream "entire response must be openui-lang" preamble.

### Server

```js
parseAction(text)  // say results gain ui?: string[]
sayStreamer(emit)  // same signature; the deltas also carry the block after the JSON, or a bare block
runTask({..., genui = null})   // null or {free: boolean, tools?: string[]}
taskPrompt({..., ui = ''})     // appended last
```

- `POST /api/run` and the WebSocket `task` message take `genui: boolean` and `fromUi: boolean`. `fromUi` passes `github: undefined`.
- Final answer: run `GIVE_UP`, `guardAnswer`, `splitPoints`, `noteDeadLinks`, `withSources` on prose only, then `joinAnswer`. Prose may be empty when a program exists. `grade` gets `plainAnswer`.
- `cleanHistory` replaces each assistant block with `(interface shown here: <uiToText, 200 chars>)` before the 1500 cut. The newest program (`lastProgram`) reaches the model once, through `uiSection`.
- `memoMessages` and `talkMessages` use `plainAnswer`.
- `POST /api/ui-tool` `{name, args, allow?}` returns `200 {result}` or `200 {error}`; `400` unknown tool; `429`. Session and same origin as other `/api/` routes, counted as `connector` quota. `allow: true` is required for a private connector tool.
- `POST /api/ui-fix` `{program, errors:[{code,message,statementId?,component?,hint?}], ai, lang}` returns `{patch}`. One model call, at most 10 errors, counted as `memo` quota.
- `POST /api/talk` takes `genui`. With it, a spoken ask for a chart, table, form, quiz or calculator returns `build`, so typed chat answers it with an interface. Without it nothing changes (Alexa, classic).

```js
// src/openui-tools.js
export const UI_TOOLS = ['weather', 'day_out', 'web_search'];
runUiTool(name, args, {fetch, maps, gateway, search}) // {result} | {error}
```

| Tool | Args | Result |
|---|---|---|
| `weather` | `{place, units?: 'c'\|'f'}` | `{place, unit, wind, now:{temp,feels,humidity,wind,sky}, hours:[{time,temp}], days:[{date,sky,high,low,rain}]}` |
| `day_out` | `{near, date?, adults?, kids?, km?, want?, indoor?}` | `{near, date, weather, places:[{name,kind,km,town,web,map}]}` |
| `web_search` | `{query}` | `{results:[{title,url,snippet}]}` (at most 8) |

`weather` and `day_out` go through `parseWidget` and the widget's `run`, so inputs are cleaned as today.

### Boot and bundle

`scripts/embed-web.mjs` writes `OPENUI_JS_PATH` and `OPENUI_CSS_PATH` (paths only, `/_app/openui.<12 hex>.js|css`) and the files, with katex fonts as `/_app/font.*.woff2`. `chatPage` puts `openui: {js, css}` in `__BOOT__`.

```js
// exports of openui.js
mount(el, props)  // -> {update(props), unmount()}
merge(previous, patch)              // mergeStatements; '' previous returns patch
loginInstructions({task, current})  // uiSection with envelope 'plain'
```

```
props = {
  code, previous,       // previous: program shown while a patch without root streams
  streaming,            // true: no queries, no actions
  state,                // saved initialState or null
  tools,                // false: no toolProvider (AI login turns), and no Allow row
  onSend({text, context}), onState(state), onErrors(errors)  // errors without warnings; [] means recovered
}
```

The build defines `process.env.NODE_ENV` as production, keeps entry exports, and makes one file.

### Page

```js
// web/src/openui-loader.js
loadOpenUI() // Promise of the module; adds the stylesheet once; a failed load can be retried
// web/src/UiAnswer.jsx
<UiAnswer text streaming previous state tools onSend onState(i, state) onErrors(i, errors) />
// state: {[blockIndex]: object}. While loading or on failure each block shows uiToText.
// web/src/chat-store.js
fitChats(list, maxChars = 3_500_000) // drops saved state, then programs (kept as text), oldest first
```

History message: `{role, content, own?, uid?, ui?, ctx?}`. `uid` links a turn to its message, `ui` is saved state by block index, `ctx` is the `context and form values = <json>` line of a button turn. `serverMsgs` sends `content` plus `ctx` and never `ui`. State fields whose names look secret (password, secret, token, API key, card number, CVV, IBAN, SSN, passport number; matched by word, so `passengers` stays) are not saved and not sent with a button.

Flow in `App.jsx`:

- A button calls `run(text, {send, ctx, fromUi: true})`; `send` is capped at 6000. Nothing happens while busy.
- When a stream ends, each block is merged onto the previous program with `merge`; the merged program is what the turn and history keep.
- Correction: latest live turn only, once automatically, never for reopened chats. Then `/api/ui-fix` (or the login), `merge`, replace. Query failures use the library's retry and are not sent to a model.
- `capAnswer` replaces both `slice(0, 4000)` cuts.

## Connector reads

Every connector operation with access `read` in `flisk-connectors` is either an interface tool or listed with the reason it is not. `scripts/gen-ui-tools.mjs` writes `src/ui-tools.generated.js` (committed, CI fails when stale) from the manifests, so a new read operation appears without a hand-written list. Hand written are only the reasons to hold a platform connector back, labels, output shapes for the model, and the keywords that make an ask about a connector.

A tool is named `<connector>_<operation>`, with `-` as `_`.

```js
// src/openui-connectors.js
connectorTool(name)                                   // the generated entry, or null
runConnectorTool(name, args, {env, login, anon, allow, fetchImpl}) // {result} | {error}
uiToolsFor({env, login, anon, task, current, fleetOn, fetchImpl})  // names for the prompt
```

- Calls go through the gateway's `readAction`, whose token holds the `read` scope only. Citable uses chat's own service binding.
- Public connectors (kind `none`) work for everyone, guests included, when the gateway is on.
- Private ones (`oauth`, `user-key`, `platform`) need a signed-in person and `allow: true`. The gateway refuses an `oauth` or `user-key` connector the person has not connected. `fleet-computers` also needs a connected computer provider.
- Only the manifest's inputs are passed on. Fields that could hold a credential are removed from the answer, and an answer over 200k characters is refused.
- An address argument must be `https` on a Flisk host; its query and fragment are dropped.
- The prompt lists only the tools the ask is about and this person can call. The gateway is asked for connections only when the ask is about private data. The `core` prompt (and so a backup model) and AI logins get none.

### A program that reads private data

The program is model text, possibly steered by what it read earlier, so `web/src/openui/private.js` treats a block as private once a private tool name is written in it, and for as long as the block lives:

- Nothing private is read until the person presses **Allow** in that block. A reopened chat asks again. A tool name put together while the program runs is refused.
- It can call no public tool, so nothing goes out through a search or an address argument.
- Links work only when a private read returned that exact address on a known connector host. Images are `data:` only.
- It reads one private connector only. If tools of two or more are named (all `github_` tools are one connector), nothing is read from any of them, there is no Allow button, and the block says why. So one connector's data cannot become an argument to another. The prompt tells the model this. A name added later closes the first connector too.
- A button, follow-up or form sends only words written as a string in the program, with no context and no form values. The first press only shows the whole message; it goes when the person presses **Send** under it. Invisible characters and runs of spaces are removed from what is shown and sent.
- Its state is not saved with the chat, and after a read its errors go to no model.

Known limits: a program can still choose between fixed strings depending on the data. The person now reads the message before it goes, but strings that look alike (a Latin letter swapped for a Cyrillic one, other punctuation) may not be told apart. The connector split follows the manifests, so `thor` and `commerce` are two connectors although both read a Thor store.

### Wired (39 of 50 reads)

| Who | Operations |
|---|---|
| Everyone | `citable.check`; `maps.find_place`, `directions`, `day_out`; `studio.open_editor`, `open_pdf_tools`; `thor-storefront.products_list`, `product_get`, `product_price`, `collections`; `weather.find_place`, `forecast`; `web-search.search`, `lookup`, `mentions`, `read` |
| The signed-in person, after Allow | `commerce.products_list`, `product_get`, `product_price`; `fleet-computers.pod_read_file`, `pod_list`, `connections`, `providers`; `github.my_pull_requests`, `get_pull_request`, `get_issue`, `find_item_repo`; `google-drive.search_files`, `open_file`, `open_drive`; `linear.list_my_issues`, `get_issue`; `notion.search`; `slack.search_messages`, `list_channels`; `thor.projects_list`, `schema_describe`, `admin_query`, `discover_store` |

`web-search.search` and `maps.day_out` are not repeated in the prompt, because `web_search` and `day_out` do the same.

### Not wired (11 reads)

| Operations | Reason |
|---|---|
| `github-app.get_pr_diff`, `get_collaborator_permission` | the review bot's GitHub App takes any installation id, so one person could read another's private repository |
| `github.git_credential`, `host.host_get` | they answer a secret |
| `host.providers_list`, `hosts_list`; `ranker.trending`, `list_products`, `search_products` | the gateway cannot run them yet (501). The generator picks them up once the manifest or an adapter allows it |
| `ocr.read_text` | needs a file |
| `voice.speak` | answers an mp3 no component can play |

The 18 `write` and `spend` operations are never tools.

## Work packages

Each file has one owner. P0 lands first and alone. P1 to P5 then run in parallel. P6 is last.

### P0: contracts and build (first)
Owns `src/openui-text.js`, `test/openui-text.test.js`, `web/package.json`, `web/bun.lock`, `web/vite.openui.config.js`, `scripts/embed-web.mjs`, `src/app-page.js`, `.gitignore`.
Also creates, then hands over: `web/src/openui/entry.jsx` (stub exports), `web/gen-openui-prompt.mjs` and `src/openui-prompt.js` (stubs with the signatures above), `web/src/openui-loader.js`, `web/src/UiAnswer.jsx` (stub that shows `uiToText`), `src/openui-tools.js` (stub), and a pass-through `fitChats` in `web/src/chat-store.js`.
Build order: generate prompts, main build, openui build, embed. Dependencies: the two OpenUI packages, `@openuidev/react-headless`, `zod`, `zustand`, `katex`. Never trust the `lang-core` postinstall (it sends telemetry).
Done when `cd web && bun run build` and `bun test test` pass.

### P1: the renderer bundle
Owns `web/src/openui/**`, `test/openui-bundle.test.js`.
Zod `jitless` first. Layered CSS, `ThemeProvider cssSelector=".openui-scope"`, mode following `html[data-scheme]` and `prefers-color-scheme`. Katex CSS. Both libraries at module scope, wrapped so every component's URL props (`src`, `bgImageSrc`, `url`, nested and inside Markdown images) pass the image or link rule after evaluation; a password `Input` renders a refusal. `Renderer` with streaming, `initialState`, `onStateUpdate`, `onError`, `onAction`, the `OpenUrl` confirm row, and a `toolProvider` that calls `/api/ui-tool` with a 60 second cache (skipped right after a press) and at most 30 calls per 10 minutes. Two upstream faults are patched in `web/patches`: source favicons ask no outside service, and a `Slider` bound to a number stays a number. Query loading and retry. Scope CSS: no inherited text shadow over Earth, wide tables and charts scroll on phones, charts stay left to right under RTL, host `dir="auto"`. An error boundary shows `uiToText`.
Tests: a hostile image URL is not rendered; `javascript:` never opens; `merge` cases from `spec/fixtures/1.0` editing; no tool outside the list; state survives a re-render.

### P2: prompts
Owns `web/gen-openui-prompt.mjs`, `src/openui-prompt.js`, `test/openui-prompt.test.js`.
Generate from the upstream libraries' `toSpec()` with `generateSystemPrompt`, own `preamble`, upstream `additionalRules` and examples; `core` filters the spec's components and groups. Test sizes, tool names, envelope rules, tier choice, and that `dropUiSection` removes all of it.

### P3: server answer loop
Owns `src/loop.js`, `src/say-stream.js`, `src/prompt.js`, `src/model.js`, `src/memo.js`, `test/openui-loop.test.js`.
Everything under "Server" about parsing, streaming, history and prompt. Also fix `sayStreamer` decoding of `\r`, `\b`, `\f`. A cut reply with an open block is kept and closed.
Tests: both wire shapes streamed in small pieces, deltas equal the final answer's content, hooks leave the program byte for byte, `genui: null` behaves as today.

### P4: server routes and other surfaces
Owns `src/index.js`, `src/browserpod.js`, `src/openui-tools.js`, `src/openui-fix.js`, `src/voice.js`, `src/page.js`, `src/i18n.js`, `src/i18n-script.js`, `test/openui-routes.test.js`.
The routes and flags above, and `plainAnswer` in `talkMessages`. `/classic` shows a saved block as "(Interactive view: open this chat in the new chat)". Both translators skip any element with an `openui-` class, including portals, so model labels are never rewritten.

### P5: page
One agent, or two with this split.
P5a owns `web/src/UiAnswer.jsx`, `web/src/openui-loader.js`, `web/src/AnswerActions.jsx`, `web/src/spoken-text.js`, `web/src/events.js`, `web/src/chat-store.js`, `web/src/Modes.jsx`, `web/src/app.css`, `test/openui-web.test.js`. Copy, "Copy as Markdown", download, quote, read aloud, screen reader line and long-answer preview use `plainAnswer` (an unfinished block is never spoken); add "Copy interface code"; `pictures()` reads prose only.
P5b owns `web/src/App.jsx`, `web/src/api.js`, `web/src/ai-login.js`, `web/src/Oracle.jsx`, `web/src/openui-chat.js` (new, pure helpers for the flow above), `test/openui-chat.test.js`. Sends `genui` on every typed, long, pod and voice request; renders `UiAnswer`; the copy-last hotkey and history search use `plainAnswer`; `persist` uses `fitChats`.

### P6: integration
Owns `test/app-page.test.js`, `README.md`, `docs/**` except this file, `scripts/openui-qa.mjs`, `.github/workflows/check.yml`.
Raise the main JS budget from 590 to 600 KB gzip with a dated reason (headroom today is 3.4 KB). Add budgets for the lazy bundle (950 KB JS, 60 KB CSS gzip) and check that it has no `cdn.jsdelivr.net`. In a real browser with the production CSP: no violations; stream, button, form, query, edit, reload, dark, light, Earth, 375 px, Arabic; a plain chat requests no `openui.*` file.

Test command: `PATH=$HOME/.local/node-v22/bin:$HOME/.bun/bin:$PATH bun run test`.

## Coverage by conversation type

| Type | Interface | How |
|---|---|---|
| Typed (ask, build, search, video, computer), take your time, embed | yes | `/api/run` with `genui` |
| Browser computer | yes | `genui` on the WebSocket; arrives whole, as its answers do today |
| AI login | yes | instructions added in the page, no tools |
| Connector reads | partly | typed chat and browser computer with the `full` or `dashboard` prompt; guests get public ones only |
| Reopened chats | yes | stored block and state |
| Voice talk in the app | on request | hands off to typed chat |

## Deliberately not covered

| Not covered | Reason |
|---|---|
| Interfaces in spoken replies, Alexa, the X bot, GitHub comments | no screen, 270 characters, or plain Markdown; they get text |
| `/classic` | previous page, no bundler, its CSP has no `script-src 'self'` |
| On-device browser model; answers made without a model | too small for the prompt, or no model to write one |
| Cogito and API clients that do not send `genui` | they would receive raw programs |
| Tools that write, spend or run commands | model text must not act alone; writes stay with connector approval cards |
| Reading an address outside Flisk's sites | model text must not make a server fetch any address |
| GitHub token on button turns | the message is model text; the person can type it instead |
| Remote images | current `img-src` policy |
| Thesys Cloud, Autofix, cloud observability, telemetry | paid outside services that would receive chats |
| Devtools panel | loads a script from a CDN, blocked by CSP |
| `react-headless` chat shell, `WithPreviewRenderer`, `]]>openui:` message markers, MCP tool provider | chat has its own shell, history format and tool route |
| Custom components, functions and actions | no product need yet; `library.extend` is there when one appears |
| Translating the library's built-in English words; mirrored charts in RTL | upstream has no hook for either |
| Saved state across devices | history lives in this browser |
| A tab opened before a deploy | its old bundle name is gone; blocks show as text until reload |

## To verify while building

- `library.extend` or a shallow copy of `components` can wrap every renderer in 1.2.1 (P1).
- `EditableTable` edits reach `onStateUpdate`; if not, they are not saved and the README says so (P1, P6).
- Real size of each generated prompt and the free model's success rate with `core` (P2, P6). If it is poor, narrow `core` first.
- The free inference accepts the larger system prompt within its limits (P6).

## Considered options

- **Reimplement a small renderer.** Rejected: drifts from the language and loses most capabilities.
- **Split chunks in the main build.** Rejected: `embed-web.mjs` renames files after the build and every chunk would be embedded in the Worker.
- **A new `{"ui": ...}` action.** Rejected: one JSON string again needs escaping, and prose with an interface would need two steps.
- **Only the full prompt.** Rejected: 27k to 53k characters on every free request.
