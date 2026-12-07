// The connector reads an interface may call (docs/adr/0004). The list is generated from the connector manifests. Every call
// goes to connectors.flisk.si with a token whose only scope is "read", so nothing here can write or spend.
import { stripTracking } from './connectors.js';
import { connections, gatewayOn, readAction, usesGateway } from './connectors-gateway.js';
import { fleetClient } from './fleet.js';
import { relevantUiTools } from './openui-prompt.js';
import { CONNECTOR_TOOLS } from './ui-tools.generated.js';
import { CITABLE_URL } from './widgets.js';

export const connectorTool = (name) => (typeof name === 'string' && Object.hasOwn(CONNECTOR_TOOLS, name) ? CONNECTOR_TOOLS[name] : null);

// An operation that takes an address reads Flisk's own sites only. Model text must not make a server fetch any other.
export const UI_URL_HOSTS = ['flisk.si', 'www.flisk.si', 'chat.flisk.si', 'citable.flisk.si', 'maps.flisk.si', 'pages.flisk.si', 'ranker.flisk.si', 'search.flisk.si', 'studio.flisk.si'];

// https, one of those hosts, no port, no user name; the query and fragment are dropped. Anything else is ''.
export function ownUrl(value) {
  try {
    const u = new URL(String(value));
    if (u.protocol !== 'https:' || u.port || u.username || u.password || !UI_URL_HOSTS.includes(u.hostname)) return '';
    return `${u.origin}${u.pathname}`;
  } catch {
    return '';
  }
}

const plainText = (s, n) => String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, n);
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const primitive = (v) => (typeof v === 'string' ? plainText(v, 500) : typeof v === 'boolean' || Number.isFinite(v) ? v : undefined);
const flat = (v) => Object.fromEntries(Object.entries(v).slice(0, 20).map(([k, x]) => [k, primitive(x)]).filter(([, x]) => x !== undefined));

// Only the manifest's own inputs, in plain shapes. The connector checks what each one must hold. { args } or { error }.
export function cleanArgs(spec, given) {
  const from = isPlain(given) ? given : {};
  const args = {};
  for (const { name, url } of spec.args) {
    const v = Object.hasOwn(from, name) ? from[name] : undefined;
    if (v === undefined || v === null || v === '') continue;
    if (url) {
      const address = ownUrl(v);
      if (!address) return { error: 'An interface can only read Flisk\'s own pages (https://flisk.si and its sites).' };
      args[name] = address;
    } else if (typeof v === 'string') {
      args[name] = plainText(v, name === 'query' ? 8000 : 2000);
    } else if (Array.isArray(v)) {
      args[name] = v.slice(0, 50).map((x) => (isPlain(x) ? flat(x) : primitive(x))).filter((x) => x !== undefined);
    } else if (isPlain(v)) {
      const json = JSON.stringify(v);
      if (json.length > 4000) return { error: `${name} is too long.` };
      args[name] = JSON.parse(json);
    } else if (primitive(v) !== undefined) {
      args[name] = v;
    }
  }
  return { args: { ...args, ...spec.fixed } };
}

// A field that could carry a credential never reaches the page, whatever the connector sent.
const SECRET_KEY = /token|secret|password|passwd|api[_-]?key|private[_-]?key|authorization|credential|cookie|grant|^__proto__$/i;
const URL_KEY = /(?:url|link|href|src|image|web|map)$/i;
const LONG_KEY = /^(?:text|body|description|content|diff|output)$/;
// A credential written inside a value (a pasted token in a message or a file) is blanked too.
const SECRET_TEXT = /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|lin_(?:api|oauth)_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})/g;
const MAX_ITEMS = 200;
const MAX_JSON = 200_000;

