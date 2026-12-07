// Chat's client for connectors.flisk.si, the one service that owns every connector. Chat is a server-to-server caller:
// it mints a short-lived "fa1" app token for the signed-in login (never sent to a browser) and calls the connectors API.
// Off unless CONNECTORS_GATEWAY=1 and CONNECTORS_APP_SECRET are both set.
const enc = new TextEncoder();
const APP = 'chat';
const TOKEN_TTL_S = 120;
// A stalled connectors answer must not hold the settings page open: the call is cut off after this long and reads as a 502.
const TIMEOUT_MS = 12000;
const SCOPE_NAMES = ['read', 'write', 'spend', 'approve', 'manage'];
const LOGIN = /^[A-Za-z0-9-]{1,39}$/;

export const gatewayOn = (env) => env.CONNECTORS_GATEWAY === '1' && !!env.CONNECTORS_APP_SECRET;
const GUEST = /^anon-[0-9a-f]{16}$/;
// Trailing slashes dropped with a loop, not a regex, so a long run of them costs linear time.
export const connectorsOrigin = (env) => {
  const o = String(env.CONNECTORS_ORIGIN || 'https://connectors.flisk.si');
  let e = o.length;
  while (e > 0 && o[e - 1] === '/') e--;
  return o.slice(0, e);
};
const baseOf = connectorsOrigin;

// base64url without padding, of UTF-8 bytes (or of raw bytes when given a Uint8Array).
function b64url(input) {
  const bytes = typeof input === 'string' ? enc.encode(input) : input;
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// "fa1." + b64url(JSON payload) + "." + b64url(HMAC-SHA256(secret, "fa1." + b64url(JSON payload))). Null when it cannot be minted.
// A signed-in login only: an anonymous login is refused here (see mintGuestToken).
async function sign(env, login, scopes, now) {
  const secret = env.CONNECTORS_APP_SECRET;
  if (!secret) return null;
  const granted = (Array.isArray(scopes) ? scopes : []).filter((s) => SCOPE_NAMES.includes(s));
  if (!granted.length) return null;
  const payload = b64url(JSON.stringify({ app: APP, login, exp: Math.floor(now / 1000) + TOKEN_TTL_S, scopes: granted }));
  const signed = `fa1.${payload}`;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(signed));
  return `${signed}.${b64url(new Uint8Array(sig))}`;
}

export async function mintAppToken(env, login, scopes, now = Date.now()) {
  if (typeof login !== 'string' || !LOGIN.test(login) || /^anon-/i.test(login)) return null;
  return sign(env, login, scopes, now);
}

// A guest (login anon-<16 hex>, the visitor of a public shop) gets one token, scope read only. connectors.flisk.si lets a guest run
// kind "none" reads only (its ADR 0006), so this token can reach thor-storefront and nothing else.
export async function mintGuestToken(env, login, scopes, now = Date.now()) {
  if (typeof login !== 'string' || !GUEST.test(login)) return null;
  if (!Array.isArray(scopes) || scopes.length !== 1 || scopes[0] !== 'read') return null;
  return sign(env, login, scopes, now);
}

// Calls the connectors API and returns { status, body }. A network or parse failure is a 502 for the caller to show.
async function request(env, login, scopes, method, path, payload, fetchImpl, now) {
  const token = GUEST.test(login) ? await mintGuestToken(env, login, scopes, now) : await mintAppToken(env, login, scopes, now);
  if (!token) return { status: 401, body: { error: 'sign in first' } };
  const headers = { authorization: `App ${token}`, accept: 'application/json' };
  if (payload !== undefined) headers['content-type'] = 'application/json';
  try {
    // In production the CONNECTORS service binding carries the call: a Worker cannot fetch another Worker's public address on the
    // same zone (Cloudflare refuses it). Tests and local runs have no binding and use fetchImpl.
    const send = env.CONNECTORS && typeof env.CONNECTORS.fetch === 'function' ? (url, init) => env.CONNECTORS.fetch(url, init) : fetchImpl;
    const res = await send(`${baseOf(env)}${path}`, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload), redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = await res.json().catch(() => ({ error: 'the connectors service sent no JSON' }));
    return { status: res.status, body };
  } catch {
    return { status: 502, body: { error: 'connectors are unavailable' } };
  }
}

const OFF = { status: 404, body: { error: 'not found' } };

// The connections this login has, as connectors.flisk.si lists them.
export async function connections(env, login, fetchImpl = fetch, now = Date.now()) {
  if (!gatewayOn(env)) return OFF;
  return request(env, login, ['read'], 'GET', '/api/connections', undefined, fetchImpl, now);
}

// One action of one connector. Reads answer at once; write and spend answer 202 with a pending id the user approves.
export async function call(env, login, connector, action, args, fetchImpl = fetch, now = Date.now()) {
  if (!gatewayOn(env)) return OFF;
  return request(env, login, ['read', 'write', 'spend'], 'POST', '/api/call', { connector, action, args: args ?? {} }, fetchImpl, now);
}

