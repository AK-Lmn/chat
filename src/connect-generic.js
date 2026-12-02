// Generic connect links (GET /connect/<name>), with CONNECTORS_GATEWAY on. Chat renders a page that POSTs a form to
// connectors.flisk.si/connect/<name>/start with a fresh manage token (field t) and return = chat's home. The connectors service runs the
// provider's connect and stores the grant in its vault. Chat never sees the provider's token or secrets here.
import { connectorsOrigin, connections, mintAppToken } from './connectors-gateway.js';

export const CONNECT_NAME = /^[a-z0-9-]{1,40}$/;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const plain = (status, text) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

// The auto-submitting page for one connector. Null when the name is not a connect name or no token can be minted (the caller sends
// the visitor to sign in). A name the gateway does not list gets a 404 (no form is rendered, so no token is minted for it), and a
// catalog that cannot be read gets a 502. The token is short lived, goes in the body (never in a URL) and is sent to its own origin only.
export async function connectGatewayPage(env, login, origin, name, now = Date.now(), fetchImpl = fetch) {
  if (!CONNECT_NAME.test(name)) return null;
  // The connections list is the whole catalog (every connector, connected or not), read as this login.
  const listed = await connections(env, login, fetchImpl, now);
  if (listed.status !== 200 || !Array.isArray(listed.body?.connections)) return plain(502, 'connectors are unavailable');
  if (!listed.body.connections.some((c) => c && c.name === name)) return plain(404, 'not found');
  const token = await mintAppToken(env, login, ['manage'], now);
  if (!token) return null;
  const origin_ = connectorsOrigin(env);
  const action = `${origin_}/connect/${name}/start`;
  const back = new URL('/', origin).href;
  const page = `<!doctype html><meta charset="utf-8"><title>Connecting ${esc(name)}</title><form id="f" method="post" action="${esc(action)}"><input type="hidden" name="t" value="${esc(token)}"><input type="hidden" name="return" value="${esc(back)}"><noscript><button>Continue</button></noscript></form><script>document.getElementById("f").submit()</script>`;
  return new Response(page, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; form-action ${origin_}; frame-ancestors 'none'` } });
}
