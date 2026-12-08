// Sends a problem to traces.flisk.si (flisk-sh/traces): only when something went wrong or took an unexpected path, never a normal request.
// Never throws, never waits more than 2 s, and does nothing until TRACE_KEY is set. No prompt, answer or name is ever sent.
// Needs the TRACES service binding (a Worker cannot call a Worker on the same domain by its public address) or falls back to the public URL.
import { detectLang } from './lang.js';
export const SLOW_ASK_MS = 30_000;
export const SLOW_STEP_MS = 90_000;

// Provider errors can quote a key, even a masked one ("key_gl8C********hRTv"). Cut anything key-shaped before it leaves for traces.
export function redactSecrets(text) {
  return String(text)
    .replace(/[A-Za-z0-9_-]*\*{3,}[A-Za-z0-9_*-]*/g, '[key]')
    .replace(/\b(?:sk|rk|pk|key|gsk|xai|ghp|github_pat)[-_][A-Za-z0-9_-]{6,}/gi, '[key]')
    .replace(/\bAIza[A-Za-z0-9_-]{10,}/g, '[key]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [key]')
    .replace(/(Incorrect API key provided:)[^.]*\./i, '$1 [key].');
}
const clean = (v) => typeof v === 'string' ? redactSecrets(v) : v;

export async function sendTrace(env, event, fetchImpl = fetch) {
  if (!env?.TRACE_KEY) return;
  try {
    event = Object.fromEntries(Object.entries(event || {}).map(([k, v]) => [k, clean(v)]));
    const init = { method: 'POST', headers: { authorization: `Bearer ${env.TRACE_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(event), signal: AbortSignal.timeout(2000) };
    if (env.TRACES) await env.TRACES.fetch('https://traces.flisk.si/v1/trace', init);
    else await fetchImpl('https://traces.flisk.si/v1/trace', init);
  } catch { /* tracing must never break a request */ }
}

// What a finished task says about itself: a failure is an error, a weak result is unexpected, a long one is slow. Nothing otherwise.
export function runEvents(result, problem, route = '/api/run', lang = '') {
  const out = [];
  // The answer came back in another language than the turn asked for (English asked, Ukrainian answered). Only codes are sent, never text.
  const said = detectLang(result.answer || '');
  const asked = String(lang || '').slice(0, 2).toLowerCase();
  if (asked && said && said !== asked) out.push({ route, kind: 'unexpected', why: `asked in ${asked}, answered in ${said}`, detail: `${result.provider || 'no provider'}`, ms: result.ms || 0 });
  // The person picked a build kind, yet the model reached for a picture: the decision worth seeing next to the reroute rows.
  if (result.refusedImage) out.push({ route, kind: 'unexpected', why: `picked ${result.picked}, model tried to draw a picture (refused ${result.refusedImage}x)`, detail: `${result.provider || 'no provider'}`, ms: result.ms || 0 });
  // Jev read the reply and judged it bad: the code of what is wrong (never the text), and whether it was asked again.
  const g = result.stats?.graded;
  if (g) out.push({ route, kind: 'unexpected', why: `Jev graded the reply ${g.verdict}${g.retried ? ', asked again' : ', words already streamed'}`, detail: `${result.provider || 'no provider'} · ${Math.round((g.confidence || 0) * 100)}%`, ms: result.ms || 0 });
  const ms = result.ms || 0;
  const steps = result.steps?.length || 0;
  const detail = `${steps} steps · ${result.stats?.errors || 0} failed · ${result.provider || 'no provider'}`;
  if (problem) out.push({ route, kind: result.error ? 'error' : 'unexpected', why: String(problem).slice(0, 200), detail, ms });
  // A computer that took long to start, a rule that refused the model once, a reply that only describes the model: each is a problem to see.
  const podMs = result.stats?.podMs || 0;
  if (podMs > 30_000) out.push({ route, kind: 'slow', why: `a computer took ${Math.round(podMs / 1000)} s to start`, detail, ms: podMs });
  // The model's reply was not valid JSON and the words were cut out of it (a person saw the answer, not the braces). Seeing how often tells which model breaks.
  if (result.stats?.salvaged) out.push({ route, kind: 'unexpected', why: `reply was not valid JSON, words salvaged (${result.stats.salvaged}x)`, detail, ms });
  // The last guard had to cut plumbing out of the answer a person was about to read: the parser let a shape through.
  if (result.stats?.guarded) out.push({ route, kind: 'unexpected', why: `last guard cut model plumbing from the answer (${result.stats.guarded}x)`, detail, ms });
  if (result.stats?.bad >= 2) out.push({ route, kind: 'unexpected', why: `model sent ${result.stats.bad} unusable replies in one task`, detail, ms });
  if (result.stats?.refused === 1) out.push({ route, kind: 'unexpected', why: `chat refused the model once: ${result.stats.refusedWhy}`.slice(0, 200), detail, ms });
  if (/^\s*(?:Flisk Wolf|the free AI), (?:a free model|hosted by Flisk)[^.]*\.?\s*$/i.test(result.answer || '')) out.push({ route, kind: 'unexpected', why: 'the answer says nothing useful', detail, ms });
  // One step or none is a plain answer: 30 s is already slow. Only longer tasks (a site, a computer) get the per-step allowance.
  const slow = steps > 1 ? ms / steps > SLOW_STEP_MS : ms > SLOW_ASK_MS;
  if (slow) out.push({ route, kind: 'slow', why: steps ? `a step took ${Math.round(ms / steps / 1000)} s on average` : `answered in ${Math.round(ms / 1000)} s`, detail, ms });
  return out;
}

// A run that asked to build something and did not deliver: at most one more row, for the worst thing that happened, named by a
// code traces groups on. Fixed words and counts only. A run that delivered sends nothing (free plan).
// computer: 'browser' (no network), 'fleet' or 'none'. Pure: reads what runTask returned.
const CHAT_NOTE = /^Nothing was published, so there is no link yet\.\s*/;
const MADE = /\b(?:(?:site|website|web ?page|page|app|crm|shop|store|dashboard|system|project) (?:is|are) (?:now )?(?:set ?up|ready|live|online|done|complete|created|built|published|deployed|running)|(?:has|have) been (?:set ?up|created|built|made|published|deployed)|(?:i(?:['’]ve| have)?|we(?:['’]ve| have)?) (?:just |now |successfully )?(?:set up|created|built|made|published|deployed)|successfully (?:set up|created|built|published|deployed)|(?:site|website|web ?page|page|app|crm|shop|store|dashboard|system|project) is (?:now )?up and running|it(?:['’]s| is) (?:now )?(?:live|online|published|deployed|up and running))\b|\bhere(?:['’]s| is) your (?:new )?(?:site|website|web ?page|page|app|crm|shop|store|dashboard)\s*(?:[!.]|$)/i;
// \b knows only Latin letters, so the Ukrainian words are matched on their own.
const MADE_UK = /(?:сайт|сторінка|застосунок|додаток|магазин|дашборд|система|проєкт|crm)\s+(?:вже |тепер )?(?:готов(?:ий|а|о)|створен(?:ий|а|о)|опублікован(?:ий|а|о)|працює|онлайн)|(?<!\p{L})я (?:вже )?(?:створи(?:в|ла)|зроби(?:в|ла)|опублікува(?:в|ла))(?!\p{L})/iu;
const NOT_MADE_UK = /(?<!\p{L})(?:не|ні|якщо|коли|щойно|буде)(?!\p{L})/iu;
// "no sign-in needed" praises what was made; it does not deny it.
const NO_NEED = /\bno [\w-]+(?: [\w-]+)? (?:needed|required|necessary)\b/gi;
const NOT_MADE = /\b(?:not|no|never|cannot|unable|failed|once|if|when|will|would)\b|n['’]t\b/i;
const BUILD_STEPS = ['publish', 'site', 'system'];
export function buildOutcome(result, computer, route = '/api/run') {
  const st = result.stats || {};
  if (!st.build || st.shopAsk) return null; // a question, or a shop that asked the person first
  const steps = result.steps || [];
  const links = result.links?.length || 0;
  // A Worker runs in the visitor's own tab: made, with no link.
  const none = !links && !steps.some((s) => s.action.type === 'worker' && !s.error);
  const repo = steps.some((s) => s.action.type === 'run' && /\b(git|gh)\b/.test(s.action.command));
  const tried = st.offlineSystem || steps.some((s) => [...BUILD_STEPS, 'shop', 'share'].includes(s.action.type) || (!repo && /\.html?$/i.test(s.written || '')));
  const claims = String(result.answer || '').replace(CHAT_NOTE, '').split(/(?<=[.!?])\s+|\n+/).some((x) => (MADE.test(x) && !NOT_MADE.test(x.replace(NO_NEED, ''))) || (MADE_UK.test(x) && !NOT_MADE_UK.test(x)));
  // A link is out, but it is not the thing: files written after the last delivery, or a half-done page published at the end.
  const delivered = steps.findLastIndex((s) => !s.error && [...BUILD_STEPS, 'shop', 'share', 'worker'].includes(s.action.type));
  const unfinished = !!links && !repo && (st.partial || steps.slice(delivered + 1).some((s) => /\.(?:html?|css|m?js)$/i.test(s.written || '')));
  // Worst first: the person was told it worked, then the causes from the most exact to the least.
  const worst = [
    [none && tried && claims, 'claimed_success: the reply reads as made, but no link came out'],
    [computer === 'browser' && (st.offlineSystem || (st.big && none && tried)), 'offline_system: a system of services was asked of a computer with no network'],
    [none && st.missingFile, 'missing_file: publish refused, a linked file was never written'],
    [none && st.outOfSteps && (tried || (st.buildNow !== false && !repo)), 'out_of_steps: the step budget ended with no link'],
    [none && steps.some((s) => s.error && BUILD_STEPS.includes(s.action.type)), 'no_link: a publish, site or system step failed and no link came out'],
    [unfinished, 'unfinished: a link came out, but the build was not finished'],
  ].find(([hit]) => hit);
  return worst ? { route, kind: 'unexpected', why: `build.${worst[1]}`, actual: `computer=${computer} steps=${st.step || 0}/${st.maxSteps || 0} published=${links}`, ms: result.ms || 0 } : null;
}
