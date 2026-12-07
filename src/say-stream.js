import { splitUi, takeReplyUi } from './openui-text.js';
// Words reach the page as the model writes them. A model answers one JSON action, {"say": "..."}, so the text of "say" is cut out of
// the half-written JSON after every token and the new part is sent on as { type: 'delta' }. Any other action sends nothing.
// An interface block (docs/adr/0004) after that JSON, or one that is the whole reply, is sent on too, in the stored format.
const BARE = /^\s*```[ \t]*openui/;
const OPENER = /^[ \t]*```[ \t]*openui(?:-lang)?[ \t]*\r?$/m;
const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' };

// The part of the answer that is safe to show so far. It only ever grows: trailing space and a line that may still turn
// into a closing fence are held back.
function shown(say, tail) {
  const parts = say.includes('`') ? splitUi(say) : [{ type: 'md', text: say.trimEnd() }];
  if (tail) parts.push(...splitUi(tail).filter((p) => p.type === 'ui'));
  return parts.map((p) => {
    if (p.type !== 'ui') return p.text;
    const code = (p.closed ? p.code : p.code.replace(/(^|\n)[ \t]*`*[ \t]*\r?$/, '')).replace(/^(?:\r?\n)+/, '').replace(/\s+$/, '');
    return code && '```openui-lang\n' + code + (p.closed ? '\n```' : '');
  }).filter(Boolean).join('\n\n').trimStart();
}

export function sayStreamer(emit) {
  let raw = '', sent = 0;
  const feed = (tok) => {
    raw += String(tok ?? '');
    let say = '', tail = '';
    if (BARE.test(raw)) tail = feed.proseOnly ? '' : raw;
    else {
      const m = /"say"\s*:\s*"/.exec(raw);
      if (!m) return;
      let esc = false, closed = false;
      for (let i = m.index + m[0].length; i < raw.length; i++) {
        const c = raw[i];
        if (esc) {
          if (c === 'u') { if (i + 4 >= raw.length) break; say += String.fromCharCode(parseInt(raw.slice(i + 1, i + 5), 16) || 63); i += 4; }
          else say += ESCAPES[c] ?? c;
          esc = false;
        } else if (c === '\\') esc = true;
        else if (c === '"') { closed = true; break; }
        else say += c;
      }
      if (closed && !feed.proseOnly && takeReplyUi(raw).programs.length) tail = raw.slice(raw.search(OPENER));
    }
    const out = shown(say, tail);
    if (out.length > sent) { emit({ type: 'delta', text: out.slice(sent) }); sent = out.length; }
  };
  feed.sent = () => sent > 0;
  // Set for a client that cannot draw an interface: nothing after the JSON is sent, as before.
  feed.proseOnly = false;
  return feed;
}

// Workers AI streams "data: {"response":"tok"}" lines (older models) or OpenAI-style choices deltas, ending "data: [DONE]".
export async function readAiStream(stream, onDelta) {
  const rd = stream.getReader(), dec = new TextDecoder();
  let buf = '', text = '';
  const line = (l) => {
    l = l.trim();
    if (!l.startsWith('data:')) return;
    const d = l.slice(5).trim();
    if (!d || d === '[DONE]') return;
    try { const j = JSON.parse(d); let t = j.response ?? j.choices?.[0]?.delta?.content ?? ''; if (typeof t === 'number') t = String(t); /* Workers AI sends a digit-only token as a JSON number: {"response":2022} */ if (typeof t === 'string' && t) { text += t; onDelta?.(t); } } catch { /* a half line */ }
  };
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); }
  }
  line(buf);
  return text;
}
