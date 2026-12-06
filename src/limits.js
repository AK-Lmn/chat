import { sendTrace } from './trace.js';
// Daily allowances. One place decides how much each kind of request may use per day, for a signed-in login or an
// anonymous visitor (counted by network address, not by cookie: a cookie can be thrown away, so their share is smaller).
// Counters live in Cloudflare's Cache API: no storage writes, and not exact across data centres.
import { WORKERS_AI_PER_DAY } from './model.js';

export const TASKS_PER_DAY = 20;
export const ANON_TASKS_PER_DAY = 10;
// Tasks that ran on a computer (the one in the visitor's tab, or a cloud one). Shown in Usage today; it counts, it never refuses.
export const COMPUTER_PER_DAY = 20;
export const ANON_COMPUTER_PER_DAY = 10;
export const VOICE_PER_DAY = 60;
export const ANON_VOICE_PER_DAY = 20;
// The mic sends one request per spoken phrase (it writes while you talk), so phrases have their own, larger allowance.
export const VOICE_PARTS_PER_DAY = 400;
export const ANON_VOICE_PARTS_PER_DAY = 120;
export const TALK_PER_DAY = 100;
export const ANON_TALK_PER_DAY = 30;
export const TALK_BURST_LIMIT = 8;
export const TALK_BURST_WINDOW_MS = 10_000;
export const MEMO_PER_DAY = 120;
export const ANON_MEMO_PER_DAY = 40;
// Connector requests (GitHub, Linear, web search, maps): each one calls an outside service, so they are counted too.
export const CONNECTOR_PER_DAY = 300;
export const ANON_CONNECTOR_PER_DAY = 100;
// Shops (src/shop.js). Proposals, not agreed numbers. SHOPS_PER_LOGIN: the newest shops a login keeps (older ones are dropped, as with sites).
// SHOP_QUOTA: store calls (cart actions, and page loads that read Thor) per visitor network address per day.
export const SHOPS_PER_LOGIN = 2;
export const SHOP_QUOTA = 600;
export const SHOP_STORE_PER_DAY = 20; // attaching a public store, per owner per day
export const SPEAK_PER_DAY = 2000;
export const ANON_SPEAK_PER_DAY = 600; // one ask per sentence: 150 ran out after a few talks and the page fell back to the robotic browser voice
export const ANON_PER_PERSON_BACKUP = 10;
// The free model's last fallback (Workers AI on our account) has one daily cap for everyone, so chat keeps to its share.
// Each person may use only a share of it, so one busy visitor cannot use up the day for everybody.
export const WORKERS_AI_PER_PERSON = 40;

// kind -> [signed-in limit, anonymous limit, counter name for signed-in, counter name for anonymous]
const KINDS = {
  chat: [TASKS_PER_DAY, ANON_TASKS_PER_DAY, 'chat-limit', 'chat-anon'],
  computer: [COMPUTER_PER_DAY, ANON_COMPUTER_PER_DAY, 'computer-limit', 'computer-anon'],
  voice: [VOICE_PER_DAY, ANON_VOICE_PER_DAY, 'voice-limit', 'voice-anon'],
  'voice-part': [VOICE_PARTS_PER_DAY, ANON_VOICE_PARTS_PER_DAY, 'voice-part-limit', 'voice-part-anon'],
  talk: [TALK_PER_DAY, ANON_TALK_PER_DAY, 'talk-limit', 'talk-anon'],
  memo: [MEMO_PER_DAY, ANON_MEMO_PER_DAY, 'memo-limit', 'memo-anon'],
  speak: [SPEAK_PER_DAY, ANON_SPEAK_PER_DAY, 'speak-limit', 'speak-anon'],
  connector: [CONNECTOR_PER_DAY, ANON_CONNECTOR_PER_DAY, 'connector-limit', 'connector-anon'],
  'shop-store': [SHOP_STORE_PER_DAY, SHOP_STORE_PER_DAY, 'shop-store-limit', 'shop-store-anon'],
  shop: [SHOP_QUOTA, SHOP_QUOTA, 'shop-limit', 'shop-anon'],
};

export const limitOf = (kind, anon) => KINDS[kind][anon ? 1 : 0];
const scopeOf = (kind, anon) => KINDS[kind][anon ? 3 : 2];

// A failing D1 (an unapplied schema, an outage) must not be silent: every counter falls back, and says why here.
const d1Failed = (e) => console.error('limits: D1 failed, using the fallback counter:', e?.message || e);

export async function overDailyLimit(login, { cache = globalThis.caches?.default, db, counter, now = Date.now(), limit = TASKS_PER_DAY, scope = 'chat-limit' } = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (db) {
    try {
      const row = await db.prepare(
        'INSERT INTO limits (day, scope, id, n) VALUES (?, ?, ?, 1) ON CONFLICT(day, scope, id) DO UPDATE SET n = n + 1 RETURNING n'
      ).bind(day, scope, String(login)).first();
      return (Number(row?.n) || 0) > limit;
    } catch (e) { d1Failed(e); }
  }
  if (counter) {
    const n = await counter.increment(`${scope}:${login}:${day}`);
    return n > limit;
  }
  // Fallback to Cache API when no D1 binding is present (e.g. local bun test without env.DB).
  if (!cache) return false;
  const url = `https://${scope}.invalid/${encodeURIComponent(login)}/${day}`;
  try {
    const hit = await cache.match(url);
    const count = hit ? Number(await hit.text()) || 0 : 0;
    if (count >= limit) return true;
    await cache.put(url, new Response(String(count + 1), { headers: { 'cache-control': 'max-age=90000' } }));
  } catch {}
  return false;
}

