// Live connectors: what chat does, on its own and without the model, when someone types a GitHub, Linear, web search or maps
// request (the parsers are src/plugin-*.js, the wiring is web/src/connector-commands.js). Every function returns
// { ok, text } where text is markdown for the answer, so the page only has to show it.
//   search, maps  search.flisk.si and maps.flisk.si over MCP (read only, no account).
//   weather       Open-Meteo geocoding and forecast (read only, no key, no account).
//   github        api.github.com as the signed-in visitor, with the token from sign-in (src/github.js, public repos only).
//   linear        api.linear.app with a personal API key the visitor saved in Settings, sealed with KEY_SECRET in D1.
//   commerce      a Thor store read only (products, collections), through a grant from login.flisk.si. Login cannot hand one out yet,
//                 so it answers "not connected" (docs/shop.md). It never adds to a cart, pays or shows a price we worked out.
// Nothing here puts a token in an answer. Text that comes from other people (titles, bodies, snippets) is escaped so it can
// never become markup.
import { call as gatewayCall, connections, gatewayOn, pendingOf } from './connectors-gateway.js';
import { loadGithubToken } from './github.js';
import { open, upsertSealed } from './keys.js';
import { thorSource } from './shop-source.js';
import { readAction, readVia, usesGateway } from './connectors-gateway.js';
import { gatewaySearch, viaGateway } from './web-search-gateway.js';
import { formatDirections } from 'flisk-connectors/client/maps.js';

