// A link can open the chat with the question already sent: /?q=...&submit=1.
// Without this check any link in an email or on another site could make a visitor's session send a prompt (and use their
// connectors) with no click; ChatGPT's ?q= was closed for that reason. So `submit=1` only counts when the visit is trusted:
//   - Sec-Fetch-Site is same-origin (the chat itself), or
//   - Sec-Fetch-Site is same-site AND the Referer is one of the Flisk pages listed below. Same-site alone is not enough:
//     with APP_HOST set, user-built apps run at <name>-<port>.app.flisk.si, which is same-site with chat but not ours.
//   - the Flisk browser's own Ask row sent X-Flisk-Browser: 1 (a header another site's link cannot add to a navigation).
// Everything else keeps the old behaviour: the question is put in the box and the visitor presses Enter.
export const TRUSTED_SENDERS = ['https://flisk.si', 'https://www.flisk.si', 'https://search.flisk.si', 'https://maps.flisk.si', 'https://translate.flisk.si', 'https://library.flisk.si', 'https://videos.flisk.si', 'https://build.flisk.si'];
const originOf = (u) => { try { return new URL(u).origin; } catch { return ''; } };
export const trustedSubmit = (headers, searchParams, senders = TRUSTED_SENDERS) => {
  if (searchParams.get('submit') !== '1' || !(searchParams.get('q') || '').trim()) return false;
  if (headers.get('x-flisk-browser') === '1') return true;
  const site = String(headers.get('sec-fetch-site') || '').toLowerCase();
  if (site === 'same-origin') return true;
  return site === 'same-site' && senders.includes(originOf(headers.get('referer') || ''));
};
