// Writes src/openui-prompt.generated.js (committed: the Worker code must import without a web build) from the official libraries (docs/adr/0004).
// core: visuals, forms and follow-ups. full: the whole chat library with state and tools. dashboard: root Stack.
import {writeFileSync} from 'node:fs';
import {generateSystemPrompt} from '@openuidev/react-lang';
import {openuiChatLibrary, openuiChatPromptOptions, openuiLibrary, openuiPromptOptions} from '@openuidev/react-ui/genui-lib';

const PREAMBLE = 'OpenUI Lang draws an interface inside a chat answer. The rules below describe the program inside the openui-lang block.';

const OWN_RULES = [
  'Use real numbers from the conversation or from results you have read; label any example numbers as examples.',
  'Image addresses may only start with data:image/, /i/ or https://flisk.si/.',
];
// Upstream rules and notes that ask for made-up data or outside pictures.
const BANNED = /picsum|publicly accessible image|realistic\/plausible data/i;

const str = {type: 'string'};
const num = {type: 'number'};
const bool = {type: 'boolean'};
const obj = (properties, required = []) => ({type: 'object', properties, required});
const list = (properties) => ({type: 'array', items: obj(properties, Object.keys(properties))});
const out = (properties) => obj(properties, Object.keys(properties));
const tool = (name, description, inputSchema, outputSchema) => ({name, description, inputSchema, outputSchema, annotations: {readOnlyHint: true}});

// The contract of src/openui-tools.js.
const TOOLS = [
  tool('weather', 'Weather now, the next hours and the next days for a place. units is "c" or "f".',
    obj({place: str, units: str}, ['place']),
    out({place: str, unit: str, wind: str, now: out({temp: num, feels: num, humidity: num, wind: num, sky: str}),
      hours: list({time: str, temp: num}), days: list({date: str, sky: str, high: num, low: num, rain: num})})),
  tool('day_out', 'Places for a day out near a town, with the weather that day.',
    obj({near: str, date: str, adults: num, kids: num, km: num, want: str, indoor: bool}, ['near']),
    out({near: str, date: str, weather: str, places: list({name: str, kind: str, km: num, town: str, web: str, map: str})})),
  tool('web_search', 'Web search, at most 8 results.',
    obj({query: str}, ['query']),
    out({results: list({title: str, url: str, snippet: str})})),
];

const CORE = new Set(['Card', 'CardHeader', 'TextContent', 'Callout', 'Table', 'Col', 'BarChart', 'LineChart', 'PieChart', 'Series',
  'Form', 'FormControl', 'Input', 'TextArea', 'Select', 'SelectItem', 'DatePicker', 'Slider', 'RadioGroup', 'RadioItem',
  'CheckBoxGroup', 'CheckBoxItem', 'Button', 'Buttons', 'FollowUpBlock', 'FollowUpItem', 'Steps', 'StepsItem', 'Tabs', 'TabItem']);

const CORE_EXAMPLE = `Example (form):

root = Card([head, form])
head = CardHeader("Book a table")
form = Form("booking", btns, [name, size])
btns = Buttons([send])
send = Button("Book", @ToAssistant("Book with these details"), "primary")
name = FormControl("Name", Input("name", "Your name", "text", {required: true}))
size = FormControl("People", Select("people", [SelectItem("2", "2"), SelectItem("4", "4")]))`;

