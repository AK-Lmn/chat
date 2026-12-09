// Baseline security headers for every response of this Worker (HTML, assets, API, errors).
// A header a handler already set is kept (a stricter value stays); only gaps are filled.
// Strict-Transport-Security gets includeSubDomains and the CSP gets frame-ancestors when they lack it.
// Do not set X-Frame-Options on pages that allow analytics.flisk.si; Safari applies it even next to frame-ancestors.
// A page whose own policy denies every ancestor can safely use DENY for legacy browsers.
// frame-ancestors (self + analytics.flisk.si) is the one framing rule.

const DEFAULTS = {
  'x-content-type-options': 'nosniff',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};
const DOCUMENT_CONTENT_TYPE = /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i;
const FRAME_ANCESTORS = /(?:^|;)\s*frame-ancestors\s+([^;]+)/i;

// A /shop/ page is the one place with its own script (the cart), so it keeps its own CSP (src/shop.js) and no microphone. A /shop/
// response that carries no CSP of its own (an error, a redirect) gets the strictest one: nothing loads and nothing may frame it.
export const isShopPath = (path) => /^\/shop\//.test(String(path || ''));

export function withSecurityHeaders(response, { permissionsPolicy, path } = {}) {
  // A WebSocket upgrade carries the socket on the Response itself; leave it untouched.
  if (response.status === 101 || response.webSocket) return response;
  // Copy into a new Response: the headers of a fetched or redirect Response can be immutable.
  const out = new Response(response.body, response);
  const h = out.headers;
  for (const [name, value] of Object.entries(DEFAULTS)) {
    if (h.has(name)) continue;
    h.set(name, name === 'permissions-policy' && permissionsPolicy && !isShopPath(path) ? permissionsPolicy : value);
  }
  if (!/includesubdomains/i.test(h.get('strict-transport-security'))) {
    h.set('strict-transport-security', `${h.get('strict-transport-security')}; includeSubDomains`);
  }
  const csp = h.get('content-security-policy');
  if (!csp && isShopPath(path)) h.set('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
  else if (!csp) h.set('content-security-policy', "frame-ancestors 'self' https://analytics.flisk.si");
  else if (!/(^|;)\s*frame-ancestors\b/i.test(csp)) h.set('content-security-policy', `${csp.replace(/;\s*$/, '')}; frame-ancestors 'self' https://analytics.flisk.si`);
  if (DOCUMENT_CONTENT_TYPE.test(h.get('content-type') || '') && !h.has('cross-origin-opener-policy')) {
    h.set('cross-origin-opener-policy', 'same-origin-allow-popups');
  }
  if ((path === '/apple-touch-icon.png' || String(path || '').startsWith('/_app/')) && !h.has('cross-origin-resource-policy')) {
    h.set('cross-origin-resource-policy', 'same-origin');
  }
  const frameAncestors = FRAME_ANCESTORS.exec(h.get('content-security-policy') || '')?.[1]?.trim();
  if (frameAncestors === "'none'" && !h.has('x-frame-options')) h.set('x-frame-options', 'DENY');
  return out;
}
