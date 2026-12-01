// Studio's read-aloud voice and PDF text through connectors.flisk.si (ADR 0111). Used only when gatewayOn(env) and the
// visitor is signed in: guests keep the chat path, because the gateway mints no token for them. Every failure answers
// null (or leaves the PDF out of the map) so the chat path in src/tts.js and src/ocr.js answers as before.
// Photo OCR stays in chat (src/see.js) because it needs the Workers AI binding.
import { call as gatewayCall, gatewayOn } from './connectors-gateway.js';

export const OCR_MAX_FILES = 5;
// A PDF of 3 MB or less, as base64 (4 characters for every 3 bytes).
export const OCR_MAX_BASE64 = 4 * Math.ceil((3 * 1024 * 1024) / 3);
const MIN_AUDIO = 500;

export const studioOnConnectors = (env, login) => gatewayOn(env) && typeof login === 'string' && login !== '' && !/^anon-/i.test(login);

// Text -> mp3 through connectors' voice.speak. Answers { bytes, mime }, or null when the gateway is off, the visitor is a
// guest, or the answer has no audio.
export async function speakViaGateway(env, login, text, lang = '', fetchImpl = fetch) {
  if (!studioOnConnectors(env, login)) return null;
  try {
    const r = await gatewayCall(env, login, 'voice', 'speak', { text: String(text), lang: String(lang || '') }, fetchImpl);
    const data = r.status === 200 ? r.body?.result?.data : null;
    if (!data || typeof data.base64 !== 'string' || !data.base64) return null;
    const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    if (bytes.length < MIN_AUDIO) return null;
    return { bytes, mime: typeof data.mime === 'string' && data.mime ? data.mime : 'audio/mpeg' };
  } catch {
    return null;
  }
}

// Embedded text of PDFs through connectors' ocr.read_text, five files per call. Answers a Map from each PDF object to its
// text. A PDF that is too big, or a call that fails, is left out of the Map, so the caller reads it in chat.
export async function pdfTextFor(env, login, pdfs, fetchImpl = fetch) {
  const out = new Map();
  if (!studioOnConnectors(env, login)) return out;
  const sendable = pdfs.filter((f) => f.content.length <= OCR_MAX_BASE64);
  for (let i = 0; i < sendable.length; i += OCR_MAX_FILES) {
    const batch = sendable.slice(i, i + OCR_MAX_FILES);
    try {
      const files = batch.map((f) => ({ name: String(f.path || f.name || 'document.pdf'), data: f.content }));
      const r = await gatewayCall(env, login, 'ocr', 'read_text', { files }, fetchImpl);
      const results = r.status === 200 ? r.body?.result?.data?.results : null;
      if (!Array.isArray(results) || results.length !== batch.length) continue;
      batch.forEach((f, j) => out.set(f, typeof results[j]?.text === 'string' ? results[j].text : ''));
    } catch {
      // read in chat instead
    }
  }
  return out;
}