const TIMEOUT_MS = 12000;
const signal = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined);
const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// A short plain excerpt of someone's markdown body: heading marks and code fences are dropped before the text is escaped.
const excerpt = (s) => clip(String(s ?? '').replace(/[#`]+/g, ' '), 400);
const esc = (s) => String(s ?? '').replace(/[\\`*_{}[\]<>#|~]/g, '\\$&');
const ok = (text) => ({ ok: true, text });
const fail = (text, extra = {}) => ({ ok: false, text, ...extra });

// Only http(s) links; parentheses are encoded so a link cannot end early.
const safeUrl = (u) => {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href.replace(/\(/g, '%28').replace(/\)/g, '%29') : '';
  } catch {
    return '';
  }
};

// A search result link can still carry the engine's click id and marketing parameters: on 2026-12-01 the live
// https://search.flisk.si/api/search?q=cheap+flights reply had `msockid=24e29c3f5e63688e0966841d5f0f697f` on 5 of its
// 8 results, the same value for every visitor. Removing them keeps the page the visitor lands on and drops the id that
// said who clicked. Parameters that name the page itself (`aid`, `id`, `q`) are left alone.
export const TRACKING_PARAMS = new Set(['msockid', 'gclid', 'dclid', 'fbclid', 'yclid', 'mc_cid', 'mc_eid', 'igshid', 'mkt_tok', '_hsenc', '_hsmi']);
export const stripTracking = (u) => {
  try {
    const x = new URL(String(u));
    if (x.protocol !== 'https:' && x.protocol !== 'http:') return '';
    for (const k of [...x.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(k.toLowerCase()) || /^utm_/i.test(k)) x.searchParams.delete(k);
    }
    return x.href.replace(/\(/g, '%28').replace(/\)/g, '%29');
  } catch {
    return '';
  }
};

// ---- search.flisk.si and maps.flisk.si: JSON-RPC tools/call over HTTP ----
export async function mcpCall(fetchImpl, base, tool, args) {
  let res;
  try {
    res = await fetchImpl(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'flisk-chat' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      signal: signal(),
    });
  } catch {
    return { error: 'no answer' };
  }
  if (!res.ok) return { error: `HTTP ${res.status}` };
  const raw = await res.text().catch(() => '');
  let j = null;
  try { j = JSON.parse(raw); } catch {
    const line = raw.split('\n').find((l) => l.startsWith('data:'));
    try { j = JSON.parse(line.slice(5)); } catch { return { error: 'unreadable answer' }; }
  }
  const out = j?.result;
  if (!out) return { error: clip(j?.error?.message, 100) || 'no result' };
  const text = (out.content || []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n');
  if (out.isError) return { notice: clip(text, 300) || 'nothing found' };
  let data = out.structuredContent;
  if (!data) { try { data = JSON.parse(text); } catch {} }
  return { text, data };
}

// The site name under a result, and the snippet without the date and "Read more" the search engine adds around it.
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const snippetOf = (t) => clip(String(t || '').replace(/^[A-Z][a-z]{2} \d{1,2}, \d{4}\s*[·-]\s*/, '').replace(/\s*(…|\.\.\.)?\s*Read more\s*$/i, '').trim(), 200);

async function runSearch(req, { env, fetchImpl, login }) {
  if (req.cmd !== 'web-search') return fail('Say "search the web for ..." and what to look for.');
  const q = clip(req.query, 200);
  if (!q) return fail('Say what to search for, for example "search the web for cheap flights to Bled".');
  // A signed-in visitor searches through connectors.flisk.si when the gateway is on (ADR 0108); search.flisk.si otherwise.
  let r;
  if (viaGateway(env, login)) {
    const g = await gatewaySearch(env, login, q, fetchImpl);
    r = g.error ? { error: g.error } : { data: { results: g.results } };
  } else r = await mcpCall(fetchImpl, env.SEARCH_URL || 'https://search.flisk.si', 'search_web', { q });
  if (r.error) return fail(`search.flisk.si could not search just now (${r.error}). Try again in a minute.`);
  if (r.notice) return ok(esc(r.notice));
  const seen = new Set();
  // Cleaned once, before de-duplication, so two links that differ only by a tracking id count as the same page and the
  // link the visitor clicks is the one shown.
  const rows = (r.data?.results || [])
    .map((x) => ({ ...x, url: stripTracking(x?.url) }))
    .filter((x) => x.url && !seen.has(x.url) && seen.add(x.url))
    .slice(0, 6);
  if (!rows.length) return ok(`No web results for "${esc(q)}".`);
  const lines = rows.map((x, i) => {
    const host = hostOf(x.url);
    const note = snippetOf(x.snippet);
    return `${i + 1}. [${esc(clip(x.title, 120) || x.url)}](${x.url})${host ? ` · ${esc(host)}` : ''}${note ? `\n\n   ${esc(note)}` : ''}`;
  });
  return ok([`**Web results for "${esc(q)}"** · search.flisk.si`, '', ...lines].join('\n'));
}

// The directions and find-place answers through connectors.flisk.si (maps.directions, maps.find_place) when the flag is on.
// The gateway returns data, and the step thinning is the shared client's formatDirections; the markdown stays here.
async function mapsViaGateway(req, env, login, fetchImpl) {
  if (req.cmd === 'directions') {
    const from = clip(req.from, 120);
    const to = clip(req.to, 120);
    if (!from || !to) return fail('Say both ends: "directions from Ljubljana castle to Bled".');
    const profile = ['car', 'bike', 'foot'].includes(req.profile) ? req.profile : 'car';
    const r = await readVia(env, login, 'maps', 'directions', { from, to, profile }, fetchImpl);
    if (r.error) return fail(`maps.flisk.si could not plan that just now (${r.error}). Try again in a minute.`);
    if (r.data?.notice) return ok(esc(r.data.notice));
    const d = formatDirections(r.data || {});
    const link = safeUrl(r.data?.mapUrl);
    const shown = d.truncated ? [...d.steps, `_${d.total} steps in all; the map has every one._`] : d.steps;
    return ok([`**${esc(clip(d.summary, 200))}**`, '', ...shown.map((l) => (l === '…' ? l : l.startsWith('_') ? `\n${l}` : `- ${esc(clip(l, 200))}`)), ...(link ? ['', `[Open on the map](${link})`] : [])].join('\n'));
  }
  if (req.cmd === 'find-place') {
    const q = clip(req.query, 200);
    if (!q) return fail('Say what to find: "find place pharmacy Ljubljana".');
    const r = await readVia(env, login, 'maps', 'find_place', { q }, fetchImpl);
    if (r.error) return fail(`maps.flisk.si could not search just now (${r.error}). Try again in a minute.`);
    if (r.data?.notice) return ok(esc(r.data.notice));
    const places = (r.data?.places || []).slice(0, 5);
    if (!places.length) return ok(`No place found for "${esc(q)}".`);
    return ok(places.map((p, i) => `${i + 1}. **${esc(clip(p.name, 100))}**${p.address ? ' — ' + esc(clip(p.address, 160)) : ''}${p.kind ? ` (${esc(clip(p.kind, 40))})` : ''}${safeUrl(p.mapUrl) ? ` · [map](${safeUrl(p.mapUrl)})` : ''}`).join('\n'));
  }
  return fail('Say "directions from A to B" or "find place ...".');
}

async function runMaps(req, { env, fetchImpl, login }) {
  if (usesGateway(env, login)) return mapsViaGateway(req, env, login, fetchImpl);
  const base = env.MAPS_URL || 'https://maps.flisk.si';
  if (req.cmd === 'directions') {
    const from = clip(req.from, 120);
    const to = clip(req.to, 120);
    if (!from || !to) return fail('Say both ends: "directions from Ljubljana castle to Bled".');
    const profile = ['car', 'bike', 'foot'].includes(req.profile) ? req.profile : 'car';
    const r = await mcpCall(fetchImpl, base, 'get_directions', { from, to, profile });
    if (r.error) return fail(`maps.flisk.si could not plan that just now (${r.error}). Try again in a minute.`);
    if (r.notice) return ok(esc(r.notice));
    const lines = String(r.text || '').split('\n');
    const link = safeUrl((lines.find((l) => l.startsWith('Open on the map:')) || '').replace('Open on the map:', '').trim());
    // A long route has dozens of steps. Keep the first, the last and every leg of a kilometre or more (the roads that carry
    // the trip), so the motorway stays in. Bullets, because a numbered list would renumber the steps that are kept.
    const all = lines.filter((l) => /^\d+\. /.test(l)).map((l) => l.replace(/^\d+\. /, ''));
    const meters = (l) => Number(/\((\d+) m\)\s*$/.exec(l)?.[1] || 0);
    let steps = all.filter((l, i) => i === 0 || i === all.length - 1 || meters(l) >= 1000 || (all.length <= 12 && !/^Leave the roundabout/.test(l)));
    if (steps.length > 12) steps = [...steps.slice(0, 8), '…', ...steps.slice(-3)];
    const shown = steps.length < all.length ? [...steps, `_${all.length} steps in all; the map has every one._`] : steps;
    return ok([`**${esc(clip(lines[0], 200))}**`, '', ...shown.map((l) => (l === '…' ? l : l.startsWith('_') ? `\n${l}` : `- ${esc(clip(l, 200))}`)), ...(link ? ['', `[Open on the map](${link})`] : [])].join('\n'));
  }
  if (req.cmd === 'find-place') {
    const q = clip(req.query, 200);
    if (!q) return fail('Say what to find: "find place pharmacy Ljubljana".');
    const r = await mcpCall(fetchImpl, base, 'find_place', { q });
    if (r.error) return fail(`maps.flisk.si could not search just now (${r.error}). Try again in a minute.`);
    if (r.notice) return ok(esc(r.notice));
    const places = (r.data?.places || []).slice(0, 5);
    if (!places.length) return ok(`No place found for "${esc(q)}".`);
    return ok(places.map((p, i) => `${i + 1}. **${esc(clip(p.name, 100))}**${p.address ? ' — ' + esc(clip(p.address, 160)) : ''}${p.kind ? ` (${esc(clip(p.kind, 40))})` : ''}${safeUrl(p.map_url) ? ` · [map](${safeUrl(p.map_url)})` : ''}`).join('\n'));
  }
  return fail('Say "directions from A to B" or "find place ...".');
}

// ---- Open-Meteo: weather for a place, no key ----
// WMO weather codes, in words.
const WMO = { 0: 'clear sky', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'light showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with hail' };
const sky = (c) => WMO[c] || 'unsettled';
const deg = (n) => (n !== null && n !== undefined && Number.isFinite(Number(n)) ? `${Math.round(Number(n))}°C` : '?');

async function omGet(fetchImpl, url) {
  try {
    const res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'flisk-chat' }, signal: signal() });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    return { data: await res.json().catch(() => null) };
  } catch {
    return { error: 'no answer' };
  }
}

// The icon-free sky word the card and the answer use: the gateway's label, with the old "unsettled" for an unknown code.
const skyWord = (s) => (s && s !== 'unknown' ? s : 'unsettled');

// The same answer, through connectors.flisk.si (weather.find_place, then weather.forecast) when the flag is on.
async function weatherViaGateway(place, env, login, fetchImpl) {
  const g = await readVia(env, login, 'weather', 'find_place', { name: place }, fetchImpl);
  if (g.error) return fail(`Open-Meteo could not look up that place just now (${g.error}). Try again in a minute.`);
  const hit = g.data;
  if (!hit || !Number.isFinite(Number(hit.latitude)) || !Number.isFinite(Number(hit.longitude))) return ok(`No place found for "${esc(place)}".`);
  const f = await readVia(env, login, 'weather', 'forecast', { latitude: hit.latitude, longitude: hit.longitude, days: 3 }, fetchImpl);
  if (f.error || !f.data?.now) return fail(`Open-Meteo could not give the weather just now (${f.error || 'unreadable answer'}). Try again in a minute.`);
  // The region (admin1) tells two places of one name apart, as the in-repo path shows it.
  const name = [hit.name, hit.admin1 && hit.admin1 !== hit.name ? hit.admin1 : '', hit.country].filter(Boolean).map((x) => clip(x, 60)).join(', ');
  const now = f.data.now;
  const days = (f.data.days || []).slice(0, 3).map((d) => `- ${esc(day(d.date))}: ${esc(skyWord(d.sky))}, ${deg(d.min)} to ${deg(d.max)}${Number.isFinite(d.rainPct) ? `, ${d.rainPct}% chance of rain` : ''}`);
  return ok([
    `**Weather in ${esc(name)}** · Open-Meteo`,
    '',
    `Now: ${esc(skyWord(now.sky))}, ${deg(now.temp)} (feels like ${deg(now.feelsLike)}), wind ${Number.isFinite(now.windKmh) ? Math.round(now.windKmh) : '?'} km/h`,
    ...(days.length ? ['', ...days] : []),
  ].join('\n'));
}

async function runWeather(req, { env, fetchImpl, login }) {
  if (usesGateway(env, login) && req.cmd === 'forecast' && clip(req.place, 120)) return weatherViaGateway(clip(req.place, 120), env, login, fetchImpl);
  if (req.cmd !== 'forecast') return fail('Say "what\'s the weather in Bled".');
  const place = clip(req.place, 120);
  if (!place) return fail('Say where: "what\'s the weather in Bled".');
  const geo = await omGet(fetchImpl, `${env.GEOCODING_URL || 'https://geocoding-api.open-meteo.com'}/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`);
  if (geo.error || !geo.data) return fail(`Open-Meteo could not look up that place just now (${geo.error || 'unreadable answer'}). Try again in a minute.`);
  const hit = geo.data.results?.[0];
  const lat = Number(hit?.latitude);
  const lon = Number(hit?.longitude);
  if (!hit || !Number.isFinite(lat) || !Number.isFinite(lon)) return ok(`No place found for "${esc(place)}".`);
  const q = `latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`;
  const f = await omGet(fetchImpl, `${env.WEATHER_URL || 'https://api.open-meteo.com'}/v1/forecast?${q}`);
  const cur = f.data?.current;
  if (f.error || !cur) return fail(`Open-Meteo could not give the weather just now (${f.error || 'unreadable answer'}). Try again in a minute.`);
  const name = [hit.name, hit.admin1 && hit.admin1 !== hit.name ? hit.admin1 : '', hit.country].filter(Boolean).map((x) => clip(x, 60)).join(', ');
  const d = f.data.daily || {};
  const days = (d.time || []).slice(0, 3).map((t, i) => {
    const rain = d.precipitation_probability_max?.[i];
    return `- ${esc(day(t))}: ${esc(sky(d.weather_code?.[i]))}, ${deg(d.temperature_2m_min?.[i])} to ${deg(d.temperature_2m_max?.[i])}${Number.isFinite(rain) ? `, ${rain}% chance of rain` : ''}`;
  });
  return ok([
    `**Weather in ${esc(name)}** · Open-Meteo`,
    '',
    `Now: ${esc(sky(cur.weather_code))}, ${deg(cur.temperature_2m)} (feels like ${deg(cur.apparent_temperature)}), wind ${Number.isFinite(cur.wind_speed_10m) ? Math.round(cur.wind_speed_10m) : '?'} km/h`,
    ...(days.length ? ['', ...days] : []),
  ].join('\n'));
}

// ---- GitHub ----
const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
// owner/repo, and neither part may be "." or "..", which would walk out of /repos/ on the GitHub API.
const validRepo = (r) => REPO.test(r) && r.split('/').every((x) => !/^\.+$/.test(x));
const cleanLogin = (l) => String(l || '').replace(/[^A-Za-z0-9-]/g, '');

async function ghGet(fetchImpl, token, path) {
  let res;
  try {
    res = await fetchImpl(`https://api.github.com${path}`, {
      headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'flisk-chat', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: signal(),
    });
  } catch {
    return { status: 0, data: null };
  }
  return { status: res.status, data: await res.json().catch(() => null) };
}

const repoOf = (item) => String(item?.repository_url || '').split('/repos/')[1] || '';
const day = (iso) => String(iso || '').slice(0, 10);

function signInHint(ctx) {
  return ctx.anon || !ctx.login
    ? 'Sign in with GitHub (the button at the top of the page) so chat can read your pull requests.'
    : `Chat has no GitHub access for @${ctx.login} yet. [Connect GitHub](/auth/start?again=1) with one click, then ask again.`;
}

const gone = (status, what) => (status === 404 ? `${what} was not found. Chat can only read public repositories.` : status === 401 ? 'GitHub no longer accepts the saved sign-in. [Allow it again](/auth/start?again=1).' : status === 403 || status === 429 ? 'GitHub is limiting requests right now. Try again in a minute.' : `GitHub could not answer just now (${status || 'no answer'}).`);

async function myPulls(ctx, gh) {
  const q = (extra) => `/search/issues?q=${encodeURIComponent(`is:pr is:open ${extra}`)}&sort=updated&per_page=10`;
  const login = cleanLogin(ctx.login);
  const [mine, review] = await Promise.all([ghGet(ctx.fetchImpl, gh.token, q(`author:${login}`)), ghGet(ctx.fetchImpl, gh.token, q(`review-requested:${login}`))]);
  if (mine.status !== 200) return fail(gone(mine.status, 'Your pull requests'));
  const line = (n) => `- [${esc(repoOf(n))}#${n.number} ${esc(clip(n.title, 100))}](${safeUrl(n.html_url)})${n.draft ? ' (draft)' : ''} · ${day(n.updated_at)}`;
  const part = (title, r) => (r.status === 200 && r.data?.items?.length ? [`**${title}**`, ...r.data.items.slice(0, 10).map(line), ''] : []);
  const out = [...part('Your open pull requests', mine), ...part('Waiting for your review', review)];
  return ok(out.length ? [...out, '_Only public repositories are shown._'].join('\n') : `No open pull requests for @${esc(login)}. _Only public repositories are shown._`);
}

// "12" with no repo: look among the pull requests and issues this visitor is involved in.
async function findRepo(ctx, gh, number, kind) {
  if (!gh.token) return { error: `${signInHint(ctx)} Or say the repo: "open pr owner/repo#${number}".` };
  const login = cleanLogin(ctx.login);
  const extra = kind === 'pr' ? ' is:pr' : kind === 'issue' ? ' is:issue' : '';
  const r = await ghGet(ctx.fetchImpl, gh.token, `/search/issues?q=${encodeURIComponent(`involves:${login}${extra}`)}&sort=updated&per_page=100`);
  if (r.status !== 200) return { error: gone(r.status, 'Your pull requests') };
  const repos = [...new Set((r.data?.items || []).filter((n) => n.number === number).map(repoOf).filter(Boolean))];
  if (repos.length === 1) return { repo: repos[0] };
  if (!repos.length) return { error: `Chat did not find #${number} among your pull requests and issues. Say the repo: "open pr owner/repo#${number}".` };
  return { error: `#${number} exists in more than one of your repos: ${repos.map((x) => `${esc(x)}#${number}`).join(', ')}. Say which one.` };
}

async function checksLine(ctx, gh, repo, sha) {
  const r = await ghGet(ctx.fetchImpl, gh.token, `/repos/${repo}/commits/${encodeURIComponent(sha)}/check-runs?per_page=100`);
  const runs = r.status === 200 ? r.data?.check_runs || [] : [];
  if (!runs.length) return '';
  const done = runs.filter((c) => c.status === 'completed');
  const bad = done.filter((c) => ['failure', 'timed_out', 'cancelled', 'action_required'].includes(c.conclusion)).length;
  const good = done.length - bad;
  return `Checks: ${good} passing, ${bad} failing, ${runs.length - done.length} running`;
}

async function showItem(ctx, gh, repo, number, kind) {
  const first = kind === 'pr' ? await ghGet(ctx.fetchImpl, gh.token, `/repos/${repo}/pulls/${number}`) : await ghGet(ctx.fetchImpl, gh.token, `/repos/${repo}/issues/${number}`);
  if (first.status !== 200) return fail(gone(first.status, `${esc(repo)}#${number}`));
  let d = first.data;
  // The same numbers are shared by issues and pull requests: an issue number that is a pull request shows as one.
  const isPr = kind === 'pr' || !!d.pull_request;
  if (isPr && kind !== 'pr') {
    const p = await ghGet(ctx.fetchImpl, gh.token, `/repos/${repo}/pulls/${number}`);
    if (p.status === 200) d = p.data;
  }
  const head = `**[${esc(repo)}#${number} ${esc(clip(d.title, 140))}](${safeUrl(d.html_url)})**`;
  const state = d.merged ? 'merged' : d.state;
  const meta = [state + (d.draft ? ' (draft)' : ''), d.user?.login ? `by @${esc(d.user.login)}` : '', isPr && d.base?.ref ? `${esc(d.base.ref)} ← ${esc(clip(d.head?.ref, 80))}` : '', d.labels?.length ? `labels: ${d.labels.slice(0, 6).map((l) => esc(l.name)).join(', ')}` : '', `updated ${day(d.updated_at)}`].filter(Boolean).join(' · ');
  const size = isPr && d.changed_files != null ? `+${d.additions} −${d.deletions} in ${d.changed_files} file${d.changed_files === 1 ? '' : 's'}, ${d.comments + (d.review_comments || 0)} comment${d.comments + (d.review_comments || 0) === 1 ? '' : 's'}` : d.comments != null ? `${d.comments} comment${d.comments === 1 ? '' : 's'}` : '';
  const checks = isPr && d.head?.sha ? await checksLine(ctx, gh, repo, d.head.sha) : '';
  const body = excerpt(d.body);
  return ok([head, meta, size, checks, body ? `> ${esc(body)}${String(d.body || '').length > 400 ? '…' : ''}` : ''].filter(Boolean).join('\n\n'));
}

// GitHub through connectors.flisk.si (ADR 0102), when CONNECTORS_GATEWAY is on. The gateway answers structured data
// ({result: {data}}) and the card below is the same markdown the direct path gives. No GitHub token is read here.
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const GW_GITHUB_CONNECT = 'GitHub is not connected to Flisk Connections yet. [Connect GitHub](/connect/github) with one click, then ask again.';

async function ghCall(ctx, action, args, what) {
  const r = await gatewayCall(ctx.env, ctx.login, 'github', action, args, ctx.fetchImpl);
  const data = r.body?.result?.data;
  if (r.status === 200 && data !== undefined && data !== null) return { data };
  // The gateway owns the GitHub grant: its connect page (/connect/github), not chat's own GitHub sign-in (/auth/start), creates it.
  // notConnected lets a public read fall back to chat's own direct read (runGithubGateway).
  if (r.status === 401 || r.status === 403 || r.status === 409) return { error: GW_GITHUB_CONNECT, notConnected: true };
  // The gateway's error is a code ('upstream', 'not_found'); its message is the sentence to show. A bare code is not shown: gone() words it.
  const sentence = [r.body?.message, r.body?.error].find((t) => typeof t === 'string' && t.trim() && t !== 'upstream' && /\s/.test(t.trim()));
  if ([400, 404, 502].includes(r.status) && sentence) return { error: esc(clip(sentence, 200)) };
  return { error: gone(r.status, what) };
}

async function ghRepoOf(ctx, number, kind) {
  const args = kind === 'item' ? { number } : { number, kind };
  const r = await ghCall(ctx, 'find_item_repo', args, 'Your pull requests and issues');
  if (r.error) return { error: r.error, notConnected: r.notConnected };
  const repos = Array.isArray(r.data.repos) ? r.data.repos : [];
  if (repos.length === 1) return { repo: repos[0] };
  if (!repos.length) return { error: `Chat did not find #${number} among your pull requests and issues. Say the repo: "open pr owner/repo#${number}".` };
  return { error: `#${number} exists in more than one of your repos: ${repos.map((x) => `${esc(x)}#${number}`).join(', ')}. Say which one.` };
}

function ghPrCard(p) {
  const head = `**[${esc(p.repo)}#${p.number} ${esc(clip(p.title, 140))}](${safeUrl(p.url)})**`;
  const meta = [p.state + (p.draft ? ' (draft)' : ''), p.author ? `by @${esc(p.author)}` : '', p.base ? `${esc(p.base)} ← ${esc(clip(p.head, 80))}` : '', p.labels?.length ? `labels: ${p.labels.slice(0, 6).map((l) => esc(l)).join(', ')}` : '', `updated ${day(p.updatedAt)}`].filter(Boolean).join(' · ');
  const comments = (p.comments || 0) + (p.reviewComments || 0);
  const size = p.changedFiles != null ? `+${p.additions ?? 0} −${p.deletions ?? 0} in ${plural(p.changedFiles, 'file')}, ${plural(comments, 'comment')}` : plural(comments, 'comment');
  const checks = p.checks ? `Checks: ${p.checks.passing} passing, ${p.checks.failing} failing, ${p.checks.running} running` : '';
  const body = excerpt(p.body);
  return ok([head, meta, size, checks, body ? `> ${esc(body)}${String(p.body || '').length > 400 ? '…' : ''}` : ''].filter(Boolean).join('\n\n'));
}

function ghIssueCard(i) {
  const head = `**[${esc(i.repo)}#${i.number} ${esc(clip(i.title, 140))}](${safeUrl(i.url)})**`;
  const meta = [i.state, i.author ? `by @${esc(i.author)}` : '', i.labels?.length ? `labels: ${i.labels.slice(0, 6).map((l) => esc(l)).join(', ')}` : '', `updated ${day(i.updatedAt)}`].filter(Boolean).join(' · ');
  const body = excerpt(i.body);
  return ok([head, meta, plural(i.comments || 0, 'comment'), body ? `> ${esc(body)}${String(i.body || '').length > 400 ? '…' : ''}` : ''].filter(Boolean).join('\n\n'));
}

async function ghMyPulls(ctx) {
  const r = await ghCall(ctx, 'my_pull_requests', {}, 'Your pull requests');
  if (r.error) return fail(r.error);
  const login = esc(r.data.login || '');
  const line = (n) => `- [${esc(n.repo)}#${n.number} ${esc(clip(n.title, 100))}](${safeUrl(n.url)})${n.draft ? ' (draft)' : ''} · ${day(n.updatedAt)}`;
  const part = (title, items) => (items?.length ? [`**${title}**`, ...items.slice(0, 10).map(line), ''] : []);
  const out = [...part('Your open pull requests', r.data.authored), ...part('Waiting for your review', r.data.reviewRequested)];
  return ok(out.length ? [...out, '_Only public repositories are shown._'].join('\n') : `No open pull requests for @${login}. _Only public repositories are shown._`);
}

// A pull request, or an issue number: the issue is read first, and a number that is a pull request also gets its details.
// Returns null when the gateway has no GitHub grant, so the caller can read the public item directly.
async function ghItemView(ctx, repo, number) {
  const r = await ghCall(ctx, 'get_issue', { repo, number }, `${repo}#${number}`);
  if (r.error) return r.notConnected ? null : fail(r.error);
  if (r.data.isPullRequest) {
    const p = await ghCall(ctx, 'get_pull_request', { repo, number }, `${repo}#${number}`);
    if (!p.error) return ghPrCard(p.data);
  }
  return ghIssueCard(r.data);
}

async function runGithubGateway(req, ctx) {
  if (req.cmd === 'my-prs') return ghMyPulls(ctx);
  if (!['get-pr', 'get-issue', 'get-item'].includes(req.cmd)) return fail('Say "open my pull requests", "open pr owner/repo#12" or "show issue 7".');
  const number = Number.parseInt(req.number, 10);
  if (!Number.isInteger(number) || number < 1 || number > 9999999) return fail('Say the number, for example "open pr 12".');
  const kind = req.cmd === 'get-pr' ? 'pr' : req.cmd === 'get-issue' ? 'issue' : 'item';
  let repo = req.repo ? String(req.repo) : '';
  if (repo && !validRepo(repo)) return fail('That is not a repository name. Write it as owner/repo.');
  if (!repo) {
    const f = await ghRepoOf(ctx, number, kind);
    if (f.notConnected) return null;
    if (f.error) return fail(f.error);
    repo = f.repo;
  }
  if (kind === 'pr') {
    const p = await ghCall(ctx, 'get_pull_request', { repo, number }, `${repo}#${number}`);
    if (p.notConnected) return null;
    return p.error ? fail(p.error) : ghPrCard(p.data);
  }
  return ghItemView(ctx, repo, number);
}

async function runGithub(req, ctx) {
  if (gatewayOn(ctx.env) && !ctx.anon && ctx.login) {
    const viaGateway = await runGithubGateway(req, ctx);
    // No GitHub grant on the gateway: a public pull request or issue is still read directly, as it is with the gateway off.
    if (viaGateway) return viaGateway;
  }
  const stored = ctx.anon || !ctx.login ? null : await loadGithubToken(ctx.env, ctx.login).catch(() => null);
  const gh = { token: stored?.token || '' };
  if (req.cmd === 'my-prs') return gh.token ? myPulls(ctx, gh) : fail(signInHint(ctx));
  if (!['get-pr', 'get-issue', 'get-item'].includes(req.cmd)) return fail('Say "open my pull requests", "open pr owner/repo#12" or "show issue 7".');
  const number = Number.parseInt(req.number, 10);
  if (!Number.isInteger(number) || number < 1 || number > 9999999) return fail('Say the number, for example "open pr 12".');
  const kind = req.cmd === 'get-pr' ? 'pr' : req.cmd === 'get-issue' ? 'issue' : 'item';
  let repo = req.repo ? String(req.repo) : '';
  if (repo && !validRepo(repo)) return fail('That is not a repository name. Write it as owner/repo.');
  if (!repo) {
    const f = await findRepo(ctx, gh, number, kind);
    if (f.error) return fail(f.error);
    repo = f.repo;
  }
  return showItem(ctx, gh, repo, number, kind);
}

// ---- Linear ----
const LINEAR_TABLE = 'CREATE TABLE IF NOT EXISTS linear_tokens (login TEXT PRIMARY KEY, token_enc TEXT NOT NULL, updated TEXT NOT NULL)';
const LINEAR_ID = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,7}$/;
const NO_KEY = 'Linear is not connected yet. In Linear open Settings, Account, Security & access, create a personal API key, then paste it in chat Settings, Connectors.';
const NO_KEY_ONE_CLICK = 'Linear is not connected yet. [Connect Linear](/connect/linear/start) with one click.';

export async function loadLinearKey(env, login) {
  if (!env.KEY_SECRET || !env.DB || !login) return null;
  const row = await env.DB.prepare('SELECT token_enc FROM linear_tokens WHERE login = ?').bind(login).first().catch(() => null);
  return row ? open(env.KEY_SECRET, row.token_enc) : null;
}

// One-click connect: Linear's OAuth. The token is stored sealed with an "oauth:" marker so it is sent as a Bearer token.
export const linearOauthOn = (env) => !!(env.LINEAR_CLIENT_ID && env.LINEAR_CLIENT_SECRET);

export function linearAuthorizeUrl(env, origin, state) {
  const u = new URL('https://linear.app/oauth/authorize');
  u.searchParams.set('client_id', env.LINEAR_CLIENT_ID);
  u.searchParams.set('redirect_uri', `${origin}/connect/linear/callback`);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'read,write');
  u.searchParams.set('state', state);
  return u.href;
}

export async function linearOauthDone(env, login, code, origin, fetchImpl) {
  if (!linearOauthOn(env) || !env.KEY_SECRET || !env.DB) return { error: 'Linear connect is not switched on yet' };
  let res;
  try {
    res = await fetchImpl('https://api.linear.app/oauth/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: signal(),
      body: new URLSearchParams({ code, redirect_uri: `${origin}/connect/linear/callback`, client_id: env.LINEAR_CLIENT_ID, client_secret: env.LINEAR_CLIENT_SECRET, grant_type: 'authorization_code' }).toString(),
    });
  } catch {
    return { error: 'Linear did not answer' };
  }
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) return { error: 'Linear did not accept the sign-in' };
  const token = `oauth:${j.access_token}`;
  const r = await gql(fetchImpl, token, 'query { viewer { name } }');
  if (r.error) return { error: 'Linear did not accept the sign-in' };
  await env.DB.prepare(LINEAR_TABLE).run();
  await upsertSealed(env, 'linear_tokens', login, 'token_enc', token, {});
  return { ok: true };
}

