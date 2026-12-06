// AI logins: models a person uses with an AI account they already have. All of it is defined in inference (docs/adr/0003): chat asks
// which rows this person has and adds them to the model list. The page opens a row's `runner` in an iframe (web/src/ai-login.js).
const text = (v, n) => String(v ?? '').slice(0, n);

// Only rows that run on inference's own origin: that is the one other origin the page may frame.
export const cleanLogins = (list, origin) =>
  (Array.isArray(list) ? list : [])
    .filter((m) => m && /^login:[a-z0-9:._-]{1,60}$/.test(m.id) && typeof m.name === 'string' && URL.canParse(m.runner) && new URL(m.runner).origin === origin)
    .slice(0, 30)
    .map((m) => ({ id: m.id, name: text(m.name, 60), provider: text(m.provider, 30), providerName: text(m.providerName, 30), description: text(m.description, 140), price: '', free: false, login: text(m.login, 30), model: text(m.model, 80), runner: m.runner, setup: text(m.setup, 300) }));

export async function loadLogins(env, login, origin) {
  if (!env.INFERENCE || !login) return [];
  try {
    const res = await env.INFERENCE.fetch(`${origin}/v1/ai-logins`, { headers: { 'x-flisk-login': login }, signal: AbortSignal.timeout(1500) });
    return res.ok ? cleanLogins((await res.json())?.data, origin) : [];
  } catch {
    return []; // inference is down: the model list just has no logins
  }
}
