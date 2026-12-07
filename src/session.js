// Signed session cookie: "<login>.<expiry ms>.<hmac>".
const enc = new TextEncoder();
// __Host-: only this host can set it, so another flisk.si site cannot put its own session in a visitor's browser.
const COOKIE = '__Host-chat_sess';
// The name before that. Read for guests only, so they keep their chats; remove after March 2027 (ANON_DAYS later).
const OLD_COOKIE = 'chat_sess';
const DAYS = 7;

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const secretOf = (env) => env.SESSION_SECRET || '';

// Compares two secrets without stopping at the first different character.
export function safeEqual(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

export async function makeSession(env, login, now = Date.now(), days = DAYS) {
  const body = `${login}.${now + days * 86400_000}`;
  const value = `${body}.${await hmac(secretOf(env), body)}`;
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${days * 86400}`;
}

// A visitor who has not signed in with GitHub still gets a private id, so chat works with no account. The id lives in
// this browser's cookie only ("anon-" plus 16 hex digits, which fleet accepts like a GitHub name); GitHub sign-in refuses
// any name that starts with "anon-", so nobody can take one over.
export const ANON_DAYS = 90;
export const isAnon = (login) => /^anon-[a-f0-9]{16}$/.test(String(login || ''));
export const newAnonLogin = () => `anon-${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;

export const clearSession = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export async function readSession(env, request, now = Date.now()) {
  if (!secretOf(env)) return null;
  const cookies = request.headers.get('cookie') || '';
  const valueOf = (name) => new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(cookies)?.[1];
  const current = valueOf(COOKIE);
  if (current) return verified(env, current, now);
  const old = valueOf(OLD_COOKIE);
  const guest = old ? await verified(env, old, now) : null;
  return guest && isAnon(guest.login) ? guest : null;
}

async function verified(env, raw, now) {
  const at = raw.lastIndexOf('.');
  const body = raw.slice(0, at);
  const sig = raw.slice(at + 1);
  const [login, exp] = [body.slice(0, body.lastIndexOf('.')), Number(body.slice(body.lastIndexOf('.') + 1))];
  if (!login || !(exp > now)) return null;
  if (!safeEqual(await hmac(secretOf(env), body), sig)) return null;
  return { login };
}

// Forms post only from our own pages.
export function sameOrigin(request, origin) {
  const o = request.headers.get('origin');
  if (o) return o === origin;
  const r = request.headers.get('referer');
  return !!r && r.startsWith(`${origin}/`);
}
