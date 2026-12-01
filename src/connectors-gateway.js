// Chat's client for connectors.flisk.si, the one service that owns every connector. Chat is a server-to-server caller:
// it mints a short-lived "fa1" app token for the signed-in login (never sent to a browser) and calls the connectors API.
// Off unless CONNECTORS_GATEWAY=1 and CONNECTORS_APP_SECRET are both set.
const enc = new TextEncoder();
const APP = 'chat';
const TOKEN_TTL_S = 120;
const SCOPE_NAMES = ['read', 'write', 'spend', 'approve', 'manage'];
const LOGIN = /^[A-Za-z0-9-]{1,39}$/;

export const gatewayOn = (env) => env.CONNECTORS_GATEWAY === '1' && !!env.CONNECTORS_APP_SECRET;
const baseOf = (env) => String(env.CONNECTORS_ORIGIN || 'https://connectors.flisk.si').replace(/\/+$/, '');

// base64url without padding, of UTF-8 bytes (or of raw bytes when given a Uint8Array).
function b64url(input) {
  const bytes = typeof input === 'string' ? enc.encode(input) : input;
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// "fa1." + b64url(JSON payload) + "." + b64url(HMAC-SHA256(secret, "fa1." + b64url(JSON payload))). Null when it cannot be minted.
export async function mintAppToken(env, login, scopes, now = Date.now()) {
  const secret = env.CONNECTORS_APP_SECRET;
  if (!secret || typeof login !== 'string' || !LOGIN.test(login) || /^anon-/i.test(login)) return null;
  const granted = (Array.isArray(scopes) ? scopes : []).filter((s) => SCOPE_NAMES.includes(s));
  if (!granted.length) return null;
  const payload = b64url(JSON.stringify({ app: APP, login, exp: Math.floor(now / 1000) + TOKEN_TTL_S, scopes: granted }));
  const signed = `fa1.${payload}`;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(signed));
  return `${signed}.${b64url(new Uint8Array(sig))}`;
}

// Calls the connectors API and returns { status, body }. A network or parse failure is a 502 for the caller to show.
async function request(env, login, scopes, method, path, payload, fetchImpl, now) {
  const token = await mintAppToken(env, login, scopes, now);
  if (!token) return { status: 401, body: { error: 'sign in first' } };
  const headers = { authorization: `App ${token}`, accept: 'application/json' };
  if (payload !== undefined) headers['content-type'] = 'application/json';
  try {
    const res = await fetchImpl(`${baseOf(env)}${path}`, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload), redirect: 'manual' });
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
