// Pure helpers for answers that carry an interface: buttons, saved state, merging and correction (docs/adr/0004).
import {MAX_PROGRAM, splitUi, hasUi, joinAnswer, plainAnswer, lastProgram} from '../../src/openui-text.js';
import {cleanState} from './chat-store.js';

const CTX = 'context and form values = ';

export const buttonSend = (task, ctx) => (ctx ? task + '\n' + ctx : task).slice(0, 6000);

// What a pressed button becomes. The words are model text: they go through run(), never submit(). `ctx` is always set, which is
// also how a reopened chat knows the turn came from a button.
export function buttonTurn({text, context} = {}) {
  const task = String(text || '').trim().slice(0, 4000);
  if (!task) return null;
  let value = context;
  if (typeof value === 'string') {
    value = value.startsWith(CTX) ? value.slice(CTX.length) : value;
    try { value = JSON.parse(value); } catch { /* plain words stay words */ }
  }
  const ctx = (CTX + JSON.stringify(cleanState(value ?? {}))).slice(0, 6000);
  return {task, opts: {send: buttonSend(task, ctx), ctx, fromUi: true}};
}

// The program a new patch builds on: the newest one the model was shown.
export const previousProgram = (msgs) => lastProgram(msgs);

const joinParts = (parts) => parts.map((p) => (p.type === 'ui' ? joinAnswer('', [p.code]) : p.text)).filter(Boolean).join('\n\n');

// Merges each block onto the program before it. A block that cannot be merged stays as it came.
export function mergeAnswer(text, previous, merge) {
  let before = previous || '', changed = false;
  const parts = splitUi(text).map((p) => {
    if (p.type !== 'ui') return p;
    let code = p.code;
    try { code = (before && merge(before, p.code)) || p.code; } catch { /* keep the block */ }
    if (code !== p.code) changed = true;
    before = code;
    return {...p, code};
  });
  return changed ? joinParts(parts) : text;
}

// Block `i` counts interface blocks only, as UiAnswer does.
export const programAt = (text, i) => splitUi(text).filter((p) => p.type === 'ui')[i]?.code || '';
export function replaceBlock(text, i, code) {
  let n = 0;
  return joinParts(splitUi(text).map((p) => (p.type === 'ui' && n++ === i ? {...p, code} : p)));
}

// Errors a model can correct. A query that failed to run is left to the library's retry.
export const fixable = (errors) => (errors || [])
  .filter((e) => e && !/^(?:tool-error|mcp-error)$/.test(e.code))
  .slice(0, 10)
  .map(({code, message, statementId, component, hint}) => ({code, message, ...(statementId ? {statementId} : {}), ...(component ? {component} : {}), ...(hint ? {hint} : {})}));

export const fixRequest = (errors) => 'The interface program below has errors. Reply with one openui-lang block that holds only the corrected statements.\n' + JSON.stringify(errors);

export function programFromReply(reply) {
  const block = splitUi(reply).find((p) => p.type === 'ui' && p.code.trim());
  const code = block ? block.code : /^\s*[$\w]+\s*=/.test(reply) ? String(reply).trim() : '';
  return code.length <= MAX_PROGRAM ? code : '';
}

// A saved chat as the person reads it, for search: words instead of programs.
export const plainChat = (c) => (c?.msgs?.some((m) => m.role === 'assistant' && hasUi(m.content))
  ? {...c, msgs: c.msgs.map((m) => (m.role === 'assistant' && hasUi(m.content) ? {...m, content: plainAnswer(m.content)} : m))}
  : c);

// The words a person typed for this turn. A button's words are model text and are not handed back as theirs.
export const typedTask = (turn) => (turn && !turn.fromUi ? turn.task : '');

// The messages that came before turn `idx`, found by its answer's id, else by its words.
export function historyBefore(msgs, turns, idx) {
  const x = turns[idx];
  if (!x) return msgs;
  let at = x.uid ? msgs.findIndex((m) => m.uid === x.uid) : -1;
  while (at > 0 && msgs[at].role !== 'user') at--;
  if (at < 0) {
    let skip = turns.slice(0, idx).filter((y) => y.task === x.task).length;
    at = msgs.findIndex((m) => m.role === 'user' && m.content === x.task && skip-- === 0);
  }
  return at < 0 ? msgs : msgs.slice(0, at);
}

// The turns of a reopened chat, and its messages with every interface answer linked to its turn.
export function restoreTurns(msgs, newTurn, newId) {
  const linked = msgs.slice(), turns = [];
  for (let i = 0; i < linked.length; i++) {
    const m = linked[i];
    if (m.role !== 'user') continue;
    let a = linked[i + 1]?.role === 'assistant' ? linked[i + 1] : null;
    if (a && !a.uid && hasUi(a.content)) a = linked[i + 1] = {...a, uid: newId()};
    turns.push({old: true, ...(m.own || a?.own ? {own: true} : {}), ...(m.ctx ? {ctx: m.ctx, fromUi: true} : {}), ...(a?.uid ? {uid: a.uid, ...(a.ui ? {ui: a.ui} : {})} : {}),
      task: m.content, files: [], t: {...newTurn(m.content), answer: a ? a.content : '', ...(m.interrupted && !a ? {interrupted: true} : {}), status: 'Done'}});
  }
  return {msgs: linked, turns};
}
