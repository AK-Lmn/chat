import { CAPABILITIES } from './capabilities.generated.js';
import { readVia } from './connectors-gateway.js';
// Widgets: cards the chat draws from data, instead of one paragraph of text.
//
// One widget = one entry in WIDGETS below. The task loop (loop.js) lists them in the model's prompt, validates what the
// model sends, runs the entry, and emits { type: 'widget', kind, data } for the page, which draws it (page.js, WIDGET_DRAW).
// The model only ever sends data (JSON), never HTML or script, so a widget cannot inject anything into the page.
//
// Entry:
//   id        the "kind" the model sends:  {"widget": {"kind": "<id>", ...}}
//   title     what the user sees on the card header fallback
//   prompt    one line for the model: the shape to send and when to use it
//   needsComputer  true when run() needs the Linux computer (ctx.computer, ctx.podId); the loop starts one first
//   clean(input)   -> the cleaned input, or null when it is not valid (the model is told and tries again)
//   run(input, ctx) -> { data, summary } or { error }. data goes to the page; summary (a short text) goes back to the
//                      model so its final "say" can talk about what the card shows.
//   ctx = { fetch, computer, podId, citable, maps, gateway } (citable and maps: service bindings to those Workers, or null;
//         gateway: { env, login } when the connectors gateway serves weather and day out, or null for the in-chat path)

const WEATHER = {
  0: ['Clear', 'sun'], 1: ['Mostly clear', 'sun'], 2: ['Partly cloudy', 'partly'], 3: ['Overcast', 'cloud'],
  45: ['Fog', 'cloud'], 48: ['Fog', 'cloud'],
  51: ['Light drizzle', 'rain'], 53: ['Drizzle', 'rain'], 55: ['Heavy drizzle', 'rain'],
  61: ['Light rain', 'rain'], 63: ['Rain', 'rain'], 65: ['Heavy rain', 'rain'],
  66: ['Freezing rain', 'rain'], 67: ['Freezing rain', 'rain'],
  71: ['Light snow', 'snow'], 73: ['Snow', 'snow'], 75: ['Heavy snow', 'snow'], 77: ['Snow grains', 'snow'],
  80: ['Light showers', 'rain'], 81: ['Showers', 'rain'], 82: ['Heavy showers', 'rain'],
  85: ['Snow showers', 'snow'], 86: ['Snow showers', 'snow'],
  95: ['Thunderstorm', 'storm'], 96: ['Thunderstorm with hail', 'storm'], 99: ['Thunderstorm with hail', 'storm'],
};
const sky = (code) => WEATHER[code] || ['Unknown', 'cloud'];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

// The card and the summary the model reads. Every day's numbers are in the text, so the model must not make them up.
function weatherResult(data) {
  const d0 = data.days[0];
  const dayLines = data.days.map((d) => `${d.date}: ${d.sky}, high ${d.high}${data.unit}, low ${d.low}${data.unit}, rain ${d.rain}%`).join('; ');
  return { data, summary: `Weather card shown for ${data.place}: now ${data.now.temp}${data.unit} and ${data.now.sky.toLowerCase()}, today ${d0.low} to ${d0.high}${data.unit}, rain chance ${d0.rain}%. Next 7 days (use only these numbers): ${dayLines}.` };
}

// The forecast from connectors.flisk.si gives words, not WMO codes, so the card's icon is read off the word.
const iconOf = (label) => (/thunder/i.test(label) ? 'storm' : /snow/i.test(label) ? 'snow' : /rain|drizzle|shower/i.test(label) ? 'rain' : /clear/i.test(label) ? 'sun' : /partly/i.test(label) ? 'partly' : 'cloud');

