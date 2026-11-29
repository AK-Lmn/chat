// search.flisk.si connector: "search the web for ..." (also "web search ..."). Matched word by word, case-insensitive; the
// query keeps the casing and punctuation it was typed with. Every command starts with a fixed phrase, so a question or a
// request to build a search engine never matches, and there is no regex to backtrack.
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

export function parseSearchCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 200) return null;
  const w = words(raw);
  const l = w.map((x) => x.toLowerCase());
  let i = 0;
  if (l[0] === 'search' && l[1] === 'the' && l[2] === 'web') i = 3;
  else if (l[0] === 'search' && l[1] === 'web') i = 2;
  else if (l[0] === 'web' && l[1] === 'search') i = 2;
  else return null;
  if (l[i] === 'for') i++;
  const query = w.slice(i).join(' ').trim();
  return query ? { cmd: 'web-search', query } : null;
}
