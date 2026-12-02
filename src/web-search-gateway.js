// Web search, lookups and the web read through connectors.flisk.si (the web-search connector, ADR 0108 in the connectors
// repo). Used only when the gateway is on (CONNECTORS_GATEWAY=1 with CONNECTORS_APP_SECRET) and the visitor is signed in:
// the gateway mints app tokens for signed-in logins only, so guests keep the in-chat path. Each function answers in the
// shape its in-chat counterpart does (searchWeb, lookup, the web widget's read), so callers do not change.
import { mentionName } from 'flisk-connectors/client/web-search.js';
import { call, usesGateway } from './connectors-gateway.js';

// The gateway is on and the visitor is signed in (guests keep the in-chat path): the same test as the other connectors.
export const viaGateway = (env, login) => usesGateway(env, login);

// The connector's data from a 200 gateway answer (the gateway wraps it as {untrusted, source, data}), or null.
const dataOf = (r) => (r.status === 200 && r.body?.result && typeof r.body.result === 'object' ? (r.body.result.data ?? null) : null);
const errorOf = (r, fallback) => (typeof r.body?.error === 'string' && r.body.error ? r.body.error : fallback);

// -> { results: [{title, url, snippet, source}] } (possibly empty) or { error } when the gateway failed.
export async function gatewaySearch(env, login, query, fetchImpl = fetch) {
  const r = await call(env, login, 'web-search', 'search', { query: String(query ?? '') }, fetchImpl);
  const d = dataOf(r);
  if (!d) return { error: errorOf(r, 'web search is unavailable') };
  return { results: Array.isArray(d.results) ? d.results : [] };
}

// searchWeb's answer: the results, or an error when there are none (what the in-chat search and its callers expect).
export async function gatewaySearchChat(env, login, query, fetchImpl = fetch) {
  const q = String(query ?? '');
  const g = await gatewaySearch(env, login, q, fetchImpl);
  if (g.error || g.results.length) return g;
  return { error: `no web results for "${q}"` };
}

// -> [{ title, url, text }], like lookup() (mentions for a "who cited X" question). Never throws: no source is an empty list.
export async function gatewayLookup(env, login, task, fetchImpl = fetch) {
  const name = mentionName(String(task ?? ''));
  const r = name
    ? await call(env, login, 'web-search', 'mentions', { name }, fetchImpl)
    : await call(env, login, 'web-search', 'lookup', { query: String(task ?? '') }, fetchImpl);
  const d = dataOf(r);
  // The connector answers a bare list for both actions; the gateway wraps it as {result: {data: [...]}}.
  return Array.isArray(d) ? d : [];
}

// -> { data: {url, host, count}, summary } like the web widget's read, or { error }. The gateway does the private-address
// and redirect checks; the caller has already parsed the address.
export async function gatewayRead(env, login, url, fetchImpl = fetch) {
  const r = await call(env, login, 'web-search', 'read', { url }, fetchImpl);
  const d = dataOf(r);
  if (!d) return { error: errorOf(r, `could not read ${url}. Try another address.`) };
  const items = Array.isArray(d.items) ? d.items : [];
  const text = items.length
    ? items.map((x) => `- ${x.title}${x.link ? ` (${x.link})` : ''}`).join('\n')
    : String(d.text ?? '').slice(0, 6000);
  if (!text) return { error: `${new URL(url).hostname} gave an empty page. Try another address.` };
  return { data: { url, host: new URL(url).hostname, count: items.length }, summary: `${url}:\n${text}` };
}
