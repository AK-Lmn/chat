// The languages the chat is written in, with the page each one opens. English is "/" and listed first.
export const LANG_PAGES = [['en', 'English', '/'], ['ja', '日本語', '/ja/'], ['zh', '中文', '/zh/'], ['hi', 'हिन्दी', '/hi/'], ['de', 'Deutsch', '/de/'], ['uk', 'Українська', '/uk/'], ['nl', 'Nederlands', '/nl/'], ['ar', 'العربية', '/ar/'], ['fr', 'Français', '/fr/'], ['es', 'Español', '/es/'], ['da', 'Dansk', '/da/'], ['tr', 'Türkçe', '/tr/']];

// The pill shows a short label: the code for Latin and right-to-left scripts, the native name for Japanese and Chinese.
export const LANG_SHORT = {ja: '日本語', zh: '中文'};

// A path without its trailing slash: '/ja/' and '/ja' are the same page, and the home page is '/'.
export function normPath(p) {
  return String(p || '').replace(/\/+$/, '') || '/';
}

// The home page of each language is the only page the server serves in every language. /settings and /reviews exist in English
// only (there is no /ja/settings), so from them a row goes to that language's home page.
const HOME = new Set(LANG_PAGES.map(([, , path]) => normPath(path)));

// Where a row links. On a home page the row keeps the same page (the chat, through its #chat= hash) in that language. The query
// string is dropped on purpose: a submit flag in it must not send a message in the new language. Anything else goes to the home page.
export function langHref(pathname, path, hash) {
  return HOME.has(normPath(pathname)) ? path + (hash || '') : path;
}
