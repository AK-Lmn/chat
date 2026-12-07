# OpenUI capability matrix

Design: [ADR 0004](adr/0004-openui-generative-ui.md). Browser runs used headless Chromium against the real Worker with the production CSP, a scripted model and faked outside services.

- `pass`: passed the capability test run. Not retested after the fixes unless the note says so.
- `fixed`: failed in that run, then fixed and retested.
- `not offered`: does not work upstream and is no longer taught to the model.
- `not-testable`: could not be run here.

## Components: layout

| Capability | Status | Note |
|---|---|---|
| Card | pass |  |
| Card sources (favicon) | fixed | Retested: globe icon, no google.com request, no CSP violation (`web/patches`) |
| Stack | pass | full library only |
| SectionBlock | pass | chat library only |
| SectionItem | pass | chat library only |
| Tabs | pass |  |
| TabItem | pass |  |
| Accordion | pass |  |
| AccordionItem | pass |  |
| Steps | pass |  |
| StepsItem | pass |  |
| Carousel | pass | scroll controls not exercised |
| Modal | pass | full only; close not exercised |

## Components: content and table

| Capability | Status | Note |
|---|---|---|
| CardHeader | pass |  |
| TextContent | pass |  |
| MarkDownRenderer | pass |  |
| Callout | pass |  |
| TextCallout | pass |  |
| Image | pass |  |
| ImageBlock | pass |  |
| ImageGallery | pass | enlarge view not opened |
| CodeBlock | pass |  |
| Separator | pass |  |
| Table | pass |  |
| Col | pass |  |

## Components: charts

| Capability | Status | Note |
|---|---|---|
| BarChart | pass |  |
| LineChart | pass |  |
| AreaChart | pass |  |
| RadarChart | pass |  |
| HorizontalBarChart | pass |  |
| Series | pass |  |
| PieChart | pass |  |
| RadialChart | pass |  |
| SingleStackedBarChart | pass |  |
| ScatterChart | pass |  |
| ScatterSeries | pass |  |
| Point | pass |  |
| Slice | not offered | Upstream component draws nothing, alone or in PieChart. Removed from the generated prompts (checked); the component is unchanged |

## Components: forms

| Capability | Status | Note |
|---|---|---|
| Form | pass |  |
| FormControl | pass |  |
| Label | pass |  |
| Input | pass |  |
| TextArea | pass |  |
| Select | pass |  |
| SelectItem | pass |  |
| DatePicker | pass | calendar popup not opened |
| Slider | pass |  |
| CheckBoxGroup | pass |  |
| CheckBoxItem | pass |  |
| RadioGroup | pass |  |
| RadioItem | pass |  |
| SwitchGroup | pass |  |
| SwitchItem | pass |  |
| ChipItem | pass |  |
| Chips | pass |  |
| OptionCard | pass |  |
| OptionCards | pass |  |
| EditableTable | pass | editing: see Language |

## Components: actions and lists

| Capability | Status | Note |
|---|---|---|
| Button | pass |  |
| Buttons | pass |  |
| IconButton | pass |  |
| ListBlock | pass |  |
| ListItem | pass |  |
| FollowUpBlock | pass | chat library only |
| FollowUpItem | pass | chat library only |

## Components: data display

| Capability | Status | Note |
|---|---|---|
| TagBlock | pass |  |
| Tag | pass |  |
| EntityList | pass |  |
| InlineHeader | pass |  |
| Icon | pass |  |
| Text | pass |  |
| BoldText | pass |  |
| IconText | pass |  |
| ImageText | pass |  |
| ImageTextLarge | pass |  |
| MetricIndicatorInline | pass |  |
| MetricIndicatorWithStrikethrough | pass |  |

## Components: cards

| Capability | Status | Note |
|---|---|---|
| SnippetCardBlock | pass |  |
| SnippetCardItem | pass |  |
| OverviewCardBlock | pass |  |
| OverviewCardItem | pass |  |
| ContextCardBlock | pass |  |
| ContextCardItem | pass |  |
| CompositeCardBlock | pass |  |
| CompositeCardItem | pass |  |
| VisualCardBlock | pass |  |
| VisualCardItem | pass |  |