export const forgetLinearKey = (env, login) => Promise.resolve(env.DB?.prepare('DELETE FROM linear_tokens WHERE login = ?').bind(login).run()).catch(() => {});

async function gql(fetchImpl, key, query, variables = {}) {
  let res;
  try {
    res = await fetchImpl('https://api.linear.app/graphql', { method: 'POST', headers: { 'content-type': 'application/json', authorization: key.startsWith('oauth:') ? `Bearer ${key.slice(6)}` : key, 'user-agent': 'flisk-chat' }, body: JSON.stringify({ query, variables }), signal: signal() });
  } catch {
    return { error: 'Linear did not answer. Try again in a minute.' };
  }
  const j = await res.json().catch(() => null);
  const msg = clip(j?.errors?.[0]?.message, 150);
  if (res.status === 401 || res.status === 403 || /authenticat|api key/i.test(msg)) return { error: 'Linear does not accept the saved key. Paste a new one in Settings, Connectors.', needs: 'linear' };
  if (!j || j.errors?.length) return { error: msg || `Linear answered ${res.status}.` };
  return { data: j.data };
}

// Checks the key with Linear before keeping it.
export async function saveLinearKey(env, login, key, fetchImpl) {
  const k = String(key || '').trim();
  if (!env.KEY_SECRET || !env.DB) return { error: 'saving a key is not switched on yet' };
  if (k.length < 10 || k.length > 200 || /\s/.test(k)) return { error: 'that does not look like a Linear API key' };
  const r = await gql(fetchImpl, k, 'query { viewer { name } }');
  if (r.error) return { error: 'Linear did not accept that key' };
  await env.DB.prepare(LINEAR_TABLE).run();
  await upsertSealed(env, 'linear_tokens', login, 'token_enc', k, {});
  return { ok: true, name: clip(r.data?.viewer?.name, 80) };
}

