// Grants a visitor gives chat for an outside service (a "connector"), one row per login and connector. The grant is OPAQUE
// here: login.flisk.si seals the outside service's tokens under its own key, and chat stores that sealed text again under
// KEY_SECRET. Chat never holds the raw token. Adding a connector means adding its name to CONNECTORS, nothing else.
import { open, seal } from './keys.js';

export const CONNECTORS = new Set(['thor']);
const MAX_GRANT = 4096;

export async function saveConnectorGrant(env, login, connector, grant, now = Date.now()) {
  if (!env.KEY_SECRET || !env.DB || !CONNECTORS.has(connector) || typeof grant !== 'string' || !grant || grant.length > MAX_GRANT) return false;
  await env.DB.prepare('INSERT INTO connector_grants (login, connector, grant_enc, updated) VALUES (?, ?, ?, ?) ON CONFLICT(login, connector) DO UPDATE SET grant_enc = excluded.grant_enc, updated = excluded.updated')
    .bind(login, connector, await seal(env.KEY_SECRET, grant), new Date(now).toISOString()).run();
  return true;
}

// The opaque grant text, or null when this login never connected it (or it cannot be opened).
export async function loadConnectorGrant(env, login, connector) {
  if (!env.KEY_SECRET || !env.DB || !CONNECTORS.has(connector)) return null;
  const row = await env.DB.prepare('SELECT grant_enc FROM connector_grants WHERE login = ? AND connector = ?').bind(login, connector).first().catch(() => null);
  return row ? open(env.KEY_SECRET, row.grant_enc) : null;
}

export const forgetConnectorGrant = (env, login, connector) => env.DB?.prepare('DELETE FROM connector_grants WHERE login = ? AND connector = ?').bind(login, connector).run();
// Sign-out: every connector this login saved goes, so a signed-out browser leaves no outside access behind.
export const forgetAllConnectorGrants = (env, login) => Promise.all([...CONNECTORS].map((c) => forgetConnectorGrant(env, login, c))).catch(() => {});