// The same card through connectors.flisk.si (weather.find_place, then weather.forecast). The gateway's forecast has no
// hourly line and no humidity, so those are left empty; the card draws without its 24-hour line.
async function weatherViaGateway({ place, units }, gateway, fetch) {
  const f = units === 'f';
  const found = await readVia(gateway.env, gateway.login, 'weather', 'find_place', { name: place }, fetch);
  if (found.error) return { error: 'the weather service did not answer' };
  const g = found.data;
  if (!g) return { error: `I could not find a place called "${place}"` };
  const r = await readVia(gateway.env, gateway.login, 'weather', 'forecast', { latitude: g.latitude, longitude: g.longitude, days: 7, units: f ? 'f' : 'c' }, fetch);
  const w = r.data;
  if (r.error || !w?.now || !Array.isArray(w.days) || !w.days.length) return { error: 'the weather service did not answer' };
  const days = w.days.map((d) => ({ date: d.date, sky: d.sky, icon: iconOf(d.sky), high: num(d.max), low: num(d.min), rain: num(d.rainPct) }));
  const data = {
    place: [g.name, g.country].filter(Boolean).join(', '), unit: f ? '°F' : '°C', wind: f ? 'mph' : 'km/h',
    now: { temp: num(w.now.temp), feels: num(w.now.feelsLike), humidity: null, wind: f && num(w.now.windKmh) !== null ? Math.round(w.now.windKmh * 0.621371 * 10) / 10 : num(w.now.windKmh), sky: w.now.sky, icon: iconOf(w.now.sky) },
    hours: [], days,
  };
  return weatherResult(data);
}