const issueLine = (n) => `- [${esc(n.identifier)} ${esc(clip(n.title, 100))}](${safeUrl(n.url)}) · ${esc(n.state?.name || '')}${n.priorityLabel && n.priorityLabel !== 'No priority' ? ' · ' + esc(n.priorityLabel) : ''}`;

// ---- Linear through connectors.flisk.si (ADR 0101 step 2). Used only when gatewayOn(env); everything else stays the fallback. ----
const GW_NOT_CONNECTED = 'Linear is not connected yet. Connect it in Flisk Connections (connectors.flisk.si).';
const GW_RECONNECT = 'Linear needs to be connected again. Connect it in Flisk Connections (connectors.flisk.si).';
const GW_WAITING = 'Nothing has changed yet. Chat sent this to Flisk Connections, which waits for your approval before Linear runs it.';
const GW_DOWN = 'Flisk Connections could not run this just now. Try again in a minute.';

// What the gateway answered for a read or a write, shaped as the markdown the old path gave.
function linearFromGateway(req, d) {
  if (req.cmd === 'my-issues') {
    const nodes = d?.issues || [];
    const line = (n) => `- [${esc(n.identifier)} ${esc(clip(n.title, 100))}](${safeUrl(n.url)}) · ${esc(n.state || '')}${n.priority && n.priority !== 'No priority' ? ' · ' + esc(n.priority) : ''}`;
    return ok(nodes.length ? ['**Your open Linear issues**', '', ...nodes.map(line)].join('\n') : 'No open Linear issues are assigned to you.');
  }
  if (req.cmd === 'get-issue') {
    if (!d) return fail(`Linear has no issue ${esc(String(req.key || ''))}.`);
    const meta = [d.state && esc(d.state), d.assignee ? `assigned to ${esc(d.assignee)}` : 'unassigned', d.priority && d.priority !== 'No priority' && esc(d.priority), d.labels?.length ? `labels: ${d.labels.slice(0, 6).map((l) => esc(l)).join(', ')}` : ''].filter(Boolean).join(' · ');
    const body = excerpt(d.description);
    return ok([`**[${esc(d.identifier)} ${esc(clip(d.title, 140))}](${safeUrl(d.url)})**`, meta, body ? `> ${esc(body)}${String(d.description || '').length > 400 ? '…' : ''}` : ''].filter(Boolean).join('\n\n'));
  }
  if (req.cmd === 'create-issue') return ok(`Created [${esc(d?.identifier)} ${esc(clip(d?.title, 140))}](${safeUrl(d?.url)}) in ${esc(d?.team)}.`);
  if (req.cmd === 'close-issue') return ok(d?.alreadyDone ? `${esc(d.identifier)} is already ${esc(d.state || 'done')}.` : `Closed ${esc(d?.identifier)}.`);
  if (req.cmd === 'assign-issue') return ok(d?.assignee ? `Assigned ${esc(d.identifier)} to ${esc(d.assignee)}.` : `Unassigned ${esc(d?.identifier)}.`);
  return fail(GW_DOWN);
}