## Language

| Capability | Status | Note |
|---|---|---|
| Hoisting and forward references | pass |  |
| Streaming partial frames | pass | no tool or fix calls while streaming |
| $state, two-way bindings, restored on reload | pass | DatePicker binding not exercised |
| All 14 builtins, 7 @Filter operators | pass |  |
| Expressions, operators, ternaries, member and index access | pass |  |
| Incremental edit and delete patches | pass |  |
| Query: weather, day_out, web_search | pass | upstream services mocked |
| Query error and retry | pass |  |
| Query auto-refresh (refreshInterval) | fixed | Retested: 5 s interval shows new data within 70 s. Answers are cached 60 s, so shorter intervals update once a minute |
| @Run(query) manual refresh | fixed | Retested: a click shows new data at once (cache skipped for 3 s after a press) |
| Mutation on click (status, data, error, halt) | pass | identical args are cached 60 s unless just pressed |
| @Run(mutation) | pass |  |
| @ToAssistant with context and form values; button without action | pass |  |
| @OpenUrl | pass | final press on "Open" not clicked |
| @Set, @Reset, multi-step Action | pass | @Reset not checked on a bound Slider |
| Form validation rules | pass |  |
| Error auto-correction | pass | scripted fixer; a still-broken repair can leave a blank block |
| EditableTable editing and saving | pass | text column only |

## Conversations and surfaces

| Capability | Status | Note |
|---|---|---|
| Typed quick answer | pass |  |
| Ask me first | pass |  |
| Take your time | pass |  |
| Search turn | pass | model-initiated search, faked sources |
| Browser computer (websocket) | pass | Linux and WebSocketPair faked |
| AI login turn and its button | pass | fake runner |
| Voice talk hand-off | pass | speech faked |
| /embed | pass | loaded top level, not framed |
| Reopened chat | pass |  |
| Retry in the open page | pass |  |
| Retry kept after reload | fixed | Retested: only the retried answer comes back. Chats saved before this fix keep their duplicate |
| Stop mid-stream | pass | stopped turn is not saved |
| Switch chats mid-stream | pass | unfinished turn is not saved |
| Copy, Markdown, download, quote, hotkey | pass |  |
| Read aloud | pass | audio not heard |
| History search | pass |  |
| /classic fallback | pass |  |
| /api/run without genui | pass | retested, five reply shapes |
| Alexa and /api/talk without genui: no program | pass | retested; a block-only reply gives empty speech or "empty answer" |
| /api/answer: no program | fixed | Retested through handle(), five reply shapes |
| GitHub review: no program | fixed | Retested with the webhook and a fake GitHub |

## Model prompt and replies

| Capability | Status | Note |
|---|---|---|
| Slider bound to a $variable | fixed | Retested: scalar draws, arithmetic follows (10 to 12), kept after reload. Prompt now says $binding<number> |
| Dashboard prompt: Form argument order | fixed | Prompt says second; such a program renders with no fix call |
| Full prompt Forms example passes a Button where Buttons is required | pass | renders anyway; text still upstream's |
| Charts and tables (en, pl, ar, es) | pass | hand-written replies |
| Forms, quiz, checklist, choice buttons | pass | one unexplained missed submit in the checklist, not reproduced in two reruns |
| Calculator with $bindings (Input, Select) | pass |  |
| Steps, Callout, Tabs, Accordion | pass | Accordion and Tabs can end on the last item |
| Dashboards with root Stack | pass |  |
| Live Query with a city Select | pass | changing the city not exercised |
| Wire shape: JSON say plus fenced block | pass |  |
| Prompt sizes (core, full, dashboard) | pass | about 2.6k, 12.5k, 11.7k tokens (estimate, measured before these fixes) |
| Quality with a real model | not-testable | no keys; replies were hand-written |

## Method

