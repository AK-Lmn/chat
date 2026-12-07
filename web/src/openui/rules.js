// Which addresses a program may use (docs/adr/0004). Programs are model text, so these run on the evaluated props,
// after variables, concatenation and query results have produced the final strings.

const IMAGE_HOST = 'flisk.si';
// Characters that could end a CSS url() or a Markdown image early.
const UNSAFE = /[\u0000- \u007f"'()<>\\`]/;

// data:image/…, /i/… on this site, or https://flisk.si/…; anything else is ''.
export function imageUrl(value) {
  if (typeof value !== 'string' || UNSAFE.test(value)) return '';
  if (/^data:image\//i.test(value)) return value;
  try {
    // A dot segment must not climb out of /i/, so the parsed path is what is checked.
    if (value.startsWith('/')) return new URL(value, 'https://x.invalid').pathname.startsWith('/i/') && !value.startsWith('//') ? value : '';
    const url = new URL(value);
    return url.protocol === 'https:' && url.host === IMAGE_HOST && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

// An absolute http or https address, normalised; anything else is ''.
export function linkUrl(value) {
  if (typeof value !== 'string' || !/^\s*https?:\/\//i.test(value)) return '';
  try {
    return new URL(value.trim()).href;
  } catch {
    return '';
  }
}

// Every Markdown image starts with "![". One that is not plainly an allowed inline image gets a space after the "!",
// which turns it into text and a link (react-markdown drops dangerous link schemes). This also covers reference images.
const INLINE = /^!\[[^[\]\\`<]*\]\(([^\s()]+)(?:[ \t]+"[^"\\\n]*")?\)/;
export const markdown = (text, image = imageUrl) => text.replace(/!\[/g, (mark, at) => {
  const m = INLINE.exec(text.slice(at));
  return m && image(m[1]) ? mark : '! [';
});

// In a program that reads private data (private.js) an address could carry that data away: pictures must be inline, and a
// link must be one a private read returned.
const inline = (value) => (/^data:image\//i.test(value) ? imageUrl(value) : '');

const IMAGE_KEYS = new Set(['src', 'bgImageSrc', 'image']);
const LINK_KEYS = new Set(['url']);
// Shown as source code, never as Markdown.
const VERBATIM_KEYS = new Set(['codeString']);

// A copy of the props with every address checked, nested elements included. Unchanged parts keep their identity.
// `locked` is the gate of a private program, or null.
export function cleanProps(value, locked = null, key = '', depth = 0) {
  if (typeof value === 'string') {
    if (IMAGE_KEYS.has(key)) return locked ? inline(value) : imageUrl(value);
    if (LINK_KEYS.has(key)) return !locked || locked.linkOk(value) ? linkUrl(value) : '';
    return VERBATIM_KEYS.has(key) ? value : markdown(value, locked ? inline : imageUrl);
  }
  if (!value || typeof value !== 'object') return value;
  // Deeper than any real program: dropped, not passed on unchecked.
  if (depth > 64) return null;
  const list = Array.isArray(value);
  const proto = Object.getPrototypeOf(value);
  if (!list && proto !== Object.prototype && proto !== null) return value;
  let changed = false;
  const out = list ? [] : {};
  for (const k of Object.keys(value)) {
    // Parser trees inside action steps are evaluated later and reach the host through onAction, which checks them.
    const next = k.endsWith('AST') ? value[k] : cleanProps(value[k], locked, list ? key : k, depth + 1);
    if (next !== value[k]) changed = true;
    out[k] = next;
  }
  return changed ? out : value;
}
