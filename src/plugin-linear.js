// Linear integration plugin (part of #495): parses "my issues", "open ENG-12" and "create a linear issue ..." requests.
// The text is split into words and matched word by word (case-insensitive), so there is no regex to backtrack, and the
// title is built from the original words: casing and punctuation stay. Every command starts with a fixed verb, so
// questions ("how do I create a linear issue") and code requests never match.
const POLITE = [['please'], ['can', 'you'], ['could', 'you']];
const KEY = /^([a-z][a-z0-9]*-\d{1,7})[.,!?]*$/i;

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

export function parseLinearCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return null;
  const w = words(raw);
  const l = w.map((x) => x.toLowerCase());
  const verb = l[0];

  if (l.length === 2 && l[0] === 'my' && l[1].replace(/[.,!?]+$/, '') === 'issues') return { cmd: 'my-issues' };

  if (['open', 'show', 'check', 'get', 'find'].includes(verb)) {
    let i = 1;
    if (l[i] === 'linear') i++;
    if (l[i] === 'issue') i++;
    const key = w.length === i + 1 ? w[i].match(KEY) : null;
    return key ? { cmd: 'get-issue', key: key[1].toUpperCase() } : null;
  }

  if (['create', 'file', 'add'].includes(verb)) {
    let i = 1;
    if (l[i] === 'a') i++;
    if (l[i] !== 'linear' || l[i + 1] !== 'issue') return null;
    i += 2;
    // "in ENG": the team key, written in capitals, so "in the car" stays part of the title.
    let team = '';
    if (l[i] === 'in' && /^[A-Z][A-Z0-9]{1,9}$/.test(w[i + 1] || '')) { team = w[i + 1]; i += 2; }
    if (['for', 'about', 'titled'].includes(l[i])) i++;
    const title = w.slice(i).join(' ').trim();
    return title ? { cmd: 'create-issue', title, ...(team ? { team } : {}) } : null;
  }

  return null;
}
