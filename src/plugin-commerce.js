// Thor commerce connector plugin: parses "show shop products", "list shop collections" and "open product <handle>".
// Read only, and no model: matched word by word (case-insensitive), every command starts with a fixed verb, so questions ("how do I
// show shop products") and code requests never match. Nothing here can add to a cart or pay: the shop does that, with Thor's checkout.
const POLITE = [['please'], ['can', 'you'], ['could', 'you']];
const HANDLE = /^[A-Za-z0-9_.:~-]{1,200}$/;

function words(raw) {
  let w = raw.split(/\s+/);
  for (let again = true; again; ) {
    again = false;
    for (const p of POLITE) {
      if (p.every((x, i) => (w[i] || '').toLowerCase() === x) && w.length > p.length) { w = w.slice(p.length); again = true; }
    }
  }
  return w;
}

export function parseCommerceCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return null;
  const w = words(raw);
  const l = w.map((x) => x.toLowerCase().replace(/[.,!?]+$/, ''));
  if (['show', 'list'].includes(l[0]) && l[1] === 'shop' && l.length === 3) {
    if (l[2] === 'products') return { cmd: 'products' };
    if (l[2] === 'collections') return { cmd: 'collections' };
  }
  if (l[0] === 'open' && l[1] === 'product' && l.length === 3) {
    const handle = w[2].replace(/[.,!?]+$/, '');
    return HANDLE.test(handle) ? { cmd: 'get-product', handle } : null;
  }
  return null;
}
