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
