// GitHub integration plugin (part of #497): parses "open my pull requests", "open pr 12" and "show issue 7" requests.
// Matched word by word (case-insensitive): no regex backtracking, and every command starts with a fixed verb, so
// questions ("how do I open a pr") and code requests never match.
const POLITE = [['please'], ['can', 'you'], ['could', 'you']];
const NUMBER = /^#?(\d{1,7})[.,!?]*$/;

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

export function parseGithubPluginCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return null;
  const w = words(raw);
  const l = w.map((x) => x.toLowerCase().replace(/[.,!?]+$/, ''));
  const verb = l[0];

  if (['open', 'show'].includes(verb) && l.length === 4 && l[1] === 'my' && l[2] === 'pull' && l[3] === 'requests') return { cmd: 'my-prs' };

  if (!['check', 'open', 'show', 'review'].includes(verb)) return null;
  let i = 1;
  if (l[i] === 'github') i++;
  let kind = '';
  if (l[i] === 'pr') { kind = 'get-pr'; i++; } else if (l[i] === 'pull' && l[i + 1] === 'request') { kind = 'get-pr'; i += 2; } else if (l[i] === 'issue' && verb !== 'review') { kind = 'get-issue'; i++; }
  const num = kind && w.length === i + 1 ? w[i].match(NUMBER) : null;
  return num ? { cmd: kind, number: Number.parseInt(num[1], 10) } : null;
}