// Open-Meteo: free, no key. One call finds the place, one gets the forecast. Runs in the Worker, so no computer is needed.
// With ctx.gateway (the flag is on and the visitor is signed in) the same lookup goes through connectors.flisk.si.
async function weather({ place, units }, { fetch, gateway }) {
  if (gateway) return weatherViaGateway({ place, units }, gateway, fetch);
  const geo = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(place)}`).then((r) => r.json()).catch(() => null);
  const g = geo?.results?.[0];
  if (!g) return { error: `I could not find a place called "${place}"` };
  const f = units === 'f';
  const url = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
    latitude: g.latitude, longitude: g.longitude, timezone: 'auto', forecast_days: '7',
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code',
    hourly: 'temperature_2m', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    temperature_unit: f ? 'fahrenheit' : 'celsius', wind_speed_unit: f ? 'mph' : 'kmh',
  });
  const w = await fetch(url).then((r) => r.json()).catch(() => null);
  if (!w?.current || !w?.daily) return { error: 'the weather service did not answer' };
  const [now, icon] = sky(w.current.weather_code);
  const days = w.daily.time.map((t, i) => {
    const [text, ic] = sky(w.daily.weather_code[i]);
    return { date: t, sky: text, icon: ic, high: num(w.daily.temperature_2m_max[i]), low: num(w.daily.temperature_2m_min[i]), rain: num(w.daily.precipitation_probability_max[i]) };
  });
  // The next 24 hours, every 3rd hour, for the line under the big number.
  const from = Math.max(0, w.hourly.time.findIndex((t) => t >= w.current.time.slice(0, 13)));
  const hours = [];
  for (let i = from; i < from + 24 && i < w.hourly.time.length; i += 3) hours.push({ time: w.hourly.time[i].slice(11, 16), temp: num(w.hourly.temperature_2m[i]) });
  const data = {
    place: [g.name, g.admin1, g.country].filter(Boolean).join(', '), unit: f ? '°F' : '°C', wind: f ? 'mph' : 'km/h',
    now: { temp: num(w.current.temperature_2m), feels: num(w.current.apparent_temperature), humidity: num(w.current.relative_humidity_2m), wind: num(w.current.wind_speed_10m), sky: now, icon },
    hours, days,
  };
  return weatherResult(data);
}

function chartClean(i) {
  const type = i.type === 'bar' ? 'bar' : i.type === 'area' ? 'area' : 'line';
  const labels = Array.isArray(i.labels) ? i.labels.slice(0, 60).map((l) => str(l, 24)) : [];
  const series = (Array.isArray(i.series) ? i.series : []).slice(0, 6).map((s) => ({ name: str(s?.name, 40), values: Array.isArray(s?.values) ? s.values.slice(0, 60).map(num) : [] }));
  if (labels.length < 2 || !series.length || series.some((s) => s.values.length !== labels.length || s.values.every((v) => v === null))) return null;
  return { type, title: str(i.title, 80), unit: str(i.unit, 12), source: str(i.source, 120), labels, series };
}

// flisk status only sees a project from inside its folder, and the computer starts in the home folder: go to the
// project first (the Flisk recipe's ~/app, the system action's /tmp/flisk-system, or any folder under home that has
// a .flisk folder or service.json files), then ask.
export const SERVICES_CMD = [
  'export PATH=$HOME/.local/bin:$PATH',
  'for d in "$HOME/app" /tmp/flisk-system "$HOME"/*/; do',
  '  if [ -d "$d/.flisk" ] || [ -f "$d/service.json" ] || ls "$d"/*/service.json >/dev/null 2>&1; then cd "$d" && break; fi',
  'done',
  'flisk status --json 2>/dev/null || true',
].join('\n');

// The services of a Flisk project running on the computer. flisk status --json lists them; the widget keeps the useful fields.
async function services(_input, { computer, podId }) {
  const r = await computer.run(podId, SERVICES_CMD);
  if (r.error) return { error: r.error };
  let j;
  try { j = JSON.parse(r.data.stdout); } catch { return { error: 'there is no running Flisk project on this computer yet (run flisk up first)' }; }
  const d = j?.data || j;
  const native = d?.runtime === 'native';
  const list = (Array.isArray(d?.resources) ? d.resources : []).slice(0, 30).map((x) => ({
    name: str(x.name, 40), type: str(x.type, 24), stack: str(x.stack, 24),
    status: str(x.status || x.state || (d?.tilt?.readiness?.ready ? 'ready' : 'starting'), 24),
    port: num(x.port) ?? num(Array.isArray(x.ports) ? x.ports[0] : null),
  })).filter((x) => x.name);
  if (!list.length) return { error: 'flisk status shows no services' };
  return { data: { runtime: native ? 'local processes' : 'containers', ready: !!d?.tilt?.readiness?.ready, services: list }, summary: `Services card shown: ${list.map((x) => `${x.name} (${x.status})`).join(', ')}.` };
}

// Grow: the last step after a build. The model writes the words (who would buy, where they are, email drafts) and chat adds
// a Citable check of the live link: can ChatGPT, Claude, Perplexity and Google read and cite the page. Nothing is sent to
// anyone: each email is a draft the user opens in their own Gmail or mail app, adds a recipient to and sends themselves.
// Citable runs on the same Cloudflare account, so the Worker reaches it through a service binding (ctx.citable); a Worker
// cannot fetch another Worker by its public address on the same domain.
export const CITABLE_URL = 'https://citable.flisk.si/api/check?url=';
const httpUrl = (v) => {
  try { const u = new URL(str(v, 300)); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; }
};
function growClean(i) {
  const url = httpUrl(i.url);
  const product = str(i.product, 160);
  const buyers = str(i.buyers, 400);
  const pitch = str(i.pitch, 200);
  const places = (Array.isArray(i.places) ? i.places : []).slice(0, 10)
    .map((p) => ({ name: str(p?.name, 60), why: str(p?.why, 160), url: httpUrl(p?.url) }))
    .filter((p) => p.name);
  const emails = (Array.isArray(i.emails) ? i.emails : []).slice(0, 10)
    .map((e) => ({ to: str(e?.to, 80), subject: str(e?.subject, 120), body: String(e?.body ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, 1500) }))
    .filter((e) => e.subject && e.body);
  if (!url || !buyers || !places.length || !emails.length) return null;
  return { url, product, buyers, pitch, places, emails };
}
async function grow(input, { fetch, citable }) {
  const call = citable || fetch;
  let check = null;
  try {
    const r = await call(CITABLE_URL + encodeURIComponent(input.url), { headers: { accept: 'application/json', 'user-agent': 'flisk-chat' }, signal: AbortSignal.timeout(20000) });
    const j = r.ok ? await r.json() : null;
    if (j && num(j.score) !== null) {
      const fixes = (Array.isArray(j.checks) ? j.checks : []).filter((c) => c && (c.status === 'fail' || c.status === 'warn'))
        .slice(0, 3).map((c) => ({ title: str(c.title, 100), summary: str(c.summary, 220) }));
      check = { score: j.score, grade: str(j.grade, 2), fixes, report: `https://citable.flisk.si/${encodeURIComponent(new URL(input.url).host)}` };
    }
  } catch { check = null; }
  const seen = check ? `AI search check: ${check.score}/100 (${check.grade})${check.fixes.length ? `, to fix: ${check.fixes.map((f) => f.title).join('; ')}` : ', nothing to fix'}.` : 'The AI search check did not answer this time.';
  return {
    data: { ...input, check },
    summary: `Grow card shown for ${input.url}: ${input.places.length} places to find buyers, ${input.emails.length} email drafts the user opens in Gmail and sends themselves. ${seen}`,
  };
}