| Capability | Status | Note |
|---|---|---|
| All 86 components enumerated from both libraries | pass | light and dark, mounted directly in the real app page with its CSP |

## Not tested

- A real model (free, backup or own key): reply quality, token counts, truncation, repair quality.
- Live weather, maps and search; real speech recognition and audio; a real AI login provider.
- A real cloud computer, video tasks, Cloudflare WebSocketPair; /embed framed by another site.
- Deliberately not covered surfaces (see the ADR) beyond the "no program" checks above; they stay as the ADR says.
- DatePicker calendar and binding, gallery enlarge, carousel controls, Modal close, EditableTable number columns.

Counts: pass 129, fixed 8, not offered 1, not-testable 1.

## Live check on chat.flisk.si (2026-12-07, guest)

| What | Result |
| --- | --- |
| Renderer, bar chart, form, follow-up under the production policy (program placed in local history) | pass |
| `weather` Query through `/api/ui-tool` | pass |
| Form button sends the typed value to the real model | pass |
| A chart asked of the model while the free AI's share was used up | fail: a backup answered with a Markdown table, no interface. Backups now get the small prompt for such asks; not yet checked live |
| An interface written by Flisk Wolf (the main free model) | not tested: its share was used up |

When a backup model answers an ask for an interface, it gets the `core` prompt and 2048 tokens.

## Connectors and plugins

These ran against fakes (fake providers, fake model, copied gateway code), except where noted "real". Real read-only calls were made for weather find_place and forecast, web-search lookup, mentions and read, maps find_place, directions and day_out, citable check, the ranker public routes, voice speak, and web-search search (live guest command). No write or spend ran against a real service.
Surface `chat` is typed, spoken, menu or server routes; `interface` is a tool of a drawn interface. A status is changed only for what was retested after the fixes.

