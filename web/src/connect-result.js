// What the page says after it asks the server to save a computer key. Pure, so it can be tested without a browser.
// No answer at all: the connection. An error page from the server (a 5xx with no JSON message): the server, not the key.
export function connectResult(res, body) {
  if (!res) return { ok: false, error: 'Could not reach Chat. Check your connection.' };
  if (res.ok) return { ok: true, error: '' };
  if (body?.error) return { ok: false, error: body.error };
  if (res.status >= 500) return { ok: false, error: 'Chat could not save the key right now. Try again in a minute.' };
  return { ok: false, error: 'Could not save that key. Check it and try again.' };
}