// Day out ideas from maps.flisk.si (/api/dayout, described in capabilities/maps.json): places for a group near a place
// on a date, with the forecast; indoor first in rain, too-old or closed places left out with the reason.
export const DAYOUT_URL = 'https://maps.flisk.si/api/dayout';
const INTERESTS = ['rides', 'swimming', 'animals', 'museum', 'skating', 'christmas', 'fairytales', 'playground', 'bowling', 'active', 'sights'];
function dayoutClean(i) {
  const near = str(i.near, 100);
  if (!near) return null;
  // A date in the past or months ahead is a guess by the model (it has been told today's date): use today instead.
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(i.date || '')) ? String(i.date) : '';
  const ahead = day ? (Date.parse(day) - Date.parse(new Date().toISOString().slice(0, 10))) / 864e5 : NaN;
  const date = ahead >= 0 && ahead <= 60 ? day : '';
  const adults = Number.isInteger(i.adults) && i.adults >= 0 && i.adults <= 20 ? i.adults : 2;
  const kids = (Array.isArray(i.kids) ? i.kids : []).filter((k) => Number.isInteger(k) && k >= 0 && k <= 17).slice(0, 12);
  const km = [5, 10, 25, 50, 100].includes(i.km) ? i.km : 25;
  const want = (Array.isArray(i.want) ? i.want : []).map((w) => String(w).toLowerCase()).filter((w) => INTERESTS.includes(w));
  return { near, date, adults, kids, km, want, indoor: i.indoor === true };
}
// The day out through connectors.flisk.si (maps.day_out). The input is already cleaned by dayoutClean, so the gateway's
// own checks pass, and its places are put in the card's shape.
async function dayoutViaGateway(input, gateway, fetch) {
  const r = await readVia(gateway.env, gateway.login, 'maps', 'day_out', { near: input.near, date: input.date, adults: input.adults, kids: input.kids, km: input.km, want: input.want, indoor: input.indoor }, fetch);
  if (r.error) return { error: str(r.error, 200) };
  const d = r.data || {};
  const card = (p) => ({ name: str(p.name, 120), kind: str(p.kind, 40), km: num(p.km), facts: (Array.isArray(p.facts) ? p.facts : []).map((f) => str(f, 80)).slice(0, 6), why: str(p.why, 120), town: str(p.town, 60), web: str(p.web, 300), map: str(p.mapUrl, 400) });
  const data = {
    near: str(d.near, 100), date: str(d.date, 10), weather: str(d.weather, 10), rain: num(d.rain), tmax: num(d.tmax),
    km: num(d.km), count: num(d.count) ?? 0, kids: input.kids, adults: input.adults,
    places: (Array.isArray(d.places) ? d.places : []).map(card).filter((p) => p.name),
    left: (Array.isArray(d.left) ? d.left : []).map(card).filter((p) => p.name && p.why).slice(0, 5),
    map: str(d.mapUrl, 300) || 'https://maps.flisk.si/', built: d.built === true,
  };
  return dayoutResult(data);
}