async function runLinearViaGateway(req, ctx) {
  const { env, login, fetchImpl } = ctx;
  const id = String(req.key || '');
  let action;
  let args = {};
  if (req.cmd === 'my-issues') action = 'list_my_issues';
  else if (req.cmd === 'get-issue') {
    if (!LINEAR_ID.test(id)) return fail('Say the issue key, for example "open ENG-123".');
    action = 'get_issue';
    args = { key: id };
  } else if (req.cmd === 'create-issue') {
    const title = clip(req.title, 250);
    if (!title) return fail('Say what the issue is about: "create a linear issue for fix the login page".');
    action = 'create_issue';
    args = { title, ...(req.team ? { team: String(req.team).toUpperCase() } : {}) };
  } else if (req.cmd === 'close-issue' || req.cmd === 'assign-issue') {
    if (!LINEAR_ID.test(id)) return fail('Say the issue key in capitals, for example "close ENG-123".');
    action = req.cmd === 'close-issue' ? 'close_issue' : 'assign_issue';
    args = req.cmd === 'close-issue' ? { key: id } : { key: id, to: clip(req.to, 60) };
  } else {
    return fail('Say "my issues", "open ENG-123", "close ENG-123", "assign ENG-123 to me" or "create a linear issue for ...".');
  }
  const r = await gatewayCall(env, login, 'linear', action, args, fetchImpl);
  const b = r.body || {};
  // The held action goes to the page as pending (id, summary, args) so its card shows what the person approves.
  if (r.status === 202 && b.pending) {
    // The gateway holds a write even for someone with no Linear connection. No Approve card for that: it could only fail.
    const c = await connections(env, login, fetchImpl);
    const list = c.status === 200 && Array.isArray(c.body?.connections) ? c.body.connections : null;
    if (list && !list.some((x) => x?.name === 'linear' && x.status === 'connected')) return fail(GW_NOT_CONNECTED, { needs: 'linear' });
    return fail(GW_WAITING, { pending: pendingOf(r) });
  }
  if (r.status === 200 && b.result) return linearFromGateway(req, b.result.data);
  if (r.status === 409 && (b.error === 'needs_reconnect' || b.error === 'not_connected')) return fail(b.error === 'not_connected' ? GW_NOT_CONNECTED : GW_RECONNECT, { needs: 'linear' });
  if (r.status === 400 && b.error === 'args') return fail(esc(clip(b.message, 150)) || 'Check the request and try again.');
  if (r.status === 502 && b.error === 'upstream') return fail(`Linear could not answer just now (${esc(clip(b.message, 120))}). Try again in a minute.`);
  return fail(GW_DOWN);
}