// One read (scope read only) of one connector action, for a signed-in login or a guest. Reads answer 200 with {result: {untrusted, source, data}}.
export async function readAction(env, login, connector, action, args, fetchImpl = fetch, now = Date.now()) {
  if (!gatewayOn(env)) return OFF;
  return request(env, login, ['read'], 'POST', '/api/call', { connector, action, args: args ?? {} }, fetchImpl, now);
}

// Disconnect one connector: its vault row for this login is marked revoked at the connectors service.
export async function revoke(env, login, connector, fetchImpl = fetch, now = Date.now()) {
  if (!gatewayOn(env)) return OFF;
  return request(env, login, ['manage'], 'POST', '/api/revoke', { connector }, fetchImpl, now);
}

// True when connectors.flisk.si lists this connector as connected for the login; false on any failure.
export async function isConnected(env, login, connector, fetchImpl = fetch, now = Date.now()) {
  const r = await connections(env, login, fetchImpl, now);
  const list = r.status === 200 && Array.isArray(r.body?.connections) ? r.body.connections : [];
  return list.some((c) => c && c.name === connector && c.status === 'connected');
}

// Sign-out: every vault row this login has is marked revoked at the connectors service.
export async function revokeAll(env, login, fetchImpl = fetch, now = Date.now()) {
  if (!gatewayOn(env)) return OFF;
  return request(env, login, ['manage'], 'POST', '/api/revoke-all', {}, fetchImpl, now);
}

// Whether a read goes through the gateway: the flag is on and the visitor is signed in. Chat cannot mint a token for a guest
// (mintAppToken refuses anon- logins), so a guest keeps the in-chat path.
export const usesGateway = (env, login) => gatewayOn(env) && typeof login === 'string' && login !== '' && !/^anon-/i.test(login);

// One read through the gateway: { data } with the unwrapped result, or { error } with a short reason for the answer.
export async function readVia(env, login, connector, action, args, fetchImpl = fetch) {
  const r = await call(env, login, connector, action, args, fetchImpl);
  const result = r.body?.result;
  if (r.status === 200 && result && typeof result === 'object') return { data: result.data };
  return { error: String(r.body?.error || `HTTP ${r.status}`).slice(0, 200) };
}

// The user's yes to a write or spend the gateway held (ADR 0005): POST /api/pending/<id>/approve with an app token that has scope approve.
// The id is checked here so a path cannot be bent into another connectors route. 200 {result}, 410 when expired or used.
const PENDING_ID = /^[A-Za-z0-9_-]{1,64}$/;
export async function approve(env, login, id, fetchImpl = fetch, now = Date.now()) {
  if (!gatewayOn(env)) return OFF;
  if (typeof id !== 'string' || !PENDING_ID.test(id)) return { status: 400, body: { error: 'send the pending id' } };
  return request(env, login, ['approve'], 'POST', `/api/pending/${id}/approve`, undefined, fetchImpl, now);
}

// The held args the pending card shows. A key named token, secret or key is dropped at any depth, so a credential never reaches the page.
// Every value becomes plain text, cut to 200 characters; at most 20 keys are kept.
const SECRET_KEY = /^(token|secret|key)$/i;
// Linear names an issue "key" (ENG-7): the person must see which one they approve.
const ISSUE_KEY = /^[A-Z][A-Z0-9]{0,9}-\d{1,7}$/;
const ARG_KEYS = 20;
const ARG_TEXT = 200;
const clipText = (s) => String(s).replace(/[\u0000-\u001f]/g, ' ').slice(0, ARG_TEXT);
export function cardArgs(args, depth = 0) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || depth > 3) return {};
  const out = {};
  for (const [k, v] of Object.entries(args).slice(0, ARG_KEYS)) {
    if ((SECRET_KEY.test(k) && !(k === 'key' && ISSUE_KEY.test(v))) || v === undefined || v === null) continue;
    const name = clipText(k).slice(0, 60);
    if (typeof v === 'string') out[name] = clipText(v);
    else if (typeof v === 'number' || typeof v === 'boolean') out[name] = String(v);
    else if (typeof v === 'object') out[name] = clipText(JSON.stringify(cardArgs(v, depth + 1)));
  }
  return out;
}

// The pending card for a 202 answer of call(): { id, summary, args } the page can show, or null when the answer is not a pending one.
// args holds the held arguments as text (see cardArgs); it is {} when the held action had none.
export function pendingOf(r) {
  const p = r?.status === 202 ? r.body?.pending : null;
  if (!p || typeof p.id !== 'string' || !PENDING_ID.test(p.id)) return null;
  // The worker's own human summary (what the person approves, ADR 0110) wins; "connector action" is only the fallback when it is missing.
  const clean = (s) => String(s).replace(/[\u0000-\u001f]/g, ' ').slice(0, 200);
  const own = typeof p.summary === 'string' ? clean(p.summary).trim() : '';
  const what = [p.connector, p.action].filter((x) => typeof x === 'string' && x).join(' ');
  return { id: p.id, summary: own || clean(what || 'an action'), args: cardArgs(p.args) };
}
