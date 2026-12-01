// Connect a Thor store from chat. The visitor's own sign-in with login.flisk.si does the work (PKCE, Thor's consent page);
// login posts back a login token plus an opaque Thor grant. Chat checks the state it set, stores the grant (connector-grants.js)
// and signs the visitor in, the same way /auth/done does. Nothing in this file reads or prints a Thor token.
import { verifyLoginToken } from './login-token.js';
import { makeSession } from './session.js';
import { loadConnectorGrant, saveConnectorGrant } from './connector-grants.js';

const STATE = '__Host-chat_thor_state';
const PENDING = 600;
// SameSite=None: login's form POST back to chat is cross-site, and a Lax cookie would not be sent with it.
const stateCookie = (value, age) => `${STATE}=${value}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=${age}`;

// GET /connect/thor/start: remember a state in this browser, then send the visitor to login (which asks GitHub for identity only).
export function thorStart(env, origin) {
  const state = crypto.randomUUID();
  const back = new URL('/connect/thor/done', origin);
  back.searchParams.set('s', state);
  const to = new URL('/start', env.LOGIN_ORIGIN || 'https://login.flisk.si');
  to.searchParams.set('connect', 'thor');
  to.searchParams.set('return', back.href);
  return new Response(null, { status: 302, headers: { location: to.href, 'set-cookie': stateCookie(state, PENDING), 'cache-control': 'no-store' } });
}

const fail = (why) => new Response(`Thor did not connect: ${why}. Go back to chat and try again.`, { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

// POST /connect/thor/done: login's form post. Needs this browser's state cookie AND the same state in the URL.
export async function thorDone(request, env, origin, now = Date.now()) {
  const url = new URL(request.url);
  const cookie = /(?:^|;\s*)__Host-chat_thor_state=([^;]+)/.exec(request.headers.get('cookie') || '')?.[1] || '';
  const s = url.searchParams.get('s') || '';
  if (!env.LOGIN_PUBLIC_KEY || !env.SESSION_SECRET || !s || s !== cookie) return fail('the sign-in did not match this browser');
  const form = await request.formData().catch(() => null);
  const token = String(form?.get('flisk_token') || '');
  const grant = String(form?.get('flisk_thor_grant') || '');
  const who = await verifyLoginToken(token, env.LOGIN_PUBLIC_KEY, origin, now);
  if (!who || !/^[A-Za-z0-9-]{1,39}$/.test(who.login) || /^anon-/i.test(who.login)) return fail('the sign-in expired');
  if (!grant.startsWith('t1.') || !(await saveConnectorGrant(env, who.login, 'thor', grant, now))) return fail('the store could not be saved');
  const headers = new Headers({ location: '/?connected=thor', 'cache-control': 'no-store' });
  headers.append('set-cookie', await makeSession(env, who.login, now));
  headers.append('set-cookie', stateCookie('', 0));
  return new Response(null, { status: 303, headers });
}

// GET /connect/thor/stores: what the signed-in person's Thor grant can see, read through login.flisk.si (which alone can open
// the grant). Login refreshes an expired access token and hands back a new grant; chat stores it in place of the old one.
export async function thorStores(env, login, fetchImpl = fetch) {
  const grant = await loadConnectorGrant(env, login, 'thor');
  if (!grant) return { status: 404, body: { error: 'no Thor store connected' } };
  const r = await fetchImpl(new URL('/thor/read', env.LOGIN_ORIGIN || 'https://login.flisk.si'), {
    method: 'POST',
    headers: { authorization: `Bearer ${grant}`, 'content-type': 'application/json' },
    body: JSON.stringify({ calls: [{ name: 'list_projects', arguments: {} }] }),
  }).catch(() => null);
  if (!r) return { status: 502, body: { error: 'login did not answer' } };
  if (r.status === 401) return { status: 401, body: { error: 'Thor asks to connect again' } };
  const out = await r.json().catch(() => null);
  if (!out) return { status: 502, body: { error: `login answered ${r.status}` } };
  if (typeof out.grant === 'string' && out.grant.startsWith('t1.')) await saveConnectorGrant(env, login, 'thor', out.grant);
  return { status: r.status, body: { tools: out.tools || [], results: out.results || [], error: out.error } };
}
