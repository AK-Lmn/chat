// The stored answer format: Markdown prose plus fenced openui-lang blocks (docs/adr/0004). Pure, no imports:
// the Worker and the page both use it.

export const MAX_PROGRAM = 20000;

const OPENER = /^[ \t]*```[ \t]*(?:openui-lang|openui)[ \t]*\r?$/;
const CLOSER = /^[ \t]*```+[ \t]*\r?$/;
const OTHER = /^[ \t]*(`{3,}|~{3,})([^\n]*?)\r?$/;
const TAG = '```openui-lang';

// The quote still open after a line of code. Only a "..." string runs over lines; comments are skipped.
function openQuote(line, quote) {
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#' || (c === '/' && line[i + 1] === '/')) break;
  }
  return quote === '"' ? '"' : '';
}

// Segments with their place in the text, and the Markdown fence (not ours) still open at the end.
function scan(text) {
  const src = String(text ?? '');
  const lines = src.split('\n');
  const parts = [];
  let md = [], ui = null, quote = '', other = '', at = 0;
  const flush = () => {
    const t = md.join('\n').replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd();
    if (t) parts.push({ type: 'md', text: t });
    md = [];
  };
  for (let n = 0; n < lines.length; at += lines[n].length + 1, n++) {
    const line = lines[n];
    if (ui) {
      if (!quote && CLOSER.test(line)) { parts.push({ type: 'ui', code: ui.code.join('\n'), closed: true, at: ui.at }); ui = null; }
      else { ui.code.push(line); quote = openQuote(line, quote); }
      continue;
    }
    if (other) {
      md.push(line);
      const m = OTHER.exec(line);
      if (m && m[1].startsWith(other) && !m[2].trim()) other = '';
      continue;
    }
    if (OPENER.test(line)) { flush(); ui = { code: [], at }; quote = ''; continue; }
    // The start of an opener at the very end of a stream: hidden, not shown as prose.
    if (n === lines.length - 1 && line.trimStart().startsWith('`') && TAG.startsWith(line.trim())) continue;
    const m = OTHER.exec(line);
    if (m && !(m[1][0] === '`' && m[2].includes('`'))) other = m[1];
    md.push(line);
  }
  if (ui) parts.push({ type: 'ui', code: ui.code.join('\n'), closed: false, at: ui.at });
  else flush();
  return { parts, other };
}

export function splitUi(text) {
  const src = String(text ?? '');
  const { parts } = scan(src);
  return parts.map(({ at, ...p }) => p);
}

export const hasUi = (text) => splitUi(text).some((p) => p.type === 'ui');

export function stripUi(text, note = '') {
  const src = String(text ?? '');
  const parts = splitUi(src);
  if (!parts.some((p) => p.type === 'ui')) return parts.length && parts[0].text === src.trimEnd() ? src : parts.map((p) => p.text).join('\n\n');
  return parts.map((p) => (p.type === 'ui' ? note : p.text)).filter(Boolean).join('\n\n');
}