async function runLinear(req, ctx) {
  if (gatewayOn(ctx.env)) return ctx.anon ? fail('Sign in with GitHub first, then connect Linear in Flisk Connections.', { needs: 'linear' }) : runLinearViaGateway(req, ctx);
  const key = ctx.anon ? null : await loadLinearKey(ctx.env, ctx.login);
  if (!key) return fail(ctx.anon ? 'Sign in with GitHub first, then add your Linear API key in Settings, Connectors.' : linearOauthOn(ctx.env) ? NO_KEY_ONE_CLICK : NO_KEY, { needs: 'linear' });
  const { fetchImpl } = ctx;

  if (req.cmd === 'my-issues') {
    const r = await gql(fetchImpl, key, 'query { viewer { name assignedIssues(first: 10, filter: { state: { type: { nin: ["completed", "canceled"] } } }, orderBy: updatedAt) { nodes { identifier title url priorityLabel state { name } } } } }');
    if (r.error) return fail(r.error, r.needs ? { needs: r.needs } : {});
    const nodes = r.data?.viewer?.assignedIssues?.nodes || [];
    return ok(nodes.length ? ['**Your open Linear issues**', '', ...nodes.map(issueLine)].join('\n') : 'No open Linear issues are assigned to you.');
  }

  if (req.cmd === 'get-issue') {
    const id = String(req.key || '');
    if (!LINEAR_ID.test(id)) return fail('Say the issue key, for example "open ENG-123".');
    const r = await gql(fetchImpl, key, 'query($id: String!) { issue(id: $id) { identifier title url description priorityLabel state { name } assignee { name } team { key } labels { nodes { name } } } }', { id });
    if (r.error) return fail(/not found|entity/i.test(r.error) ? `Linear has no issue ${esc(id)}.` : r.error, r.needs ? { needs: r.needs } : {});
    const n = r.data?.issue;
    if (!n) return fail(`Linear has no issue ${esc(id)}.`);
    const meta = [n.state?.name && esc(n.state.name), n.assignee?.name ? `assigned to ${esc(n.assignee.name)}` : 'unassigned', n.priorityLabel && n.priorityLabel !== 'No priority' && esc(n.priorityLabel), n.labels?.nodes?.length ? `labels: ${n.labels.nodes.slice(0, 6).map((l) => esc(l.name)).join(', ')}` : ''].filter(Boolean).join(' · ');
    const body = excerpt(n.description);
    return ok([`**[${esc(n.identifier)} ${esc(clip(n.title, 140))}](${safeUrl(n.url)})**`, meta, body ? `> ${esc(body)}${String(n.description || '').length > 400 ? '…' : ''}` : ''].filter(Boolean).join('\n\n'));
  }

  if (req.cmd === 'create-issue') {
    const title = clip(req.title, 250);
    if (!title) return fail('Say what the issue is about: "create a linear issue for fix the login page".');
    const t = await gql(fetchImpl, key, 'query { teams(first: 50) { nodes { id key name } } }');
    if (t.error) return fail(t.error, t.needs ? { needs: t.needs } : {});
    const teams = t.data?.teams?.nodes || [];
    const want = String(req.team || '').toUpperCase();
    const team = want ? teams.find((x) => x.key.toUpperCase() === want) : teams.length === 1 ? teams[0] : null;
    if (!team) return fail(want ? `Linear has no team ${esc(want)}. Your teams: ${teams.map((x) => x.key).join(', ')}.` : `You are in more than one Linear team (${teams.map((x) => x.key).join(', ')}). Say which: "create a linear issue in ${esc(teams[0]?.key || 'ENG')} for ${esc(title)}".`);
    const c = await gql(fetchImpl, key, 'mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier title url } } }', { input: { teamId: team.id, title } });
    if (c.error) return fail(c.error, c.needs ? { needs: c.needs } : {});
    const n = c.data?.issueCreate?.issue;
    return n ? ok(`Created [${esc(n.identifier)} ${esc(clip(n.title, 140))}](${safeUrl(n.url)}) in ${esc(team.key)}.`) : fail('Linear did not create the issue.');
  }

  if (req.cmd === 'close-issue' || req.cmd === 'assign-issue') {
    const id = String(req.key || '');
    if (!LINEAR_ID.test(id)) return fail('Say the issue key in capitals, for example "close ENG-123".');
    const q = await gql(fetchImpl, key, 'query($id: String!) { issue(id: $id) { id identifier title url state { type name } assignee { name } team { states { nodes { id name type } } } } }', { id });
    if (q.error) return fail(/not found|entity/i.test(q.error) ? `Linear has no issue ${esc(id)}.` : q.error, q.needs ? { needs: q.needs } : {});
    const n = q.data?.issue;
    if (!n) return fail(`Linear has no issue ${esc(id)}.`);
    const label = `[${esc(n.identifier)} ${esc(clip(n.title, 140))}](${safeUrl(n.url)})`;
    let input;
    if (req.cmd === 'close-issue') {
      if (n.state?.type === 'completed') return ok(`${label} is already ${esc(n.state.name || 'done')}.`);
      const states = n.team?.states?.nodes || [];
      const done = states.find((x) => x.type === 'completed' && /^done$/i.test(x.name)) || states.find((x) => x.type === 'completed');
      if (!done) return fail(`${esc(n.identifier)} has no done state in its team.`);
      input = { stateId: done.id };
    } else {
      const to = clip(req.to, 60);
      if (!to) input = { assigneeId: null };
      else {
        const who = /^me$/i.test(to) ? await gql(fetchImpl, key, 'query { viewer { id name } }') : await gql(fetchImpl, key, 'query($t: String!) { users(first: 6, filter: { active: { eq: true }, or: [{ name: { containsIgnoreCase: $t } }, { displayName: { containsIgnoreCase: $t } }, { email: { eq: $t } }] }) { nodes { id name } } }', { t: to });
        if (who.error) return fail(who.error, who.needs ? { needs: who.needs } : {});
        const people = who.data?.viewer ? [who.data.viewer] : who.data?.users?.nodes || [];
        const exact = people.filter((x) => x.name.toLowerCase() === to.toLowerCase());
        const one = people.length === 1 ? people[0] : exact.length === 1 ? exact[0] : null;
        if (!one) return fail(people.length ? `More than one person matches "${esc(to)}": ${people.map((x) => esc(x.name)).join(', ')}. Use the full name.` : `Nobody in Linear matches "${esc(to)}".`);
        input = { assigneeId: one.id, name: one.name };
      }
    }
    const { name, ...fields } = input;
    const u = await gql(fetchImpl, key, 'mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }', { id: n.id, input: fields });
    if (u.error) return fail(u.error, u.needs ? { needs: u.needs } : {});
    if (!u.data?.issueUpdate?.success) return fail('Linear did not change the issue.');
    return ok(req.cmd === 'close-issue' ? `Closed ${label}.` : name ? `Assigned ${label} to ${esc(clip(name, 80))}.` : `Unassigned ${label}.`);
  }

  return fail('Say "my issues", "open ENG-123", "close ENG-123", "assign ENG-123 to me" or "create a linear issue for ...".');
}