// A password field is refused by the renderer, so it is not offered. A bound Slider holds one number (the patch in
// web/patches), as the $variable rules say, not upstream's list.
const clean = (signature) => signature.replace(/ \| "password"/g, '').replace(/(Slider\(.*value\?: \$binding<)number\[\]>/, '$1number>');

// Slice draws nothing: PieChart takes plain labels and values.
const UNOFFERED = new Set(['Slice']);

const prepare = (spec) => ({
  ...spec,
  components: Object.fromEntries(Object.entries(spec.components).filter(([name]) => !UNOFFERED.has(name))
    .map(([name, c]) => [name, {...c, signature: clean(c.signature)}])),
  componentGroups: spec.componentGroups.map((g) => ({...g, components: g.components.filter((n) => !UNOFFERED.has(n)), notes: g.notes?.filter((n) => !BANNED.test(n))})),
});

function coreSpec(spec) {
  const dropped = Object.keys(spec.components).filter((n) => !CORE.has(n));
  const mentions = new RegExp(`\\b(?:${dropped.join('|')}|MetricIndicator|sources|image|card-block|KPI|Save Changes|nest Form|For forms)\\b`, 'i');
  const names = new Set(dropped);
  const trim = (signature) => signature
    // Unions of component names: keep the core ones.
    .replace(/\(([A-Za-z]+(?: \| [A-Za-z]+)+)\)\[\]/g, (_, u) => `(${u.split(' | ').filter((n) => !names.has(n)).join(' | ')})[]`)
    .replace(/(input: )([A-Za-z]+(?: \| [A-Za-z]+)+)/, (_, key, u) => key + u.split(' | ').filter((n) => !names.has(n)).join(' | '))
    // The rules object is long and repeats on every field; the Forms note explains it once.
    .replace(/rules\?: \{[^}]*\}/g, 'rules?: object')
    .replace(/, sources\?: \{[^}]*\}\[\]/, '')
    // core has no state.
    .replace(/, (?:visible|value)\?: \$binding<(?:[^<>]|<[^<>]*>)*>/g, '');
  return {
    ...spec,
    components: Object.fromEntries(Object.entries(spec.components).filter(([n]) => CORE.has(n))
      .map(([n, c]) => [n, {signature: trim(c.signature), description: {Card: 'Vertical container for the whole interface', Callout: 'Callout banner'}[n] ?? c.description}])),
    componentGroups: spec.componentGroups
      .map((g) => ({...g, components: g.components.filter((n) => CORE.has(n)), notes: g.notes?.filter((n) => !mentions.test(n))}))
      .filter((g) => g.components.length),
    mentions,
  };
}

// Upstream examples with outside addresses would teach the model to invent them.
const ownExamples = (examples) => examples.filter((e) => !/https?:\/\//.test(e));

function swap(text, from, to) {
  if (!from.test(text)) throw new Error(`upstream prompt changed: ${from} not found`);
  return text.replace(from, () => to);
}

function withTools(library, options) {
  let text = generateSystemPrompt({library, promptOptions: {...options, tools: TOOLS, toolCalls: true, bindings: true}});
  // Upstream tells the model to call tools before it writes, and that Mutation writes. Neither is true here.
  text = swap(text, /## Data Workflow[\s\S]*?(?=## Available Tools)/, '');
  text = swap(text, /## Mutation — Write Operations\n\nExecute state-changing tool calls \(create, update, delete\)\./,
    '## Mutation — A Read On Click\n\nRuns a read-only tool when the person clicks; no tool writes.');
  text = swap(text, /for read operations or Mutation\(\) for write operations\.[^\n]*/, 'to load data, or Mutation() to load it on a click.');
  return swap(text, /use realistic mock data instead of fabricating a tool call/, 'use clearly labelled example data instead of fabricating a tool call');
}

const options = (upstream, rules = upstream.additionalRules, examples = ownExamples(upstream.examples), own = OWN_RULES) => ({
  preamble: PREAMBLE,
  examples,
  additionalRules: [...rules.filter((r) => !BANNED.test(r)), ...own],
});

const chat = prepare(openuiChatLibrary.toSpec());
const {mentions, ...small} = coreSpec(chat);
const chatExamples = ownExamples(openuiChatPromptOptions.examples);

const PROMPTS = {
  core: generateSystemPrompt({library: small, promptOptions: {
    ...options(openuiChatPromptOptions, openuiChatPromptOptions.additionalRules.filter((r) => !mentions.test(r)),
      [...chatExamples.filter((e) => /^Example \d+ — Table/.test(e)), CORE_EXAMPLE], OWN_RULES.slice(0, 1)),
    toolCalls: false, bindings: false,
  }}),
  full: withTools(chat, options(openuiChatPromptOptions)),
  // Upstream's dashboard rule contradicts Form(name, buttons, fields).
  dashboard: swap(withTools(prepare(openuiLibrary.toSpec()), options(openuiPromptOptions)),
    /as the third Form argument/, 'as the second Form argument'),
};

writeFileSync(new URL('../src/openui-prompt.generated.js', import.meta.url),
  '// GENERATED by web/gen-openui-prompt.mjs. Do not edit by hand.\nexport const PROMPTS = ' + JSON.stringify(PROMPTS) + ';\n');
