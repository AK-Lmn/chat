// Studio's voice and PDF text through connectors.flisk.si (ADR 0111): with CONNECTORS_GATEWAY=1 chat calls the gateway,
// else the chat path runs. Guests keep the chat path.
import { describe, expect, it } from 'bun:test';
import { pdfTextFor, speakViaGateway, studioOnConnectors } from '../src/connectors-studio.js';
import { ocrForFiles } from '../src/see.js';

const APP_SECRET = 'a'.repeat(40);
const gwOn = { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: APP_SECRET };
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const b64 = (s) => Buffer.from(s).toString('base64');

// Records every gateway call and answers with the given status and body.
function gateway(status, body) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init, sent: JSON.parse(init.body) });
    return reply(status, body);
  };
  return { fetchImpl, seen };
}

const mp3 = new Uint8Array(600).fill(7);

describe('studio through the connectors gateway', () => {
  it('is off without the flag, for guests, and without a login', () => {
    expect(studioOnConnectors({}, 'ada')).toBe(false);
    expect(studioOnConnectors(gwOn, 'anon-0123abcd')).toBe(false);
    expect(studioOnConnectors(gwOn, '')).toBe(false);
    expect(studioOnConnectors(gwOn, 'ada')).toBe(true);
  });

  it('voice: calls voice.speak with an app token and returns the mp3 bytes', async () => {
    const { fetchImpl, seen } = gateway(200, { result: { untrusted: true, source: 'voice', data: { mime: 'audio/mpeg', base64: Buffer.from(mp3).toString('base64') } } });
    const out = await speakViaGateway(gwOn, 'ada', 'hello', 'uk', fetchImpl);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://connectors.flisk.si/api/call');
    expect(seen[0].init.headers.authorization).toStartWith('App fa1.');
    expect(seen[0].sent).toEqual({ connector: 'voice', action: 'speak', args: { text: 'hello', lang: 'uk' } });
    expect(out.mime).toBe('audio/mpeg');
    expect(out.bytes).toEqual(mp3);
  });

  it('voice: no call for guests or with the flag off; a failed or empty answer gives null', async () => {
    const off = gateway(200, {});
    expect(await speakViaGateway({}, 'ada', 'hi', '', off.fetchImpl)).toBeNull();
    expect(await speakViaGateway(gwOn, 'anon-0123abcd', 'hi', '', off.fetchImpl)).toBeNull();
    expect(off.seen).toHaveLength(0);
    expect(await speakViaGateway(gwOn, 'ada', 'hi', '', gateway(502, { error: 'connectors are unavailable' }).fetchImpl)).toBeNull();
    expect(await speakViaGateway(gwOn, 'ada', 'hi', '', gateway(200, { result: { data: { base64: 'AAA=' } } }).fetchImpl)).toBeNull();
  });

  it('pdf text: sends the PDFs in one call and maps each answer to its file', async () => {
    const a = { path: 'a.pdf', content: b64('%PDF-1 a') };
    const b = { path: 'b.pdf', content: b64('%PDF-1 b') };
    const { fetchImpl, seen } = gateway(200, { result: { untrusted: true, source: 'ocr', data: { results: [{ name: 'a.pdf', isPdf: true, text: 'Alpha' }, { name: 'b.pdf', isPdf: true, text: 'Beta' }] } } });
    const map = await pdfTextFor(gwOn, 'ada', [a, b], fetchImpl);
    expect(seen[0].sent).toEqual({ connector: 'ocr', action: 'read_text', args: { files: [{ name: 'a.pdf', data: a.content }, { name: 'b.pdf', data: b.content }] } });
    expect(map.get(a)).toBe('Alpha');
    expect(map.get(b)).toBe('Beta');
  });

  it('pdf text: sends at most five per call, and leaves out a failed batch', async () => {
    const pdfs = Array.from({ length: 6 }, (_, i) => ({ path: `${i}.pdf`, content: b64('%PDF-1') }));
    const { fetchImpl, seen } = gateway(502, {});
    const map = await pdfTextFor(gwOn, 'ada', pdfs, fetchImpl);
    expect(seen.map((s) => s.sent.args.files.length)).toEqual([5, 1]);
    expect(map.size).toBe(0);
  });

  it('ocrForFiles: a PDF comes from connectors when it is on, and the chat reader is not used', async () => {
    const pdf = { path: 'invoice.pdf', type: 'application/pdf', content: b64('%PDF-1 junk') };
    const { fetchImpl } = gateway(200, { result: { untrusted: true, source: 'ocr', data: { results: [{ name: 'invoice.pdf', isPdf: true, text: 'Paid 42' }] } } });
    expect(await ocrForFiles(gwOn, [pdf], 'ada', fetchImpl)).toBe('Paid 42');
  });

  it('ocrForFiles: with the flag off a PDF is read in chat, with no gateway call', async () => {
    const pdf = { path: 'empty.pdf', type: 'application/pdf', content: b64('not a pdf') };
    const { fetchImpl, seen } = gateway(200, {});
    expect(await ocrForFiles({}, [pdf], 'ada', fetchImpl)).toBe('');
    expect(seen).toHaveLength(0);
  });
});
