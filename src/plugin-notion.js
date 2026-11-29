// Notion integration plugin (part of #499): parses "save to notion", "save X to notion", "search notion for ..." and
// "create a notion page titled ..." requests.
// Matched word by word (case-insensitive); titles and queries are built from the original words, so casing and
// punctuation stay. No regex to backtrack, and every command starts with a fixed verb, so questions and code requests never match.
const POLITE = [['please'], ['can', 'you'], ['could', 'you']];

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

export function parseNotionCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return null;
  const w = words(raw);
  const l = w.map((x) => x.toLowerCase());
  const verb = l[0];

  if (verb === 'save') {
    const end = l.length - 2;
    if (end < 1 || l[end] !== 'to' || l[end + 1].replace(/[.,!?]+$/, '') !== 'notion') return null;
    return { cmd: 'save-to-notion', title: w.slice(1, end).join(' ').trim() };
  }

  if (['search', 'find', 'open'].includes(verb)) {
    if (l[1] !== 'notion') return null;
    const i = l[2] === 'for' ? 3 : 2;
    const query = w.slice(i).join(' ').trim();
    return query ? { cmd: 'search-notion', query } : null;
  }

  if (['create', 'add'].includes(verb)) {
    let i = 1;
    if (l[i] === 'a') i++;
    if (l[i] !== 'notion' || l[i + 1] !== 'page') return null;
    i += 2;
    if (['for', 'titled'].includes(l[i])) i++;
    const title = w.slice(i).join(' ').trim();
    return title ? { cmd: 'create-page', title } : null;
  }

  return null;
}
