// The "app" layout: a working one-page app drawn from a blueprint of the service-definitions registry. Visitors add, change and
// delete records; they stay in the visitor's browser (siteResponse's storage shim keeps them over a reload). No server runs.
import { BLUEPRINTS } from './blueprints.generated.js';
import { FRAUNCES } from './fonts.js';
import { pageLangAttr } from './lang.js';

export const blueprint = (id) => BLUEPRINTS.find((b) => b.id === id) || null;
// A page or a text about the subject is not the app.
const ABOUT = /\b(?:landing|pricing|portfolio|blog|article|quiz|video|picture|image|logo|post|essay|home ?page|website for (?:a|an|my|our) [\w ]*(?:agency|company))\b/i;
export const matchBlueprint = (task) => (ABOUT.test(String(task)) ? null : BLUEPRINTS.find((b) => new RegExp(b.match, 'i').test(String(task))) || null);

const value = (field, v, str) => {
  if (field.type === 'check') return v === true || /^(?:true|yes|done)$/i.test(String(v));
  if (field.type === 'number' || field.type === 'money') {
    const n = Number(String(v ?? '').replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }
  if (field.type === 'select') return field.options.find((o) => o.toLowerCase() === String(v ?? '').trim().toLowerCase()) || field.options[0];
  if (field.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
  if (field.type === 'time') return /^\d{2}:\d{2}$/.test(v) ? v : '';
  return str(v, 80);
};

// The model's rows, held to the blueprint's fields. A part the model left out keeps the blueprint's sample rows.
export function cleanData(bp, raw, str) {
  return Object.fromEntries(bp.parts.map((part) => {
    const rows = (Array.isArray(raw?.[part.id]) ? raw[part.id] : []).slice(0, 12)
      .filter((row) => row && typeof row === 'object' && str(row[part.fields[0].id] ?? '', 80))
      .map((row) => Object.fromEntries(part.fields.map((f) => [f.id, value(f, row[f.id], str)])));
    return [part.id, rows.length ? rows : part.rows];
  }));
}

export const appShape = (bp) => `{"site": {"layout": "app", "blueprint": "${bp.id}", "title": "<name>", "tagline": "<one line>", "data": {${bp.parts.map((p) => `"${p.id}": [{${p.fields.map((f) => `"${f.id}": ${f.type === 'check' ? 'false' : f.type === 'number' || f.type === 'money' ? '0' : f.type === 'select' ? `"${f.options.join('|')}"` : f.type === 'date' ? '"YYYY-MM-DD"' : f.type === 'time' ? '"HH:MM"' : '""'}`).join(', ')}}]`).join(', ')}}}}`;

const FONT = {
  serif: ['Fraunces,Georgia,serif', 800],
  sans: ['ui-sans-serif,system-ui,sans-serif', 700],
  round: ['ui-rounded,"SF Pro Rounded","Trebuchet MS",system-ui,sans-serif', 800],
  mono: ['ui-monospace,SFMono-Regular,Menlo,monospace', 700],
};

const css = (t) => `${t.font === 'serif' ? `@font-face{font-family:Fraunces;src:url(${FRAUNCES}) format("woff2");font-weight:800}` : ''}
:root{--paper:${t.paper};--ink:${t.ink};--accent:${t.accent};--line:color-mix(in srgb,var(--ink) 22%,transparent);--soft:color-mix(in srgb,var(--ink) 6%,var(--paper))}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 ${t.font === 'mono' ? FONT.mono[0] : 'ui-sans-serif,system-ui,sans-serif'};overflow-wrap:break-word}
main{max-width:880px;margin:0 auto;padding:28px 16px}
header{border-bottom:3px solid var(--accent);padding-bottom:14px}h1{font-family:${FONT[t.font][0]};font-weight:${FONT[t.font][1]};font-size:clamp(30px,7vw,52px);line-height:1.05;margin:0}header p{margin:8px 0 0;opacity:.75}
button,input,select{font:inherit;color:inherit;min-height:44px;border:1px solid var(--line);background:var(--paper);border-radius:0;padding:8px 12px;max-width:100%}
button{cursor:pointer}button.main{background:var(--accent);border-color:var(--accent);color:var(--paper);font-weight:700}
nav{display:flex;gap:8px;overflow-x:auto;padding:14px 0}nav button{flex:none}nav [aria-pressed="true"]{background:var(--ink);color:var(--paper)}
.stats{display:flex;flex-wrap:wrap;gap:10px}.stat{flex:1;min-width:130px;background:var(--soft);padding:12px 14px}.stat b{display:block;font:${FONT[t.font][1]} 28px ${FONT[t.font][0]};color:var(--accent)}
form{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:16px 0;align-items:end}label{display:grid;gap:2px;font-size:13px}label input,label select{width:100%;font-size:16px}label input[type=checkbox]{width:24px}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.1em;margin:20px 0 8px}
.row{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;border:1px solid var(--line);border-left:5px solid var(--accent);padding:10px 12px;margin-bottom:8px}.row b{flex:1;min-width:140px}.row.low{background:color-mix(in srgb,var(--accent) 14%,var(--paper))}.row.done b{text-decoration:line-through;opacity:.6}.row input[type=checkbox]{width:28px;height:28px;min-height:28px;accent-color:var(--accent)}
pre{background:var(--soft);padding:12px;overflow:auto;font-size:12px}footer{margin-top:28px;font-size:13px;opacity:.7}
@media print{nav,form,button,footer,#find{display:none!important}body{background:#fff;color:#000}.row{break-inside:avoid}}`;

// Runs in the page. Every record is written with textContent, so nothing a visitor or the model typed is read as HTML.
const client = () => {
  const { bp, data, currency, key } = JSON.parse(document.getElementById('app-data').textContent);
  let state = data;
  try { state = JSON.parse(localStorage.getItem(key)) || data; } catch {}
  let tab = bp.parts[0].id;
  let find = '';
  const el = (tag, props = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids.filter(Boolean));
    return node;
  };
  const money = (n) => currency + Number(n || 0).toLocaleString('en-US');
  const save = () => { try { localStorage.setItem(key, JSON.stringify(state)); } catch {} };
  const control = (f, v) => {
    if (f.type === 'select') return el('select', { name: f.id, value: v ?? f.options[0] }, ...f.options.map((o) => el('option', { value: o, textContent: o, selected: o === v })));
    if (f.type === 'check') return el('input', { type: 'checkbox', name: f.id, checked: !!v });
    const type = f.type === 'money' ? 'number' : f.type;
    return el('input', { type, name: f.id, value: v ?? '', ...(type === 'number' ? { step: 'any' } : {}) });
  };
  const stats = (part, rows) => {
    const has = (id) => part.fields.some((f) => f.id === id);
    const out = [[part.name, rows.length]];
    if (has('qty') && has('price')) out.push(['Total', money(rows.reduce((s, r) => s + r.qty * r.price, 0))]);
    if (has('min')) out.push(['Running low', rows.filter((r) => r.qty <= r.min).length]);
    for (const f of part.fields) {
      if (f.type === 'check') out.push([f.label, rows.filter((r) => r[f.id]).length + ' of ' + rows.length]);
      if (f.id === 'status') out.push([f.options.at(-1), rows.filter((r) => r.status === f.options.at(-1)).length]);
    }
    return el('div', { className: 'stats' }, ...out.map(([label, n]) => el('div', { className: 'stat' }, el('b', { textContent: n }), label)));
  };
  const line = (part, row, i) => {
    const [first, ...rest] = part.fields;
    const check = rest.find((f) => f.type === 'check');
    const node = el('div', { className: 'row' + (row.min !== undefined && row.qty <= row.min ? ' low' : '') + (check && row[check.id] ? ' done' : '') }, el('b', { textContent: row[first.id] }));
    for (const f of rest) {
      if (f.type === 'select' || f.type === 'check' || f.id === 'qty') {
        const input = control(f, row[f.id]);
        input.setAttribute('aria-label', f.label);
        if (f.id === 'qty') input.style.width = '90px';
        input.addEventListener('change', () => { row[f.id] = f.type === 'check' ? input.checked : f.type === 'number' ? Number(input.value) : input.value; save(); draw(); });
        node.append(input);
      } else if (row[f.id] !== '' && row[f.id] !== undefined) {
        node.append(el('span', { textContent: f.type === 'money' ? money(row[f.id]) : f.type === 'number' ? f.label + ': ' + row[f.id] : row[f.id] }));
      }
    }
    node.append(el('button', { type: 'button', textContent: 'Delete', onclick: () => { state[part.id].splice(i, 1); save(); draw(); } }));
    return node;
  };
  const list = (part) => {
    const box = el('div');
    const shown = state[part.id].map((row, i) => [row, i]).filter(([row]) => Object.values(row).join(' ').toLowerCase().includes(find));
    const status = part.fields.find((f) => f.id === 'status');
    for (const group of status ? status.options : [null]) {
      const mine = shown.filter(([row]) => !group || row.status === group);
      if (group) box.append(el('h2', { textContent: group + ' · ' + mine.length }));
      box.append(...mine.map(([row, i]) => line(part, row, i)));
    }
    if (!shown.length) box.append(el('p', { textContent: 'Nothing here yet.' }));
    return box;
  };
  const draw = () => {
    for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    const view = document.getElementById('view');
    const part = bp.parts.find((p) => p.id === tab);
    if (!part) {
      view.replaceChildren(el('p', { textContent: 'The service definitions this app would run on, from the Flisk registry. They are not running: this page is a preview in your browser.' }), ...bp.services.map((s) => el('pre', { textContent: JSON.stringify(s, null, 2) })));
      return;
    }
    const form = el('form', {}, ...part.fields.map((f) => el('label', {}, f.label, control(f))), el('button', { className: 'main', textContent: 'Add ' + part.one }));
    form.querySelector('input').required = true;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      state[part.id].push(Object.fromEntries(part.fields.map((f) => {
        const input = form.elements[f.id];
        return [f.id, f.type === 'check' ? input.checked : f.type === 'number' || f.type === 'money' ? Number(input.value) : input.value];
      })));
      save();
      draw();
    });
    const rows = el('div', {}, list(part));
    const search = el('input', { id: 'find', type: 'search', placeholder: 'Search ' + part.name.toLowerCase(), value: find });
    search.addEventListener('input', () => { find = search.value.toLowerCase(); rows.replaceChildren(list(part)); });
    view.replaceChildren(stats(part, state[part.id]), form, search, rows, bp.id === 'invoice' ? el('button', { type: 'button', className: 'main', textContent: 'Print', onclick: () => print() }) : '');
  };
  document.querySelector('nav').addEventListener('click', (e) => {
    if (!e.target.dataset.tab) return;
    tab = e.target.dataset.tab;
    find = '';
    draw();
  });
  draw();
};

export function renderApp(site, lang, esc) {
  const bp = blueprint(site.blueprint);
  const payload = JSON.stringify({ bp: { id: bp.id, parts: bp.parts.map(({ rows, ...p }) => p), services: bp.services }, data: site.data, currency: site.currency || '$', key: `app:${bp.id}` }).replace(/</g, '\\u003c');
  const tabs = [...bp.parts.map((p) => [p.id, p.name]), ['_defs', 'service.json']].map(([id, name]) => `<button type="button" data-tab="${id}">${esc(name)}</button>`).join('');
  return `<!doctype html><html ${pageLangAttr(lang)}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="${bp.theme.paper}"><title>${esc(site.title)}</title><style>${css(bp.theme)}</style></head><body><main>
<header><h1>${esc(site.title)}</h1>${(site.tagline || bp.title) === site.title ? '' : `<p>${esc(site.tagline || bp.title)}</p>`}</header><nav>${tabs}</nav><div id="view"></div>
<footer>Sample data. What you change stays in this browser tab; nothing is sent to a server. Made with <a href="https://chat.flisk.si">Flisk Chat</a></footer></main>
<script type="application/json" id="app-data">${payload}</script>
<script>(${client})();</script></body></html>`;
}