export function cleanResult(value, key = '', depth = 0) {
  if (typeof value === 'string') {
    if (URL_KEY.test(key) && value) return stripTracking(value);
    return plainText(value.replace(SECRET_TEXT, '[hidden]'), LONG_KEY.test(key) ? 8000 : 2000);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (!value || typeof value !== 'object' || depth > 8) return null;
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((x) => cleanResult(x, key, depth + 1));
  return Object.fromEntries(Object.entries(value).filter(([k]) => !SECRET_KEY.test(k)).slice(0, 100).map(([k, v]) => [k, cleanResult(v, k, depth + 1)]));
}

// Thor's reads are MCP tool answers: the JSON is in structuredContent or in the first text part.
function unwrapMcp(data) {
  if (!isPlain(data) || (data.structuredContent === undefined && !(Array.isArray(data.content) && data.content.every((c) => c?.type)))) return { data };
  const text = Array.isArray(data.content) ? data.content.find((c) => c?.type === 'text')?.text : undefined;
  if (data.isError) return { error: plainText(text || 'nothing found', 200) };
  if (data.structuredContent !== undefined) return { data: data.structuredContent };
  try {
    return { data: JSON.parse(text) };
  } catch {
    return { data: { text: String(text ?? '') } };
  }
}

function finish(spec, raw) {
  const m = unwrapMcp(raw);
  if (m.error) return { error: m.error };
  const data = m.data === undefined ? null : m.data;
  // Some adapters answer null for an outage too, so an empty card would hide it.
  if (data === null) return { error: `${spec.label} found nothing, or did not answer.` };
  const clean = cleanResult(Array.isArray(data) ? { items: data } : data);
  return JSON.stringify(clean).length > MAX_JSON ? { error: `${spec.label} sent too much to show. Ask for less.` } : { result: clean };
}

// What a refusal of the gateway says to the person. Upstream error text is not passed on, except a bad-argument sentence.
function refusal(spec, r) {
  const code = r.body?.error;
  if (r.status === 409 && (code === 'not_connected' || code === 'needs_reconnect')) return `${spec.label} is not connected. Connect it at /connect/${spec.connector}, then try again.`;
  if (r.status === 400) return plainText(r.body?.message || 'Check the arguments and try again.', 200);
  if (r.status === 401 || r.status === 403) return `${spec.label} is not allowed here.`;
  if (r.status === 429) return `${spec.label} is limiting requests. Try again in a minute.`;
  if (r.status === 501) return `${spec.label} cannot be read yet.`;
  return `${spec.label} did not answer. Try again in a minute.`;
}

// One read for the interface. { result } or { error }. A private one needs a signed-in person who pressed Allow in the page;
// the gateway then refuses a connector they have not connected.
export async function runConnectorTool(name, given, { env, login, anon = true, allow = false, fetchImpl = fetch } = {}) {
  const spec = connectorTool(name);
  if (!spec) return { error: 'Unknown tool.' };
  if (spec.private) {
    if (anon || !usesGateway(env, login)) return { error: anon ? 'Sign in with GitHub to read your own data.' : 'Connectors are not set up here.' };
    if (allow !== true) return { error: 'Press Allow in the answer first.' };
  }
  const { args, error } = cleanArgs(spec, given);
  if (error) return { error };
  try {
    // Citable is a Worker on the same zone: chat reaches it through its own binding, as the Citable card does.
    if (spec.connector === 'citable' && env.CITABLE) {
      if (!args.url) return { error: 'Say which page to check.' };
      const res = await env.CITABLE.fetch(CITABLE_URL + encodeURIComponent(args.url), { headers: { accept: 'application/json', 'user-agent': 'flisk-chat' }, signal: AbortSignal.timeout(20000) });
      return res.ok ? finish(spec, await res.json()) : { error: refusal(spec, { status: res.status }) };
    }
    if (!gatewayOn(env)) return { error: 'Connectors are not set up here.' };
    // Fleet runs on Flisk's key for the person: it is theirs only once they connected a computer provider.
    if (spec.kind === 'platform' && spec.action !== 'providers' && !Object.keys(await fleetClient(env, login, fetchImpl).connections()).length) {
      return { error: 'No computer is connected yet.' };
    }
    const r = await readAction(env, login, spec.connector, spec.action, args, fetchImpl);
    const result = r.body?.result;
    return r.status === 200 && result && typeof result === 'object' ? finish(spec, result.data) : { error: refusal(spec, r) };
  } catch {
    return { error: `${spec.label} did not answer. Try again in a minute.` };
  }
}

// The connector tools to put in the model's instructions: those the ask is about that this person can really call. The
// gateway is asked for their connections only when the ask is about private data, so plain chat costs nothing more.
export async function uiToolsFor({ env, login, anon, task = '', current = '', fleetOn = false, fetchImpl = fetch }) {
  const wanted = relevantUiTools(task, current);
  if (!wanted.length || !gatewayOn(env)) return [];
  const mine = !anon && usesGateway(env, login);
  let connected = new Set();
  if (mine && wanted.some((n) => ['oauth', 'user-key'].includes(CONNECTOR_TOOLS[n].kind))) {
    const r = await connections(env, login, fetchImpl);
    connected = new Set((Array.isArray(r.body?.connections) ? r.body.connections : []).filter((c) => c?.status === 'connected').map((c) => c.name));
  }
  return wanted.filter((n) => {
    const t = CONNECTOR_TOOLS[n];
    if (!t.private) return true;
    return mine && (t.kind === 'platform' ? fleetOn : connected.has(t.connector));
  });
}