// ---- entry point ----
// req comes from the page, so every field is checked above before it is used. ctx: { env, login, anon, origin, fetchImpl }.
// ---- Thor commerce (read only) ----
// ctx.commerce is the injected store grant { base, grant, store, shopUrl? } or nothing. Nothing provides one yet.
const NO_STORE = 'No Thor store is connected to chat yet, so there is nothing to show. Login does not hand out store access yet; see docs/shop.md in flisk-sh/chat.';
// Thor commerce through connectors.flisk.si, when CONNECTORS_GATEWAY is on and the visitor is signed in: the gateway's vault holds the store grant.
const GW_STORE_NOT_CONNECTED = 'No Thor store is connected yet. Connect Thor in Flisk Connections (connectors.flisk.si), then ask again.';
const GW_STORE_DOWN = 'Flisk Connections could not read the store just now. Try again in a minute.';

// The gateway read of one commerce action, as the same { data } or { error, needs } shape the in-repo source returns.
async function commerceGatewayRead(ctx, action, args) {
  const r = await readAction(ctx.env, ctx.login, 'commerce', action, args, ctx.fetchImpl);
  const b = r.body || {};
  if (r.status === 200 && b.result && typeof b.result === 'object') return { data: b.result.data };
  if (r.status === 409 && (b.error === 'not_connected' || b.error === 'needs_reconnect')) return { error: GW_STORE_NOT_CONNECTED, needs: 'commerce' };
  if (r.status === 400 && b.error === 'args') return { error: clip(b.message, 150) || 'Check the request and try again.' };
  return { error: GW_STORE_DOWN };
}