async function dayout(input, { fetch, maps, gateway }) {
  if (gateway) return dayoutViaGateway(input, gateway, fetch);
  const q = new URLSearchParams({ near: input.near, adults: String(input.adults), km: String(input.km), limit: '8' });
  if (input.date) q.set('date', input.date);
  if (input.kids.length) q.set('kids', input.kids.join(','));
  if (input.want.length) q.set('want', input.want.join(','));
  if (input.indoor) q.set('indoor', 'true');
  let d;
  try {
    // maps.flisk.si is a Worker on the same zone: a public fetch fails, so the MAPS service binding when there is one.
    const r = await (maps || fetch)(`${DAYOUT_URL}?${q}`, { headers: { accept: 'application/json', 'user-agent': 'flisk-chat' }, signal: AbortSignal.timeout(20000) });
    d = await r.json().catch(() => null);
    if (!r.ok) return { error: d?.error ? `maps.flisk.si: ${str(d.error, 200)}` : 'maps.flisk.si did not answer' };
  } catch {
    return { error: 'maps.flisk.si did not answer' };
  }
  if (!Array.isArray(d?.places)) return { error: 'maps.flisk.si sent no places' };
  const place = (p) => ({ name: str(p.name, 120), kind: str(p.kind, 40), km: num(p.km), facts: (Array.isArray(p.facts) ? p.facts : []).map((f) => str(f, 80)).slice(0, 6), why: str(p.why, 120), town: str(p.town, 60), web: /^https:\/\//.test(p.web || '') ? str(p.web, 300) : '', map: /^https:\/\/maps\.flisk\.si\//.test(p.map_url || '') ? str(p.map_url, 400) : '' });
  const data = {
    near: str(d.near?.name, 100), date: str(d.date, 10), weather: str(d.weather?.weather, 10), rain: num(d.weather?.rain), tmax: num(d.weather?.tmax),
    km: num(d.km), count: num(d.count) ?? 0, kids: input.kids, adults: input.adults,
    places: d.places.map(place).filter((p) => p.name), left: (Array.isArray(d.left_out) ? d.left_out : []).map(place).filter((p) => p.name && p.why).slice(0, 5),
    map: /^https:\/\/maps\.flisk\.si\//.test(d.map_url || '') ? str(d.map_url, 300) : 'https://maps.flisk.si/', built: d.coverage === 'built',
  };
  return dayoutResult(data);
}

// The card and the summary the model reads, from the day-out data (the same for the in-chat path and the gateway).
function dayoutResult(data) {
  const sky = data.weather === 'unknown' ? 'no forecast yet' :`${data.weather}${data.rain != null ? `, ${data.rain}% rain` : ''}${data.tmax != null ? `, up to ${data.tmax}°C` : ''}`;
  return {
    data,
    summary: `Day out card shown for near ${data.near} on ${data.date} (${sky}), ${data.count} places fit within ${data.km} km:\n${data.places.map((p, i) => `${i + 1}. ${p.name} (${p.kind}, ${p.km} km): ${p.facts.join(', ')}`).join('\n')}${data.left.length ? `\nLeft out: ${data.left.map((p) => `${p.name} (${p.why})`).join('; ')}` : ''}${data.built ? '' : '\nThe map places for this area are not built yet; only hand-checked places were considered.'}`,
  };
}

// Reads a public web page or feed from the Worker. The in-tab computer has no internet, and a cloud one may be slow:
// this works everywhere. RSS/Atom gives titles and links; HTML gives its text. Nothing is drawn; the model gets the text.
// Hosts that point inside a network: loopback, private and link-local IPv4 ranges, IPv6 literals, and local names.
// Every redirect hop is checked too, so a public page cannot send the Worker to one of these.
export const isPrivateHost = (host) => {
  if (/^\[/.test(host) || /^(localhost$|.*\.(localhost|local|internal)$)/.test(host)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
};
export async function web({ url }, { fetch, webRead = null }) {
  let u;
  try { u = new URL(url); } catch { return { error: 'that is not a web address' }; }
  if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) return { error: 'only public http(s) addresses' };
  if (webRead) return webRead(u.href); // connectors.flisk.si does the redirect and address checks (ADR 0108)
  let r = null;
  for (let hop = 0; hop < 5; hop++) {
    r = await fetch(u.href, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; FliskChat/1.0)', accept: '*/*' }, redirect: 'manual' }).catch((e) => ({ error: String(e?.message || e) }));
    const next = r.status >= 300 && r.status < 400 ? r.headers?.get?.('location') : null;
    if (!next) break;
    let to;
    try { to = new URL(next, u); } catch { return { error: 'that page sent the chat to a bad address' }; }
    if (!/^https?:$/.test(to.protocol) || isPrivateHost(to.hostname)) return { error: 'that page sent the chat to a private address' };
    u = to;
    if (hop === 4) return { error: `${u.hostname} redirected too many times. Try another address.` };
  }
  if (r.error) return { error: `could not reach ${u.hostname}: ${r.error}. Try another address.` };
  if (!r.ok) return { error: `${u.hostname} answered ${r.status}. Try another address.` };
  const body = (await r.text().catch(() => '')).slice(0, 400000);
  const dec = (t) => t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  const items = [...body.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].slice(0, 15).map((m) => {
    const x = m[0];
    const title = dec(x.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
    const link = dec(x.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] || '') || x.match(/<link[^>]*href="([^"]+)"/i)?.[1] || '';
    return title ? `- ${title}${link ? ` (${link})` : ''}` : '';
  }).filter(Boolean);
  const text = items.length ? items.join('\n') : dec(body.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')).slice(0, 6000);
  if (!text) return { error: `${u.hostname} gave an empty page. Try another address.` };
  return { data: { url: u.href, host: u.hostname, count: items.length }, summary: `${u.href}:\n${text}` };
}

// What visitors say to ask for a capability, from the service's own capabilities.json (see scripts/sync-capabilities.mjs).
const asksOf = (id) => CAPABILITIES.flatMap((m) => m.capabilities).find((c) => c.id === id)?.asks || [];

export const WIDGETS = {
  web: {
    id: 'web', title: 'Web',
    prompt: '{"widget": {"kind": "web", "url": "<public https address>"}} reads a web page, an RSS feed or a JSON API without a key and gives you its text (feeds as titles with links). Works with no computer and with the in-tab computer that has no internet. Use it for news (https://feeds.bbci.co.uk/news/rss.xml, https://hnrss.org/frontpage, https://news.google.com/rss), prices, lookups and any page; if one address fails, try another. In "say", write each item as a "- [title](link)" line so the user can open it.',
    clean: (i) => (str(i.url, 500) ? { url: str(i.url, 500) } : null),
    run: web,
  },
  weather: {
    id: 'weather', title: 'Weather',
    prompt: '{"widget": {"kind": "weather", "place": "<city>", "units": "c"}} for the weather or a forecast anywhere ("units": "f" for Fahrenheit and mph). Draws a card with now, the next hours and 7 days. No computer is needed. Then "say" one line on now, a Day | Sky | High / Low | Rain table of the 7 days copied exactly from the result, and two or three bullets on what it means (a coat, rain, a good day for a walk).',
    clean: (i) => (str(i.place, 80) ? { place: str(i.place, 80), units: i.units === 'f' ? 'f' : 'c' } : null),
    run: weather,
  },
  chart: {
    id: 'chart', title: 'Chart',
    prompt: '{"widget": {"kind": "chart", "type": "line", "title": "<title>", "unit": "<unit>", "source": "<where the numbers come from>", "labels": ["Mon", "Tue"], "series": [{"name": "<name>", "values": [1, 2]}]}} to draw a colourful interactive chart (hover shows the numbers, the legend hides a series): "type" is "line", "bar" or "area". Use it for any stats, numbers, trends or data request, with real numbers you have read (up to 60 points, 6 series, every series as long as labels). For big data compute it on the computer first and send only the points to plot. Then "say" what the chart shows in one or two sentences.',
    clean: chartClean,
    run: (input) => ({ data: input, summary: `Chart "${input.title}" shown with ${input.labels.length} points.` }),
  },
  services: {
    id: 'services', title: 'Services', needsComputer: true,
    prompt: '{"widget": {"kind": "services"}} after "flisk up" has started a project on the computer: draws each service with its state. Then "say" which one to open or what is not ready.',
    clean: () => ({}),
    run: services,
  },
  dayout: {
    id: 'dayout', title: 'Day out',
    prompt: '{"widget": {"kind": "dayout", "near": "<town, place or lat,lon>", "date": "YYYY-MM-DD", "adults": 2, "kids": [3, 7], "km": 25, "want": ["swimming"], "indoor": true}} when the user wants ideas for a day out, a trip or an outing, things to do with kids or family, or where to go when it rains: real places from maps.flisk.si (playgrounds, indoor play, pools, zoos, museums, theme parks, ice rinks, national parks, sights) checked against the forecast, the children\'s ages and opening days. "kids" are the ages; leave out what the user did not say ("date" is today, "km" 25: one of 5, 10, 25, 50, 100). "want" is any of ' + INTERESTS.join(', ') + '. Send "indoor": true when the user asks for indoor places, or says they want to stay inside, out of the rain or cold; leave it out otherwise. Ask nothing first: use what the user said, or their town from this chat. No computer is needed. Then "say" the two or three best picks and why in a few bullets, and what was left out if it matters (rain, closed, too young). Any of these asks means this card: ' + asksOf('day_out').map((a) => `"${a}"`).join(', ') + '.',
    clean: dayoutClean,
    run: dayout,
  },
  grow: {
    id: 'grow', title: 'Grow it',
    prompt: '{"widget": {"kind": "grow", "url": "<the live link from this chat>", "product": "<what it is, one line>", "buyers": "<who would pay for it and why, two sentences, specific: role, size of business, the problem>", "pitch": "<one line that would make them reply>", "places": [{"name": "<a real community, directory, subreddit, newsletter or event where those buyers are>", "why": "<one short line>", "url": "<its address if you are sure, else leave it out>"}], "emails": [{"to": "<the kind of person, never a name or address>", "subject": "<short>", "body": "<under 90 words, plain, one question at the end, sign off with [Your name]>"}]}} when the user says "Grow it", or asks to promote, market or advertise their website or app, or asks how to find customers, users or visitors for it (also in the same message that asks for a site: build the site first, then this card with its published link): 5 to 8 places, 5 emails, each to a different kind of buyer. Use what you know of the product from this chat; no computer is needed. The card also checks whether AI search can read the live page. Then "say" the first step to take today in one or two sentences. Any of these asks means this card: ' + asksOf('grow').map((a) => `"${a}"`).join(', ') + '.',
    clean: growClean,
    run: grow,
  },
};

// The widget lines for the model's prompt, built from the registry so a new entry shows up with no other edit.
export const widgetPrompt = () => Object.values(WIDGETS).map((w) => `- ${w.prompt}`).join('\n');

// The action the model sent -> { widget, input } or { error } (the model is told the error and tries again).
export function parseWidget(raw) {
  const w = WIDGETS[raw?.kind];
  if (!w) return { error: `there is no widget called "${str(raw?.kind, 30)}". Use one of: ${Object.keys(WIDGETS).join(', ')}` };
  const input = w.clean(raw);
  if (!input) return { error: `the ${w.id} widget needs different data. Send it like this: ${w.prompt}` };
  return { widget: w, input };
}