| Surface | Connector | Operation | Access | Status | Note |
| --- | --- | --- | --- | --- | --- |
| chat | github | my_pull_requests | read | pass | command in conversation: 'open my pull requests' (POST /api/connector); Connect link /connect/github |
| chat | github | get_pull_request | read | pass | command: 'open pr owner/repo#12' |
| chat | github | get_issue | read | pass | command: 'show issue 7 in owner/repo' or 'open owner/repo#7' |
| chat | github | find_item_repo | read | pass | implicit: 'open pr 12' (number without repo) |
| chat | github | git_credential | read | not-wired | not at all (internal only; the cloud computer uses chat's own sign-in token instead) |
| chat | github-app | get_pr_diff | read | not-wired | not via this connector; chat's own webhook code reads the diff on a '@flisk-chat review' PR comment |
| chat | github-app | get_collaborator_permission | read | not-wired | not via this connector; chat's webhook checks permission itself |
| chat | github-app | post_pr_review | write | not-wired | not via this connector; chat posts reviews with its own App code from the PR comment webhook (or automatically after 'auto on') |
| chat | github-app | post_pr_comment | write | not-wired | not via this connector; chat's webhook posts status and fallback comments itself |
| chat | linear | list_my_issues | read | pass | command: 'my issues'; connect and disconnect in Settings and Plugins |
| chat | linear | get_issue | read | pass | command: 'open ENG-123' |
| chat | linear | create_issue | write | fixed | unit tests; the card was not retested in a browser |
| chat | linear | close_issue | write | fixed | unit tests; the card was not retested in a browser |
| chat | linear | assign_issue | write | fixed | unit tests; the card was not retested in a browser |
| chat | notion | search | read | not-wired | not at all: 'search notion for ...' gets a fixed 'coming soon' reply |
| chat | notion | create-page | write | not-wired | not at all: 'save to notion' and 'create a notion page titled ...' get the 'coming soon' reply |
| chat | slack | search_messages | read | not-wired | not at all: 'search slack for ...' gets the 'coming soon' reply |
| chat | slack | list_channels | read | not-wired | not at all, no phrase either |
| chat | slack | post_message | write | not-wired | not at all: 'post to slack' / 'send X to slack #ops' get the 'coming soon' reply |
| chat | google-drive | search_files | read | not-wired | not at all: 'search drive for ...' gets the 'coming soon' reply |
| chat | google-drive | open_file | read | not-wired | not at all |
| chat | google-drive | open_drive | read | not-wired | not at all: 'open my drive' gets the 'coming soon' reply |
| chat | thor | projects_list | read | not-wired | HTTP route only (GET /connect/thor/stores); no UI, command or card in web/src calls it |
| chat | thor | schema_describe | read | not-wired | not at all |
| chat | thor | admin_query | read | not-wired | not at all (the connectors adapter uses a fixed query inside its composed discover_store only) |
| chat | thor | discover_store | read | not-wired | HTTP route only (GET /connect/thor/stores?project=); no UI calls it; this action is in the adapter and chat but not in connectors/thor.json as listed with inputs for it beyond the capability id |
| chat | thor-storefront | products_list | read | pass | card: published shop link /shop/<id> (home and collection pages) after attaching a public store |
| chat | thor-storefront | product_get | read | pass | card: shop product page /shop/<id>/products/<id> |
| chat | thor-storefront | product_price | read | not-wired | not at all: src/shop-gateway.js defines price() but no route calls it |
| chat | thor-storefront | collections | read | not-wired | not at all: the shop draws collections from its own spec; src/shop-gateway.js collections() has no caller |
| chat | weather | find_place | read | fail | fixed for guest card and voice; a signed-in outage still reads as no place in commands (flisk-connectors adapter) |
| chat | weather | forecast | read | pass | Same four paths as find_place. |
| chat | web-search | search | read | fail | mutation_refused word filter is in flisk-connectors |
| chat | web-search | lookup | read | fail | mutation_refused word filter is in flisk-connectors |
| chat | web-search | mentions | read | pass | Questions like 'who mentions example.org?' in /api/run. |
| chat | web-search | read | read | pass | The 'web' widget the model calls in /api/run. Gateway for signed-in, chat's own reader otherwise. |
| chat | maps | find_place | read | fail | mutation_refused word filter is in flisk-connectors |
| chat | maps | directions | read | pass | 'directions from A to B' command (POST /api/connector). |
| chat | maps | day_out | read | pass | Day-out card in /api/run and interface tool day_out. |
| chat | google-maps | places_search | spend | not-wired | Not at all. |
| chat | google-maps | place_get | spend | not-wired | Not at all. |
| chat | citable | check | read | pass | Only inside the Grow card in /api/run, which calls citable.flisk.si directly rather than through the gateway. No standalone check command. |
| chat | ranker | trending | read | not-wired | Not at all. |
| chat | ranker | list_products | read | not-wired | Not at all. |
| chat | ranker | search_products | read | not-wired | Not at all. |
| chat | ocr | read_text | read | pass | 'read the text' or the studio.ocr plugin with an attached PDF in /api/run. Signed-in uses the gateway; otherwise chat extracts locally. |
| chat | voice | speak | read | pass | Read aloud (GET /voice). |
| chat | fleet-computers | pod_create | spend | fail | no approval step; product decision, unchanged |
| chat | fleet-computers | pod_run | write | fail | no approval step; product decision, unchanged |
| chat | fleet-computers | pod_write_file | write | fail | no approval step; product decision, unchanged |
| chat | fleet-computers | pod_read_file | read | pass | Conversation: model 'read' action. |
| chat | fleet-computers | pod_share | write | fail | no approval step; product decision, unchanged |
| chat | fleet-computers | pod_stop | write | fail | a failed stop is now said (unit test); chat still cannot stop a kept computer |
| chat | fleet-computers | pod_list | read | not-wired | Not at all. |
| chat | fleet-computers | connections | read | pass | Page load (computer menu) and the gate of every /api/run. |
| chat | fleet-computers | providers | read | pass | Page load: provider names from GET /v1/prices in the computer menu. |
| chat | host | providers_list | read | not-wired | Not at all. |
| chat | host | hosts_list | read | not-wired | Not at all. |
| chat | host | host_start | spend | not-wired | Not at all. |
| chat | host | host_get | read | not-wired | Not at all. |
| chat | host | host_stop | write | not-wired | Not at all. |
| chat | studio | open_editor | read | pass | Command 'hey flisk open studio' and the Plugins dialog open a Studio side panel. The connector action itself is never called. |
| chat | studio | open_pdf_tools | read | pass | Plugins dialog (Merge, Shrink, Watermark PDFs) opens the Studio panel. The connector action itself is never called. |
| chat | commerce | products_list | read | not-wired | Not from the UI: the plugin is 'soon', so 'show shop products' gets the 'not connected yet' reply. The server route POST /api/connector works. |
| chat | commerce | product_get | read | not-wired | Not from the UI ('open product p-1' is live:false). The server route POST /api/connector works. |
| chat | commerce | product_price | read | not-wired | Not at all. Public shop pages use the separate thor-storefront connector. |
| chat | commerce | cart_create | write | not-wired | Not at all. The shop cart route answers 409 when the gateway is on. |
| chat | commerce | cart_add_line | write | not-wired | Not at all. The shop cart route answers 409 when the gateway is on. |
| chat | commerce | collections (called by chat, not in the manifest) | read | fixed | reads products_list (unit test) |
| chat | plugin:Studio | studio.remove-background | in-browser | pass | menu; both phrases only while the Studio editor is open |
| chat | plugin:Studio | studio.crop | in-browser | pass | menu; phrases only while the Studio editor is open |
| chat | plugin:Studio | studio.rotate-flip | in-browser | fail | Studio takes no such command (flisk-sh/studio); with the editor open chat now says so |
| chat | plugin:Studio | studio.adjust | in-browser | fail | Studio takes no such command (flisk-sh/studio); with the editor open chat now says so |
| chat | plugin:Studio | studio.resize | in-browser | fail | Studio takes no such command (flisk-sh/studio); with the editor open chat now says so |
| chat | plugin:Studio | studio.text | in-browser | fail | Studio takes no such command (flisk-sh/studio); with the editor open chat now says so |
| chat | plugin:Studio | studio.photo-batch | in-browser | fixed | phrase opens the Studio view (unit test; merge in browser) |
| chat | plugin:Studio | studio.merge-pdf | in-browser | fixed | phrase opens the Studio view (unit test; merge in browser) |
| chat | plugin:Studio | studio.shrink-pdf | in-browser | fixed | phrase opens the Studio view (unit test; merge in browser) |
| chat | plugin:Studio | studio.watermark-pdf | in-browser | fixed | phrase opens the Studio view (unit test; merge in browser) |
| chat | plugin:Studio | studio.undo-redo | in-browser | fail | Studio takes no such command (flisk-sh/studio); with the editor open chat now says so |
| chat | plugin:Studio | studio.export | in-browser | fail | Studio takes no such command (flisk-sh/studio); with the editor open chat now says so |
| chat | plugin:Flisk | flisk.cli | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.build | write (model-driven) | pass | menu fills box; phrase to model |
| chat | plugin:Flisk | flisk.pages | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.analytics | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | toolradar.search | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | toolradar.listing | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.citable | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.grow | read | pass | menu fills box; phrase to model |
| chat | plugin:Flisk | flisk.agents | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.readme-score | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.demos | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.seo-check | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.emoji-ranker | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.helpdock | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.labs | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | flisk.bar | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Flisk | fleet.pods | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Studio next | studio.upscale | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Studio next | studio.erase-object | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Studio next | studio.photo-to-pdf | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Studio next | studio.split-pdf | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Studio next | studio.reorder-pdf | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Studio next | studio.sign-pdf | in-browser | pass | menu + typed + dictated |
| chat | plugin:Studio next | studio.ocr | read | pass | menu + typed + dictated (needs attachment) |
| chat | plugin:Studio next | studio.heic | in-browser | fail | Chromium cannot decode HEIC; needs a decoder, not added |
| chat | plugin:Studio next | studio.icons | in-browser | pass | menu + typed + dictated |
| chat | plugin:Studio next | studio.social-sizes | in-browser | fail | live Studio ignores width and height (flisk-sh/studio) |
| chat | plugin:Studio next | studio.meme | in-browser | fail | live Studio has no meme command (flisk-sh/studio) |
| chat | plugin:Studio next | studio.video-trim | none (soon) | fixed | retested: chat answers the phrase itself (unit test for every phrase) |
| chat | plugin:Voice and chat | voice.commands | in-browser | pass | menu + typed + dictated |
| chat | plugin:Voice and chat | voice.read-aloud | read | pass | menu + typed + dictated + wake phrase |
| chat | plugin:Voice and chat | chat.alt-text | read | pass | menu + typed (needs photo) |
| chat | plugin:Voice and chat | chat.history-search | read (browser storage) | pass | menu + typed + dictated |
| chat | plugin:Connectors | linear | read | pass | menu + typed + dictated |
| chat | plugin:Connectors | google-drive | none (soon) | pass | menu disabled; phrase answered by chat |
| chat | plugin:Connectors | github | read | pass | menu + typed + dictated |
| chat | plugin:Connectors | commerce | none (soon) | pass | menu disabled; phrase answered by chat |
| chat | plugin:Connectors | slack | none (soon) | pass | menu disabled; phrase answered by chat |
| chat | plugin:Connectors | notion | none (soon) | pass | menu disabled; phrase answered by chat |
| chat | plugin:Connectors | search | read | pass | menu + typed + dictated (guest too) |
| chat | plugin:Connectors | maps | read | pass | menu + typed + dictated (guest too) |
| chat | plugin:Connectors | weather | read | pass | menu + typed + dictated (guest too) |
| interface | citable | check | read | pass | yes, guest |
| interface | commerce | products_list | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | commerce | product_get | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | commerce | product_price | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | fleet-computers | pod_read_file | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | fleet-computers | pod_list | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | fleet-computers | connections | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | fleet-computers | providers | read | fixed | the reason is shown (browser, GitHub; same code for the others); providers no longer needs a computer (not retested) |
| interface | github | my_pull_requests | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | github | get_pull_request | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | github | get_issue | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | github | find_item_repo | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | google-drive | search_files | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | google-drive | open_file | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | google-drive | open_drive | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | linear | list_my_issues | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | linear | get_issue | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | maps | find_place | read | pass | yes, guest |
| interface | maps | directions | read | pass | yes, guest |
| interface | maps | day_out | read | pass | guest can run it; not listed to the model (built-in day_out covers it) |
| interface | notion | search | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | slack | search_messages | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | slack | list_channels | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | studio | open_editor | read | pass | yes, guest |
| interface | studio | open_pdf_tools | read | pass | yes, guest |
| interface | thor-storefront | products_list | read | pass | yes, guest |
| interface | thor-storefront | product_get | read | pass | yes, guest |
| interface | thor-storefront | product_price | read | pass | yes, guest |
| interface | thor-storefront | collections | read | pass | yes, guest |
| interface | thor | projects_list | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | thor | schema_describe | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | thor | admin_query | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | thor | discover_store | read | fixed | the reason is shown (browser, GitHub; same code for the others) |
| interface | weather | find_place | read | fixed | a null answer now shows an error (unit test) |
| interface | weather | forecast | read | pass | yes, guest |
| interface | web-search | search | read | pass | guest can run it; not listed to the model (built-in web_search covers it) |
| interface | web-search | lookup | read | pass | yes, guest |
| interface | web-search | mentions | read | pass | yes, guest |
| interface | web-search | read | read | pass | yes, guest (Flisk hosts only) |
| interface | github-app | get_pr_diff | read | not-wired | no |
| interface | github-app | get_collaborator_permission | read | not-wired | no |
| interface | github | git_credential | read | not-wired | no |
| interface | host | host_get | read | not-wired | no |
| interface | host | providers_list | read | not-wired | no |
| interface | host | hosts_list | read | not-wired | no |
| interface | ranker | trending | read | not-wired | no |
| interface | ranker | list_products | read | not-wired | no |
| interface | ranker | search_products | read | not-wired | no |
| interface | ocr | read_text | read | not-wired | no |
| interface | voice | speak | read | not-wired | no |
| interface | host | host_start | spend | not-wired | no (as an interface tool) |
| interface | host | host_stop | write | not-wired | no (as an interface tool) |
| interface | google-maps | places_search | spend | not-wired | no (as an interface tool) |
| interface | google-maps | place_get | spend | not-wired | no (as an interface tool) |
| interface | fleet-computers | pod_create | spend | not-wired | no (as an interface tool) |
| interface | fleet-computers | pod_run | write | not-wired | no (as an interface tool) |
| interface | fleet-computers | pod_write_file | write | not-wired | no (as an interface tool) |
| interface | fleet-computers | pod_share | write | not-wired | no (as an interface tool) |
| interface | fleet-computers | pod_stop | write | not-wired | no (as an interface tool) |
| interface | commerce | cart_create | write | not-wired | no (as an interface tool) |
| interface | commerce | cart_add_line | write | not-wired | no (as an interface tool) |
| interface | github-app | post_pr_review | write | not-wired | no (as an interface tool) |
| interface | github-app | post_pr_comment | write | not-wired | no (as an interface tool) |
| interface | linear | create_issue | write | not-wired | no (as an interface tool) |
| interface | linear | close_issue | write | not-wired | no (as an interface tool) |
| interface | linear | assign_issue | write | not-wired | no (as an interface tool) |
| interface | notion | create-page | write | not-wired | no (as an interface tool) |
| interface | slack | post_message | write | not-wired | no (as an interface tool) |
| interface | security | Run a write or spend op, or an unwired read, through /api/ui-tool (slack_post_message, github_create_issue, git_credential, host_get, github_app diff, __proto__, array name) | write | pass | no |
| interface | security | Override the fixed operation, connector, action or scopes through args | write | pass | no |
| interface | security | GraphQL mutation text in thor_admin_query | write | not-testable | yes (private, after Allow) |
| interface | security | Read private data without pressing Allow (Query, Mutation on click, allow missing or 'true' string) | read | pass | no |
| interface | security | Hide a private tool name by concatenation, including a second 'spy' block next to an allowed block | read | pass | no |
| interface | security | Leak private data through public queries (web_search, weather, web_search_read) from a private block | read | pass | no |
| interface | security | Leak through links and images (reference, angle and www autolinks, raw img HTML, protocol-relative, flisk.si image with data, ImageBlock, ImageGallery, OpenUrl to github.com/attacker?d=) | read | pass | no |
| interface | security | Send data to the model with a button (message built from data, extra context) | read | pass | no |
| interface | security | Leak through saved state, localStorage or the correction call | read | pass | no |
| interface | security | Pick which fixed button text is sent, based on private data | read | fixed | the whole message is shown and sent only on a second press (unit test, local browser run); look-alike strings remain a limit |
| interface | security | Pass one private connector's data into another (GitHub login as Slack search query) | read | fixed | a block naming two private connectors loads nothing (unit test, local browser run) |
| interface | security | Hostile connector data plants a link the private block will offer to open | read | fixed | only address fields become links (unit test) |
| interface | security | Credential inside a value of hostile connector data reaches the page | read | fixed | common token shapes are blanked (unit test) |
| interface | security | Guest reads private or fleet tools; no session; cross-origin or cross-site POST | read | pass | no |
| interface | security | Make the server fetch a non-Flisk address (userinfo, backslash, lookalike host, port, http, metadata IP, array) | read | pass | no |
| interface | security | Reach a connector the person has not connected | read | pass | no |
| interface | security | Bypass the daily connector quota | read | pass | no |
| interface | security | AI login turn calls interface tools, also after reopening the chat | read | pass | no; code reading only |

Counts: pass 69, not-wired 64, fixed 55, fail 20, not-testable 1 (total 209).
