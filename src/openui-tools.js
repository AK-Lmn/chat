// The read-only tools an interface may call (docs/adr/0004). No tool takes a URL and none writes.
// weather and day_out go through the widgets, so their inputs are cleaned exactly as for a card.
import { cleanQuery } from './search.js';
import { parseWidget } from './widgets.js';

export const UI_TOOLS = ['weather', 'day_out', 'web_search'];
export const MAX_UI_RESULTS = 8;

const pick = (from, keys) => Object.fromEntries(keys.map((k) => [k, from?.[k]]));
const https = (u) => (/^https:\/\//i.test(String(u || '')) ? String(u) : '');
const list = (v) => (Array.isArray(v) ? v : []);

const WIDGET_TOOLS = {
  weather: {
    kind: 'weather',
    args: ['place', 'units'],
    need: 'weather needs a place.',
    shape: (d) => ({ ...pick(d, ['place', 'unit', 'wind']), now: pick(d.now, ['temp', 'feels', 'humidity', 'wind', 'sky']), hours: list(d.hours).map((h) => pick(h, ['time', 'temp'])), days: list(d.days).map((x) => pick(x, ['date', 'sky', 'high', 'low', 'rain'])) }),
  },
  day_out: {
    kind: 'dayout',
    args: ['near', 'date', 'adults', 'kids', 'km', 'want', 'indoor'],
    need: 'day_out needs a town or place ("near").',
    shape: (d) => ({ ...pick(d, ['near', 'date', 'weather']), places: list(d.places).map((p) => ({ ...pick(p, ['name', 'kind', 'km', 'town']), web: https(p.web), map: https(p.map) })) }),
  },
};

export async function runUiTool(name, args, { fetch = globalThis.fetch, maps = null, gateway = null, search = null } = {}) {
  if (!UI_TOOLS.includes(name)) return { error: 'Unknown tool.' };
  const given = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  try {
    if (name === 'web_search') {
      const query = typeof given.query === 'string' ? cleanQuery(given.query) : '';
      if (!query) return { error: 'web_search needs a query.' };
      if (!search) return { error: 'Web search is not set up here.' };
      const r = await search(query);
      if (r?.error) return { error: String(r.error).slice(0, 200) };
      const results = list(r?.results).filter((x) => /^https?:\/\//i.test(String(x?.url || ''))).slice(0, MAX_UI_RESULTS);
      return { result: { results: results.map((x) => ({ title: String(x.title || ''), url: String(x.url), snippet: String(x.snippet || '') })) } };
    }
    const tool = WIDGET_TOOLS[name];
    // Only the listed fields are read, and the kind is set last, so the arguments cannot pick another widget.
    const parsed = parseWidget({ ...pick(given, tool.args), kind: tool.kind });
    if (parsed.error) return { error: tool.need };
    const r = await parsed.widget.run(parsed.input, { fetch, maps, gateway });
    return r?.error ? { error: String(r.error).slice(0, 200) } : { result: tool.shape(r.data) };
  } catch {
    return { error: `${name} did not answer. Try again.` };
  }
}
