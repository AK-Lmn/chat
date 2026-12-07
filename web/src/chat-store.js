import {hasUi, plainAnswer} from '../../src/openui-text.js';

// Pure helpers for the list of past chats (rename, pin, duplicate, delete with undo). No React and no storage here, so
// they can be tested directly; App.jsx calls loadChats/saveChats around them. A chat is
// {id, at, title, msgs, memo, memoN} plus the optional {name, pinned} the person set.

export const MAX_CHATS = 30;

// What the sidebar shows: the name the person typed, else the title taken from the first message.
export const chatLabel = (c) => String((c && (c.name || c.title)) || '').trim() || 'Untitled';

// Pinned chats first, then the newest. Stable inside each group.
export function sortChats(list) {
  const pinned = list.filter((c) => c.pinned);
  return pinned.concat(list.filter((c) => !c.pinned));
}

// A fresh save of the open chat keeps what the person set on it (name, pin) and only replaces the conversation.
export function withSaved(list, fresh) {
  const old = list.find((c) => c.id === fresh.id);
  const rest = list.filter((c) => c.id !== fresh.id);
  const next = old ? {...fresh, ...(old.name ? {name: old.name} : {}), ...(old.pinned ? {pinned: true} : {})} : fresh;
  return sortChats([next].concat(rest)).slice(0, MAX_CHATS);
}

// An empty or blank name goes back to the automatic title.
export function renameChat(list, id, name) {
  const n = String(name || '').trim().slice(0, 80);
  return list.map((c) => {
    if (c.id !== id) return c;
    const {name: _drop, ...rest} = c;
    return n ? {...rest, name: n} : rest;
  });
}

export function togglePin(list, id) {
  return sortChats(list.map((c) => {
    if (c.id !== id) return c;
    const {pinned, ...rest} = c;
    return pinned ? rest : {...rest, pinned: true};
  }));
}

// A copy right under the original, not pinned, with its own id.
export function duplicateChat(list, id, now = Date.now()) {
  const i = list.findIndex((c) => c.id === id);
  if (i < 0) return list;
  const {pinned: _p, ...src} = list[i];
  const copy = {...src, id: 'c' + now, at: now, name: chatLabel(list[i]) + ' (copy)', msgs: src.msgs.slice()};
  return sortChats(list.slice(0, i + 1).concat(copy, list.slice(i + 1))).slice(0, MAX_CHATS);
}

export function removeChat(list, id) {
  return list.filter((c) => c.id !== id);
}

// Undo of a delete: put the chat back where it was.
export function restoreChat(list, chat, index) {
  if (!chat || list.some((c) => c.id === chat.id)) return list;
  const at = Math.max(0, Math.min(Number.isInteger(index) ? index : 0, list.length));
  return sortChats(list.slice(0, at).concat(chat, list.slice(at))).slice(0, MAX_CHATS);
}

// What "Quote in message" puts in the box: the answer without Markdown marks, cut to one short quoted line.
export function quoteText(text, max = 200) {
  const plain = plainAnswer(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
  if (!plain) return '';
  const cut = plain.length > max ? plain.slice(0, max).replace(/\s+\S*$/, '') + '…' : plain;
  return '> ' + cut + '\n\n';
}

// The sidebar groups: Pinned, then Today, Yesterday, Earlier (by the day the chat was last used). Empty groups are left out.
export function groupChats(list, now = Date.now()) {
  const day = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const today = day(now), yesterday = today - 86400000;
  const out = [{id: 'pinned', title: 'Pinned', chats: []}, {id: 'today', title: 'Today', chats: []}, {id: 'yesterday', title: 'Yesterday', chats: []}, {id: 'earlier', title: 'Earlier', chats: []}];
  for (const c of list) {
    const g = c.pinned ? 0 : !c.at ? 3 : day(c.at) >= today ? 1 : day(c.at) >= yesterday ? 2 : 3;
    out[g].chats.push(c);
  }
  return out.filter((g) => g.chats.length);
}

// A saved interface keeps what the person filled in, except fields whose names look secret (docs/adr/0004).
// Names are read word by word, so `passengers`, `businessName` and `scorecard` are ordinary fields.
const SECRET_WORD = /^(?:\w*(?:password|passwd|passcode|passphrase)\w*|(?:user|new|old|my)?pass|pwd|\w*secret(?:s|key)?|(?:access|api|auth|refresh|bearer|bot|session)?token|cvv2?|cvc2?|(?:user)?iban|(?:user)?ssn)$/;
const SECRET_NAME = /^cards?$|(?:credit|debit)card|card(?:number|num|no$|holder|expiry|expiration|pin|cvv|cvc|details)|apikey|passport(?:number|num|no$|id$)/;
const looksSecret = (key) => {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return words.some((w) => SECRET_WORD.test(w)) || SECRET_NAME.test(words.join(''));
};
export function cleanState(value) {
  if (Array.isArray(value)) return value.map(cleanState);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !looksSecret(k)).map(([k, v]) => [k, cleanState(v)]));
}

// Keeps the saved list under the browser's storage limit: first the filled-in state of interfaces goes, then the programs
// (their words stay), oldest chat first. Words of a conversation are never dropped. The input is not changed.
export function fitChats(list, maxChars = 3_500_000) {
  let size = JSON.stringify(list).length;
  if (size <= maxChars) return list;
  const out = list.slice();
  const oldest = out.map((_, i) => i).sort((a, b) => (out[a].at || 0) - (out[b].at || 0) || b - a);
  const dropState = (m) => {
    if (m.ui === undefined) return m;
    const {ui: _drop, ...rest} = m;
    return rest;
  };
  const dropProgram = (m) => (m.role === 'assistant' && hasUi(m.content) ? {...m, content: plainAnswer(m.content) || '(interface)'} : m);
  for (const shrink of [dropState, dropProgram]) {
    for (const i of oldest) {
      const msgs = (out[i].msgs || []).slice();
      for (let j = 0; j < msgs.length && size > maxChars; j++) {
        const next = shrink(msgs[j]);
        if (next === msgs[j]) continue;
        size -= JSON.stringify(msgs[j]).length - JSON.stringify(next).length;
        msgs[j] = next;
        out[i] = {...out[i], msgs};
      }
      if (size <= maxChars) return out;
    }
  }
  return out;
}
