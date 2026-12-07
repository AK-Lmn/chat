// Query and Mutation reach the Worker's allowlisted read-only tools and nothing else (docs/adr/0004).
import {CONNECTOR_TOOLS} from '../../../src/ui-tools.generated.js';

export const TOOL_NAMES = ['weather', 'day_out', 'web_search', ...Object.keys(CONNECTOR_TOOLS)];
export const isPrivateTool = (name) => !!CONNECTOR_TOOLS[name]?.private;
// Answers are reused this long, so redraws and blocks that ask the same thing share one call. A Refresh button or a
// refreshInterval is asked again after it, so a self-refreshing query costs at most one call a minute.
const KEEP_MS = 60_000;
// Anything asked this soon after a press is the person asking (a Refresh button), and gets a new answer.
const PRESS_MS = 3000;
const COOL_MS = 5 * 60_000;
const WINDOW_MS = 10 * 60_000;
const MAX_CALLS = 30;
// A Query can refresh itself every second. Each call is on the person's daily quota, so an idle tab stops asking.
const IDLE_MS = 15 * 60_000;
const MAX_FAILS = 3;

// When the person last did something on the page. Without a page (tests, a server render) they count as present.
function watchInput() {
  if (!globalThis.document) return () => Infinity;
  let last = Date.now();
  for (const type of ['pointerdown', 'keydown', 'touchstart']) document.addEventListener(type, () => { last = Date.now(); }, true);
  return () => last;
}

const stable = (v) => JSON.stringify(v, (_, o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))) : o));

export function createTools({fetch = (...a) => globalThis.fetch(...a), now = Date.now, lastInput = watchInput()} = {}) {
  const cache = new Map();
  let calls = [];

  async function ask(name, args) {
    const res = await fetch('/api/ui-tool', {method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'}, body: JSON.stringify({name, args, ...(isPrivateTool(name) ? {allow: true} : {})})});
    if (res.status === 429) throw new Error('Too many requests. Try again later.');
    if (!res.ok) throw new Error(`The tool failed (${res.status}).`);
    const data = await res.json();
    if (data.error) throw new Error(String(data.error));
    return data.result;
  }

  function call(name, args = {}) {
    const key = `${name} ${stable(args)}`;
    const at = now();
    const hit = cache.get(key);
    if (hit?.failedAt !== undefined) {
      // Asked again only after the person did something since it failed (Retry is a press), and not endlessly.
      if (lastInput() <= hit.failedAt || (hit.fails >= MAX_FAILS && at - hit.failedAt < COOL_MS)) return hit.result;
    } else if (hit) {
      const input = lastInput();
      const pressed = Number.isFinite(input) && input > hit.at && at - input < PRESS_MS;
      if (!pressed && (at - hit.at < KEEP_MS || at - input >= IDLE_MS)) return hit.result;
    }
    calls = calls.filter((t) => at - t < WINDOW_MS);
    // Over the limit an earlier answer stays on screen rather than becoming an error.
    if (calls.length >= MAX_CALLS && hit && hit.failedAt === undefined) return hit.result;
    if (calls.length >= MAX_CALLS) return Promise.reject(new Error('Too many requests. Try again in a few minutes.'));
    calls.push(at);
    const result = ask(name, args);
    const entry = {at, result};
    const fails = hit?.fails || 0;
    cache.set(key, entry);
    result.catch(() => { entry.failedAt = now(); entry.fails = fails + 1; });
    return result;
  }

  return Object.fromEntries(TOOL_NAMES.map((name) => [name, (args) => call(name, args)]));
}