const categoryNames = (products) => {
  const seen = new Map();
  for (const p of Array.isArray(products) ? products : []) for (const c of p?.categories || []) seen.set(c.id, c.name);
  return [...seen.values()].filter(Boolean);
};

// The same source shape thorSource gives (products, product, collections), read through the gateway.
function commerceGatewaySource(ctx) {
  return {
    products: async () => {
      const r = await commerceGatewayRead(ctx, 'products_list', {});
      if (r.error) return r;
      const d = r.data || {};
      return { products: Array.isArray(d.products) ? d.products : [], pageInfo: d.pageInfo || {} };
    },
    product: async (handle) => {
      const r = await commerceGatewayRead(ctx, 'product_get', { id: handle });
      if (r.error) return r;
      const p = r.data?.product ?? r.data;
      return p && typeof p === 'object' ? { product: p } : { error: 'Thor has no such product.' };
    },
    collections: async () => {
      // The commerce connector has no collections action: they are the categories of the products it lists.
      const r = await commerceGatewayRead(ctx, 'products_list', {});
      return r.error ? r : { names: categoryNames(r.data?.products) };
    },
  };
}

async function runCommerce(req, ctx) {
  if (gatewayOn(ctx.env) && !ctx.anon && ctx.login) return commerceAnswer(req, commerceGatewaySource(ctx), '');
  if (!ctx.commerce) return fail(NO_STORE);
  const source = thorSource({ fetchImpl: ctx.fetchImpl, conn: ctx.commerce });
  // The in-repo source: collections are the categories of the products Thor lists.
  const thorCollections = async () => {
    const r = await source.products({});
    if (r.error) return r;
    return { names: categoryNames(r.products) };
  };
  return commerceAnswer(req, { ...source, collections: thorCollections }, ctx.commerce.shopUrl);
}

async function commerceAnswer(req, source, shopUrl) {
  const shop = safeUrl(shopUrl).replace(/\/$/, '');
  const link = (p) => (shop ? `[${esc(clip(p.name, 100))}](${safeUrl(`${shop}/products/${encodeURIComponent(p.handle)}`)})` : esc(clip(p.name, 100)));
  const line = (p) => `- ${link(p)}${p.priceText ? ` · ${esc(clip(p.priceText, 40))}` : ''}`;
  if (req.cmd === 'products') {
    const r = await source.products({});
    if (r.error) return fail(esc(r.error), r.needs ? { needs: r.needs } : {});
    if (!r.products.length) return ok('The store has no products to show right now.');
    return ok(['**Products** · prices as Thor gives them', '', ...r.products.slice(0, 12).map(line), ...(r.pageInfo.hasNext ? ['', '_There are more; open the shop to see them all._'] : [])].join('\n'));
  }
  if (req.cmd === 'collections') {
    const r = await source.collections();
    if (r.error) return fail(esc(r.error), r.needs ? { needs: r.needs } : {});
    if (!r.names.length) return ok('The store has no categories to show right now.');
    return ok(['**Collections** · the store\'s categories', '', ...r.names.slice(0, 20).map((n) => `- ${esc(clip(n, 60))}`)].join('\n'));
  }
  if (req.cmd === 'get-product') {
    const handle = String(req.handle || '');
    if (!handle) return fail('Say which product, for example "open product <handle>".');
    const r = await source.product(handle);
    if (r.error) return fail(esc(r.error), r.needs ? { needs: r.needs } : {});
    const p = r.product;
    const vs = (p.variants || []).slice(0, 8).map((v) => `- ${esc(clip(v.name, 80))}${v.priceText ? ` · ${esc(clip(v.priceText, 40))}` : ''}${v.available === false ? ' · not available' : ''}`);
    return ok([`**${esc(clip(p.name, 120))}**${p.priceText ? ` · ${esc(clip(p.priceText, 40))}` : ''}`, ...(p.description ? ['', esc(clip(p.description, 400))] : []), ...(vs.length ? ['', ...vs] : []), ...(shop ? ['', `[Open in the shop](${safeUrl(`${shop}/products/${encodeURIComponent(p.handle)}`)})`] : [])].join('\n'));
  }
  return fail('Say "show shop products", "list shop collections" or "open product <handle>".');
}

export async function runConnector(req, ctx) {
  const r = req && typeof req === 'object' ? req : {};
  const c = { ...ctx, fetchImpl: ctx.fetchImpl || fetch };
  try {
    if (r.id === 'search') return await runSearch(r, c);
    if (r.id === 'maps') return await runMaps(r, c);
    if (r.id === 'weather') return await runWeather(r, c);
    if (r.id === 'github') return await runGithub(r, c);
    if (r.id === 'linear') return await runLinear(r, c);
    if (r.id === 'commerce') return await runCommerce(r, c);
  } catch (e) {
    return fail(`That did not work: ${esc(clip(e?.message, 120))}`);
  }
  return fail('That connector is not available.');
}
