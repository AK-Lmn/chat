// Google Drive integration plugin (part of #496): parses "open my drive", "search drive for ..." and "open drive file ..." requests.
// Matched word by word (case-insensitive); the query and the file name are built from the original words, so casing and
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

export function parseGdriveCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return null;
  const w = words(raw);
  const l = w.map((x) => x.toLowerCase());

  if (l.length === 3 && l[0] === 'open' && l[1] === 'my' && l[2].replace(/[.,!?]+$/, '') === 'drive') return { cmd: 'open-drive' };

  let i = 1;
  let search = false;
  if (['search', 'find'].includes(l[0])) search = true;
  else if (l[0] === 'look' && l[1] === 'up') { search = true; i = 2; } else if (!['open', 'read', 'show'].includes(l[0])) return null;

  if (l[i] === 'google') i++;
  if (l[i] !== 'drive') return null;
  i++;

  if (search) {
    if (l[i] === 'for') i++;
    const query = w.slice(i).join(' ').trim();
    return query ? { cmd: 'search-drive', query } : null;
  }
  if (l[i] !== 'file') return null;
  const target = w.slice(i + 1).join(' ').trim();
  return target ? { cmd: 'open-file', target } : null;
}