// A free task the free AI never answered (every free model busy) gives its count back, so "busy" does not use up the day.
export async function refundDailyLimit(login, { cache = globalThis.caches?.default, db, counter, now = Date.now(), scope = 'chat-limit' } = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (db) {
    try {
      await db.prepare('UPDATE limits SET n = MAX(0, n - 1) WHERE day = ? AND scope = ? AND id = ?').bind(day, scope, String(login)).run();
      return;
    } catch (e) { d1Failed(e); }
  }
  if (counter?.decrement) {
    await counter.decrement(`${scope}:${login}:${day}`);
    return;
  }
  if (!cache) return;
  const url = `https://${scope}.invalid/${encodeURIComponent(login)}/${day}`;
  try {
    const hit = await cache.match(url);
    const count = hit ? Number(await hit.text()) || 0 : 0;
    if (count > 0) await cache.put(url, new Response(String(count - 1), { headers: { 'cache-control': 'max-age=90000' } }));
  } catch {}
}

// Spend one unit of a kind's daily allowance. `id` is the counted identity (a login, or a hash of the network address).
// Resolves true when the day's allowance is already used up.
export const overQuota = (env, kind, { anon, id, counter }) => overDailyLimit(id, { cache: env.LIMIT_CACHE, db: env.DB, counter, limit: limitOf(kind, anon), scope: scopeOf(kind, anon) });
export const refundQuota = (env, kind, { anon, id, counter }) => refundDailyLimit(id, { cache: env.LIMIT_CACHE, db: env.DB, counter, scope: scopeOf(kind, anon) });

// Short per-visitor burst limit to stop rapid/parallel floods on /api/talk.
export async function overBurstLimit(id, { cache = globalThis.caches?.default, db, counter, now = Date.now(), limit = TALK_BURST_LIMIT, windowMs = TALK_BURST_WINDOW_MS, scope = 'talk-burst' } = {}) {
  const bucket = String(Math.floor(now / windowMs));
  if (db) {
    try {
      const row = await db.prepare(
        'INSERT INTO limits (day, scope, id, n) VALUES (?, ?, ?, 1) ON CONFLICT(day, scope, id) DO UPDATE SET n = n + 1 RETURNING n'
      ).bind(bucket, scope, String(id)).first();
      return (Number(row?.n) || 0) > limit;
    } catch (e) { d1Failed(e); }
  }
  if (counter) {
    const n = await counter.increment(`${scope}:${id}:${bucket}`);
    return n > limit;
  }
  if (!cache) return false;
  const url = `https://${scope}.invalid/${encodeURIComponent(id)}/${bucket}`;
  try {
    const hit = await cache.match(url);
    const count = hit ? Number(await hit.text()) || 0 : 0;
    if (count >= limit) return true;
    await cache.put(url, new Response(String(count + 1), { headers: { 'cache-control': `max-age=${Math.ceil(windowMs / 1000) * 2}` } }));
  } catch {}
  return false;
}

// What a person has used today, read only (nothing is counted). Same keys as overDailyLimit, so the numbers match what the gate enforces.
// `strict` lets a store error through instead of reading as 0, so a caller that shows the number can tell "unused" from "could not read".
export async function usedToday(id, { cache = globalThis.caches?.default, db, counter, scope, now = Date.now(), strict = false }) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (db) {
    try {
      const row = await db.prepare('SELECT n FROM limits WHERE day = ? AND scope = ? AND id = ?').bind(day, scope, String(id)).first();
      return Math.max(0, Number(row?.n) || 0);
    } catch (e) { d1Failed(e); } // read the store the writers fell back to
  }
  if (counter?.get) {
    return Math.max(0, Number(await counter.get(`${scope}:${id}:${day}`)) || 0);
  }
  if (!cache) return 0;
  try {
    const hit = await cache.match(`https://${scope}.invalid/${encodeURIComponent(id)}/${day}`);
    return hit ? Math.max(0, Number(await hit.text()) || 0) : 0;
  } catch (e) { if (strict) throw e; return 0; }
}
export const usageOf = async (env, kind, { anon, id, counter }) => ({ used: await usedToday(id, { cache: env.LIMIT_CACHE, db: env.DB, counter, scope: scopeOf(kind, anon), strict: true }), limit: limitOf(kind, anon) });

// The 429 body of a used-up free-task day, with the time until the counters reset (midnight UTC).
export function taskLimitBody(anon, now = new Date()) {
  const limit = limitOf('chat', anon);
  const resetsIn = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime();
  return { error: `That's your ${limit} free tasks for today`, limit, resetsIn, anon };
}

// Wraps a model so the task can tell, at its end, whether the model answered even once.
// A task (a website, code, a video) thinks harder than a chat reply: the free AI is asked at medium reasoning effort, chat at low.
export function answeredModel(model, defaults = { effort: 'medium' }) {
  let answered = false;
  const ask = async (messages, o = {}) => {
    const r = await model(messages, { ...defaults, ...o });
    if (!r?.error) answered = true;
    return r;
  };
  return { ask, answered: () => answered };
}

export const freeModelOpts = (env, login = '', anon = false) => ({
  overLimit: async () => (login && (await overDailyLimit(login, { cache: env.LIMIT_CACHE, limit: anon ? ANON_PER_PERSON_BACKUP : WORKERS_AI_PER_PERSON, scope: anon ? 'workers-ai-anon' : 'workers-ai-person' }))) || overDailyLimit('everyone', { cache: env.LIMIT_CACHE, limit: WORKERS_AI_PER_DAY, scope: 'workers-ai-fallback' }),
  overVercel: (cap) => overDailyLimit('everyone', { cache: env.LIMIT_CACHE, limit: cap, scope: 'vercel-backup' }),
  log: (tried) => console.log('free model fallbacks all failed', JSON.stringify(tried).slice(0, 600)),
  trace: (event) => sendTrace(env, { route: '/api/run', ...event }),
});
