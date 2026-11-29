// maps.flisk.si connector: "directions from A to B [by bike]", "find place X", "show X on the map". Matched word by word,
// case-insensitive; place names keep their casing. No regex to backtrack, and every command starts with a fixed word,
// so questions ("how do I get to Bled") and code requests never match.
const POLITE = [['please'], ['can', 'you'], ['could', 'you']];
const PROFILES = [[['by', 'car'], 'car'], [['driving'], 'car'], [['by', 'bike'], 'bike'], [['by', 'bicycle'], 'bike'], [['cycling'], 'bike'], [['by', 'foot'], 'foot'], [['on', 'foot'], 'foot'], [['walking'], 'foot']];

// Drops trailing . , ! ? with a loop, not a regex, so a long run of them cannot cost super-linear time.
const trimEnd = (s) => {
  let e = s.length;
  while (e > 0 && '.,!?'.includes(s[e - 1])) e--;
  return s.slice(0, e);
};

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

export function parseMapsCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 200) return null;
  const w = words(raw);
  const l = w.map((x) => trimEnd(x.toLowerCase()));

  if (['directions', 'route', 'navigate'].includes(l[0]) && l[1] === 'from') {
    const j = l.indexOf('to', 2);
    if (j < 3) return null;
    let end = w.length;
    let profile = 'car';
    for (const [tail, p] of PROFILES) {
      if (end - tail.length > j + 1 && tail.every((x, k) => l[end - tail.length + k] === x)) { profile = p; end -= tail.length; break; }
    }
    const from = w.slice(2, j).join(' ').trim();
    const to = trimEnd(w.slice(j + 1, end).join(' ').trim());
    return from && to ? { cmd: 'directions', from, to, profile } : null;
  }

  if (l[0] === 'find' && (l[1] === 'place' || (l[1] === 'a' && l[2] === 'place'))) {
    const query = w.slice(l[1] === 'place' ? 2 : 3).join(' ').trim();
    return query ? { cmd: 'find-place', query } : null;
  }

  // "show X on the map", "find X on the map"
  const n = l.length;
  if (['show', 'find'].includes(l[0]) && n >= 5 && l[n - 3] === 'on' && l[n - 2] === 'the' && l[n - 1] === 'map') {
    const query = w.slice(1, n - 3).join(' ').trim();
    return query ? { cmd: 'find-place', query } : null;
  }

  return null;
}
