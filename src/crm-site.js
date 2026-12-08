// The "crm" layout: scoreboard, pipeline and contacts per team. The model sends only the records and chat draws them
// inside the same Flisk look and photo hero as the other layouts (sites.js), so a free model gets a finished CRM in one step.

export const STAGES = ['Lead', 'Qualified', 'Proposal', 'Won'];
// [on paper, on the dark page]
const TEAM_COLOURS = [['#C4122F', '#FF6B7D'], ['#121212', '#F5C542'], ['#1D5FBF', '#6FB1FF'], ['#12784A', '#5FD8A0']];

const rows = (v, n, fn) => (Array.isArray(v) ? v.slice(0, n).map((x) => fn(x)).filter(Boolean) : []);

const SCALE = [[/^(?:k|thousand|тис|тыс)$/, 1e3], [/^(?:m|mm|mn|mio|millions?|млн)$/, 1e6], [/^(?:b|bn|billions?|млрд)$/, 1e9]];
// "€5.000", "1'200'000", "12,00,000", "1,5M", "$2 billion": a dot or comma before groups of three is a thousands mark.
const amount = (v) => {
  if (v && typeof v === 'object') v = v.amount ?? v.value;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.min(Math.max(0, Math.round(v)), 1e12) : 0;
  if (typeof v !== 'string') return 0;
  const m = /(\d+(?:[.,]\d+)*(?:e\+?\d+)?)\s*(\p{L}*)/iu.exec(v.replace(/(?<=\d)['’\s](?=\d{3})/g, ''));
  if (!m) return 0;
  const scale = SCALE.find(([re]) => re.test(m[2].toLowerCase()))?.[1];
  let n = m[1];
  const oneMark = n.split(/[.,]/).length === 2;
  if (/^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?$/.test(n)) n = n.replace(/,/g, '');
  else if (/^\d{1,3}([.,])\d{3}(?:\1\d{3})*(?:(?!\1)[.,]\d{1,2})?$/.test(n) && !(scale && oneMark)) {
    const group = n.match(/[.,]/)[0];
    n = n.split(group).join('').replace(',', '.');
  } else n = n.replace(',', '.');
  return Math.min(Math.round((Number(n) || 0) * (scale || 1)), 1e12);
};

// The stage words a model really uses, checked in this order. null: a lost deal, which is no longer in the pipeline.
const STAGE_WORDS = [
  [null, /lost|програн|проигр|perdu|perdid|verloren/],
  ['Won', /won|closed|signed|вигран|выигр|закрит|закрыт|gagn|ganad|gewonnen/],
  ['Proposal', /propos|negotiat|quote|offer|contract|пропозиц|предложен|переговор|propuesta|negoci|négoci|angebot|verhandl/],
  ['Qualified', /qualif|contacted|demo|discovery|meeting|квал|calificad/],
];
const stageOf = (v) => {
  const word = typeof v === 'string' ? v.toLowerCase() : '';
  const hit = STAGE_WORDS.find(([, re]) => re.test(word));
  return hit ? hit[0] : STAGES[0];
};

const person = (c, str) => {
  const o = typeof c === 'string' ? { name: c } : c;
  const name = str(o?.name ?? o?.fullName ?? o?.contact ?? [o?.firstName, o?.lastName].filter((x) => typeof x === 'string').join(' '), 50);
  return name ? { name, role: str(o?.role ?? o?.title, 50), company: str(o?.company, 50) } : null;
};
const deal = (d, str) => {
  const o = typeof d === 'string' ? { name: d } : d;
  const name = str(o?.name ?? o?.title ?? o?.deal ?? o?.company, 60);
  const stage = stageOf(o?.stage ?? o?.status);
  return name && stage ? { name, value: amount(o?.value ?? o?.amount ?? o?.price), stage } : null;
};

// Teams as a list or keyed by name, with contacts and deals inside them or beside them with a "team" on each.
function gather(raw) {
  const given = raw?.teams;
  const list = Array.isArray(given) ? given : given && typeof given === 'object' ? Object.entries(given).map(([name, t]) => ({ ...t, name })) : [];
  const teams = list.map((t) => {
    const name = t?.name ?? t?.team;
    return { name, contacts: [t?.contacts ?? t?.members ?? t?.people ?? []].flat(), deals: [t?.deals ?? t?.pipeline ?? t?.opportunities ?? []].flat() };
  });
  const key = (v) => String(typeof v === 'string' ? v : '').trim().toLowerCase();
  for (const kind of ['contacts', 'deals']) {
    for (const item of Array.isArray(raw?.[kind]) ? raw[kind] : []) {
      let team = teams.find((t) => key(t.name) === key(item?.team));
      if (!key(item?.team)) team = teams.length === 1 ? teams[0] : null;
      else if (!team) teams.push((team = { name: item.team, contacts: [], deals: [] }));
      if (!team) return []; // records nobody owns: ask again, never drop them
      team[kind].push(item);
    }
  }
  return teams;
}

export function cleanTeams(raw, str) {
  let empty = false;
  const teams = rows(gather(raw), 4, (t) => {
    const name = str(t.name, 40);
    const contacts = rows(t.contacts, 8, (c) => person(c, str));
    const deals = rows(t.deals, 12, (d) => deal(d, str));
    if (name && !contacts.length && !deals.length) empty = true; // half a CRM is not published as a whole one
    return name && (contacts.length || deals.length) ? { name, contacts, deals } : null;
  });
  return teams.length && !empty ? teams : null;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const total = (deals) => deals.reduce((sum, d) => sum + d.value, 0);
const won = (t) => total(t.deals.filter((d) => d.stage === 'Won'));
const format = (cur, n) => `${cur}${n.toLocaleString('en-US')}`;
const colour = (s, i) => `--team:${TEAM_COLOURS[i][s.look === 'editorial' ? 0 : 1]}`;

// No totals here: moving a deal changes them, and they live in the scoreboard.
export const crmFacts = (s) => s.teams.map((t) => [t.name, t.deals.length && `${t.deals.length} deals`].filter(Boolean).join(' · '));

// The sections under the hero, in the same [label, heading, inner html] shape as every other layout.
export function crmParts(s, esc) {
  const money = (n) => esc(format(s.currency || '$', n));
  const best = Math.max(1, ...s.teams.map(won));
  const tabs = ['All', ...s.teams.map((t) => t.name)].map((name, i) => `<button type="button" aria-pressed="${i === 0}" data-show="${i ? i - 1 : ''}">${esc(name)}</button>`).join('');
  const scores = s.teams.map((t, i) => `<article class="score" style="${colour(s, i)};--len:${format(s.currency || '$', total(t.deals)).length}" data-team="${i}">
<h3>${esc(t.name)}</h3><p class="big" data-won>${money(won(t))}</p><span class="n">Won</span>
<div class="meter"><i style="width:${Math.round((won(t) / best) * 100)}%"></i></div>
<p class="sum">${money(total(t.deals))} in pipeline · ${[plural(t.deals.length, 'deal'), t.contacts.length && plural(t.contacts.length, 'contact')].filter(Boolean).join(' · ')}</p></article>`).join('');
  const lanes = STAGES.map((stage, at) => `<div class="lane" data-stage="${at}"><span class="n">${stage}</span>${s.teams.flatMap((t, i) => t.deals.filter((d) => d.stage === stage).map((d) => `<div class="deal" style="${colour(s, i)}" data-team="${i}" data-value="${d.value}"><small>${esc(t.name)}</small><b>${esc(d.name)}</b><div><strong>${money(d.value)}</strong><button type="button" aria-label="Move ${esc(d.name)} forward">→</button></div></div>`)).join('')}</div>`).join('');
  const people = s.teams.flatMap((t, i) => t.contacts.map((c) => `<tr style="${colour(s, i)}" data-team="${i}"><td><b>${esc(c.name)}</b></td><td>${esc(c.role)}</td><td>${esc(c.company)}</td><td class="side-team">${esc(t.name)}</td></tr>`)).join('');
  return [
    ['Scoreboard', 'Who is winning', `<div class="tabs" role="group" aria-label="Team">${tabs}</div><div class="scores${s.teams.length === 4 ? ' four' : ''}">${scores}</div>`],
    s.teams.some((t) => t.deals.length) && ['Pipeline', 'Every deal', `<div class="board">${lanes}</div>`],
    people && ['Contacts', 'The people', `<div class="people"><table><thead><tr><th>Name</th><th>Role</th><th>Company</th><th>Team</th></tr></thead><tbody>${people}</tbody></table></div>`],
  ].filter(Boolean).map(([label, heading, html], i, all) => [label, heading, i === all.length - 1 ? `${html}<p class="note">Sample data. Changes are not saved.</p>` : html]);
}

export const CRM_CSS = `
.tabs{display:flex;flex-wrap:wrap;margin:0 0 24px}.tabs button,.deal button{font:inherit;color:var(--ink);background:transparent;border:1px solid var(--line);cursor:pointer;min-height:40px}
.tabs button{padding:8px 18px;margin-right:-1px}.tabs [aria-pressed="true"]{background:var(--ink);color:var(--bg)}
.scores{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));border-top:1px solid var(--line);border-left:1px solid var(--line)}
.scores.four{grid-template-columns:repeat(2,minmax(0,1fr))}
.score{container-type:inline-size;min-width:0;padding:24px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);box-shadow:inset 0 6px 0 var(--team)}
.score h3{margin:6px 0 0;font-size:22px}.big{font:800 40px/1 Fraunces,Inter,serif;font-size:min(64px,calc(150cqi / var(--len,7)));white-space:nowrap;letter-spacing:-.04em;color:var(--team);margin:18px 0 6px}
.meter{height:10px;border:1px solid var(--line);margin:18px 0 10px}.meter i{display:block;height:100%;background:var(--team)}.sum,.note{margin:0;color:var(--dim);font-size:14px}.note{margin-top:14px}
.board{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));border-top:1px solid var(--line);border-left:1px solid var(--line)}
.lane{border-right:1px solid var(--line);border-bottom:1px solid var(--line);padding:14px;display:flex;flex-direction:column;gap:12px}
.deal{border:1px solid var(--line);border-left:6px solid var(--team);padding:12px;display:flex;flex-direction:column;gap:6px;background:var(--sf,transparent)}
.deal small{color:var(--team);text-transform:uppercase;letter-spacing:.1em;font-size:11px}.deal b{line-height:1.25}
.deal div{display:flex;justify-content:space-between;align-items:center;gap:8px}.deal strong{font:800 18px Fraunces,Inter,serif;white-space:nowrap}.deal button{min-width:40px}.lane:last-child .deal button{display:none}
.people{overflow-x:auto}.people table{width:100%;min-width:480px;border-collapse:collapse;border-top:1px solid var(--line)}
.people th,.people td{text-align:start;padding:14px 12px 14px 0;border-bottom:1px solid var(--line)}.people th{color:var(--dim);font-weight:500;font-size:13px}.side-team{color:var(--team);font-weight:600}
.scores [hidden],.board [hidden],.people [hidden]{display:none}
.sec>*{min-width:0}
@media (max-width:760px){.sec{grid-template-columns:minmax(0,1fr)}}
@media (max-width:560px){.scores.four{grid-template-columns:minmax(0,1fr)}
.people table{min-width:0}.people thead{display:none}.people tr{display:block;padding:12px 0;border-bottom:1px solid var(--line)}.people td{display:block;padding:0;border:0;overflow-wrap:break-word}}`;

// Team filter, and moving a deal one stage forward with the won totals kept right.
export const crmScript = (s) => `<script>
const money = ${JSON.stringify(s.currency || '$').replace(/</g, '\\u003c')};
const lanes = [...document.querySelectorAll('.lane')];
document.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  if (button.dataset.show !== undefined) {
    for (const b of document.querySelectorAll('[data-show]')) b.setAttribute('aria-pressed', String(b === button));
    for (const el of document.querySelectorAll('[data-team]')) el.hidden = button.dataset.show !== '' && el.dataset.team !== button.dataset.show;
    return;
  }
  const deal = button.closest('.deal');
  const next = deal && lanes[Number(deal.closest('.lane').dataset.stage) + 1];
  if (!next) return;
  next.append(deal);
  for (const card of document.querySelectorAll('.score')) {
    const done = [...lanes.at(-1).querySelectorAll('.deal[data-team="' + card.dataset.team + '"]')];
    card.dataset.won = done.reduce((sum, d) => sum + Number(d.dataset.value), 0);
    card.querySelector('[data-won]').textContent = money + Number(card.dataset.won).toLocaleString('en-US');
  }
  const cards = [...document.querySelectorAll('.score')];
  const best = Math.max(1, ...cards.map((c) => Number(c.dataset.won || 0)));
  for (const card of cards) if (card.dataset.won !== undefined) card.querySelector('.meter i').style.width = Math.round((Number(card.dataset.won) / best) * 100) + '%';
});
</script>`;