// Positional arguments that are names, ids, addresses or enum words, per component. '*' skips the whole call.
const SKIP_ARGS = {
  Action: '*', Query: '*', Mutation: '*', Icon: '*',
  AreaChart: [2], BarChart: [2], LineChart: [2], HorizontalBarChart: [2], PieChart: [1],
  BoldText: [0, 3, 4], Text: [0, 3, 4], Button: [2, 3, 4], Buttons: [1], Callout: [0], Carousel: [1], CheckBoxGroup: [0],
  CheckBoxItem: [2], ChipItem: [0], Chips: [0, 1, 4], CodeBlock: [0], Col: [2], DatePicker: [0, 1], EditableTable: [0],
  Form: [0], IconButton: [0, 3, 4, 5], IconText: [1, 2, 6], Image: [1], ImageBlock: [0], ImageText: [0, 5], ImageTextLarge: [0],
  Input: [0, 2], ListBlock: [1, 2], MarkDownRenderer: [1], Modal: [3], OptionCard: [0], OptionCards: [0, 1, 4],
  RadioGroup: [0, 2], RadioItem: [2], Select: [0, 4, 5], SelectItem: [0], Separator: [0], Slider: [0, 1, 5],
  Stack: [1, 2, 3, 4], SwitchGroup: [0, 2], SwitchItem: [2], TagBlock: [1], Tag: [2, 3], TextArea: [0], TextCallout: [0],
  TextContent: [1], SectionItem: [0], TabItem: [0], AccordionItem: [0],
  ContextCardItem: [0, 3, 4], VisualCardItem: [1, 2], CompositeCardItem: [0], OverviewCardItem: [0], SnippetCardItem: [0],
  CompositeCardBlock: [1, 4], ContextCardBlock: [1, 4], OverviewCardBlock: [1, 4], SnippetCardBlock: [1, 4], VisualCardBlock: [1, 4],
};
const SKIP_KEYS = new Set(['url', 'src', 'href', 'id', 'key', 'type', 'icon', 'variant', 'rightVariant', 'size', 'direction', 'bgImageSrc']);
const URLISH = /^(?:(?:https?|data|mailto|tel|javascript|file|blob):\S*|\/\S*|\S+\.(?:png|jpe?g|gif|webp|svg))$/i;
const ENUMISH = /^(?:xs|sm|md|lg|xl|2xl|extra-small|large-heavy|small-heavy|sunk|semiCircular)$/;
const TOKEN = /(\/\/[^\n]*|#[^\n]*)|("(?:\\[\s\S]|[^"\\])*(?:"|\\?$))|('(?:\\[\s\S]|[^'\\\n])*'?)|(-?\d+(?:\.\d+)?)|([@$]?[A-Za-z_]\w*)|(==|!=|\n|\S)/g;
const ESC = { n: '\n', t: '\t', r: '', b: '', f: '' };

function unquote(s) {
  const q = s[0];
  const body = s.length > 1 && s.endsWith(q) ? s.slice(1, -1) : s.slice(1);
  return body.replace(/\\(u[0-9a-fA-F]{4}|[\s\S])/g, (_, e) => (e.length > 1 ? String.fromCharCode(parseInt(e.slice(1), 16)) : ESC[e] ?? e));
}

const words = (s) => s
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/<?\b(?:https?|data|javascript):[^\s)>\]]+>?/gi, '')
  .replace(/^\s{0,3}(?:#{1,6}|>)\s+/gm, '')
  .replace(/[*`]|__|~~/g, '')
  .replace(/[ \t]+/g, ' ')
  .trim();

export function uiToText(code, max = 2000) {
  const tokens = [];
  for (const m of String(code ?? '').slice(0, MAX_PROGRAM * 2).matchAll(TOKEN)) {
    if (m[1]) continue;
    const kind = m[2] || m[3] ? 's' : m[4] ? 'n' : m[5] ? 'w' : 'p';
    tokens.push({ kind, v: m[0] });
  }
  const out = [], stack = [];
  let state = false, length = 0;
  const skipped = () => state || stack.some((f) => {
    if (f.open === '{') return SKIP_KEYS.has(f.key);
    if (f.open !== '(' || !f.callee) return false;
    if (f.callee === '@Each') return f.arg === 1;
    if (f.callee[0] === '@') return true;
    const rule = Object.hasOwn(SKIP_ARGS, f.callee) ? SKIP_ARGS[f.callee] : null;
    return rule === '*' || !!rule?.includes(f.arg);
  });
  for (let i = 0; i < tokens.length && length < max; i++) {
    const { kind, v } = tokens[i];
    const prev = tokens[i - 1], next = tokens[i + 1], top = stack[stack.length - 1];
    if (!stack.length && next?.v === '=' && kind === 'w') { state = v[0] === '$'; continue; }
    if (v === '(' || v === '[' || v === '{') stack.push({ open: v, callee: v === '(' && prev?.kind === 'w' ? prev.v : '', arg: 0, key: '' });
    else if (v === ')' || v === ']' || v === '}') stack.pop();
    else if (v === ',' && top) { top.arg++; top.key = ''; }
    else if (top?.open === '{' && next?.v === ':' && (kind === 's' || kind === 'w')) top.key = kind === 's' ? unquote(v) : v;
    else if (kind === 's' || (kind === 'n' && stack.some((f) => f.open === '['))) {
      if (skipped() || [prev?.v, next?.v].some((x) => x === '==' || x === '!=')) continue;
      const raw = kind === 's' ? unquote(v).trim() : v;
      if (URLISH.test(raw) || ENUMISH.test(raw)) continue;
      const t = words(raw);
      if (t && t !== out[out.length - 1]) { out.push(t); length += t.length + 1; }
    }
  }
  return out.join('\n').slice(0, max);
}

export function plainAnswer(text, max) {
  const out = splitUi(text).map((p) => (p.type === 'ui' ? uiToText(p.code) : p.text)).filter(Boolean).join('\n\n');
  return max === undefined ? out : out.slice(0, max);
}

// A program fenced so that splitUi reads it back as one closed block, even when a reply was cut inside a string.
function fenced(program) {
  const code = String(program).replace(/^(?:\r?\n)+/, '').trimEnd();
  const lines = code.split('\n');
  let quote = '', safe = [];
  for (const line of lines) {
    // A bare fence line outside a string would end the block early: it is not part of the language.
    if (!quote && CLOSER.test(line)) continue;
    safe.push(line);
    quote = openQuote(line, quote);
  }
  return '```openui-lang\n' + safe.join('\n') + (quote ? (/(?:^|[^\\])(?:\\\\)*\\$/.test(code) ? '\\"' : '"') : '') + '\n```';
}

export function joinAnswer(prose, programs) {
  const { parts, other } = scan(prose);
  let head = parts.map((p) => (p.type === 'ui' ? fenced(p.code) : p.text)).join('\n\n').trim();
  const blocks = (programs || []).filter((p) => String(p ?? '').trim()).map(fenced);
  if (other && blocks.length) head += '\n' + other;
  return [head, ...blocks].filter(Boolean).join('\n\n');
}

// What the model said after a block. A second JSON action or the closer of a fence around the whole reply is not words.
function wordsAfter(parts) {
  let text = parts.filter((p) => p.type === 'md').map((p) => p.text).join('\n\n').trim();
  if ((text.match(/^[ \t]*```/gm)?.length || 0) % 2) text = text.replace(/^[ \t]*```[ \t]*(?:\r?\n|$)/m, '').trim();
  return /^(?:```\w*\s*)?\{\s*"/.test(text) ? '' : text;
}

export function takeReplyUi(raw) {
  const src = String(raw ?? '');
  const none = { head: src, programs: [] };
  const { parts } = scan(src);
  const first = parts.find((p) => p.type === 'ui');
  if (!first) return none;
  let head = src.slice(0, first.at).trim();
  if (/\{\s*"[\w-]+"\s*:/.test(head)) {
    const start = head.indexOf('{'), end = head.lastIndexOf('}');
    if (end < start) return none;
    let action = null;
    try { action = JSON.parse(head.slice(start, end + 1)); } catch { /* unescaped quotes or newlines */ }
    if (action) {
      if (typeof action.say !== 'string' || Object.keys(action).some((k) => /^(?:run|write|read|publish|worker|video|system|site|shop)$/.test(k))) return none;
    } else if (!/^\{\s*"say"\s*:/.test(head.slice(start)) || !/"\s*\}(?:\s*```)?$/.test(head)) return none;
    head = head.slice(0, end + 1);
  }
  const tail = wordsAfter(parts.slice(parts.indexOf(first)));
  return { head, programs: parts.filter((p) => p.type === 'ui').map((p) => p.code), ...(tail ? { tail } : {}) };
}

export function lastProgram(msgs) {
  for (let i = (msgs?.length || 0) - 1; i >= 0; i--) {
    if (msgs[i]?.role !== 'assistant') continue;
    const block = splitUi(msgs[i].content).findLast((p) => p.type === 'ui' && p.code.trim());
    if (block) return block.code;
  }
  return '';
}

export function capAnswer(text, proseMax = 4000) {
  const src = String(text ?? '');
  const parts = splitUi(src);
  if (!parts.some((p) => p.type === 'ui')) return src.slice(0, proseMax);
  let left = proseMax;
  const out = [];
  for (const p of parts) {
    if (p.type === 'ui' && p.code.length <= MAX_PROGRAM) { out.push(fenced(p.code)); continue; }
    const t = (p.type === 'ui' ? uiToText(p.code) : p.text).slice(0, Math.max(0, left));
    left -= t.length;
    // A cut can leave a Markdown fence open, which would swallow the block after it.
    const open = scan(t).other;
    if (t) out.push(open ? t + '\n' + open : t);
  }
  return out.join('\n\n');
}
