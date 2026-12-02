import { describe, expect, it } from 'bun:test';
import { runConnector } from '../src/connectors.js';
import { weatherNote } from '../src/weather.js';
import { parseWidget } from '../src/widgets.js';

// Weather and maps through connectors.flisk.si (ADR 0109, ADR 0107): with the flag on and a signed-in visitor, every read
// is one POST /api/call. A stub answers the gateway from a table and records every URL it is asked for.
const env = { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: 'x'.repeat(40) };
const CALL = 'https://connectors.flisk.si/api/call';

function gateway(answers) {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    seen.push(String(url));
    if (String(url) !== CALL) return new Response('{}', { status: 500 });
    const { connector, action, args } = JSON.parse(init.body);
    const data = answers[`${connector}.${action}`];
    if (data === undefined) return new Response(JSON.stringify({ error: 'not wired yet' }), { status: 501 });
    const out = typeof data === 'function' ? data(args) : data;
    return new Response(JSON.stringify({ result: { untrusted: true, source: connector, data: out } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { seen, fetchImpl };
}

describe('weather through the gateway', () => {
  it('the voice note comes from weather.find_place and weather.forecast, never from Open-Meteo', async () => {
    const { seen, fetchImpl } = gateway({
      'weather.find_place': { name: 'Bled', country: 'Slovenia', latitude: 46.37, longitude: 14.11, population: 5000 },
      'weather.forecast': { units: 'c', now: { temp: 12.4, feelsLike: 11.6, sky: 'partly cloudy', windKmh: 7.2 }, days: [{ date: '2026-12-01', min: 3, max: 9, rainPct: 40, sky: 'rain' }] },
    });
    const note = await weatherNote("what's the weather in Bled", fetchImpl, null, { env, login: 'ann' });
    expect(note).toContain('Live weather from a weather service for Bled, Slovenia: now 12°C (feels like 12°C), partly cloudy, wind 7 km/h. Today 3 to 9°C, chance of rain 40%.');
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((u) => u === CALL)).toBe(true);
  });

  it('a guest is not sent to the gateway: chat cannot mint a token for an anonymous login', async () => {
    const { seen, fetchImpl } = gateway({});
    await runConnector({ id: 'weather', cmd: 'forecast', place: 'Bled' }, { env, login: 'anon-0123456789abcdef', anon: true, fetchImpl });
    expect(seen.includes(CALL)).toBe(false);
  });

  it('the place name keeps the region (admin1) the same way the in-repo path does', async () => {
    const { fetchImpl } = gateway({
      'weather.find_place': { name: 'Bled', admin1: 'Upper Carniola', country: 'Slovenia', latitude: 46.37, longitude: 14.11 },
      'weather.forecast': { units: 'c', now: { temp: 12, feelsLike: 11, sky: 'clear', windKmh: 7 }, days: [] },
    });
    const r = await runConnector({ id: 'weather', cmd: 'forecast', place: 'Bled' }, { env, login: 'ann', fetchImpl });
    expect(r.text).toContain('**Weather in Bled, Upper Carniola, Slovenia** · Open-Meteo');
  });

  it('the gateway place name skips a region that repeats the name', async () => {
    const { fetchImpl } = gateway({
      'weather.find_place': { name: 'Bled', admin1: 'Bled', country: 'Slovenia', latitude: 46.37, longitude: 14.11 },
      'weather.forecast': { units: 'c', now: { temp: 12, feelsLike: 11, sky: 'clear', windKmh: 7 }, days: [] },
    });
    const r = await runConnector({ id: 'weather', cmd: 'forecast', place: 'Bled' }, { env, login: 'ann', fetchImpl });
    expect(r.text).toContain('**Weather in Bled, Slovenia** · Open-Meteo');
  });

  it('the weather answer keeps its markdown shape when the data comes from the gateway', async () => {
    const { fetchImpl } = gateway({
      'weather.find_place': { name: 'Bled', country: 'Slovenia', latitude: 46.37, longitude: 14.11, population: 5000 },
      'weather.forecast': { units: 'c', now: { temp: 12, feelsLike: null, sky: 'unknown', windKmh: 7 }, days: [{ date: '2026-12-01', min: 3, max: 9, rainPct: null, sky: 'overcast' }] },
    });
    const r = await runConnector({ id: 'weather', cmd: 'forecast', place: 'Bled' }, { env, login: 'ann', fetchImpl });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('**Weather in Bled, Slovenia** · Open-Meteo');
    expect(r.text).toContain('Now: unsettled, 12°C (feels like ?), wind 7 km/h');
    expect(r.text).toContain('- 2026-12-01: overcast, 3°C to 9°C');
  });
});

describe('maps through the gateway', () => {
  it('directions keep the long-route thinning and the map link', async () => {
    const { fetchImpl } = gateway({
      'maps.directions': {
        summary: 'Ljubljana to Bled, 55 km, 1 h', from: 'Ljubljana', to: 'Bled', profile: 'car',
        steps: [{ text: 'Turn left onto A2 (12000 m)', meters: 12000 }, { text: 'Leave the roundabout (50 m)', meters: 50 }, { text: 'Arrive (0 m)', meters: 0 }],
        mapUrl: 'https://maps.flisk.si/route?x',
      },
    });
    const r = await runConnector({ id: 'maps', cmd: 'directions', from: 'Ljubljana', to: 'Bled', profile: 'car' }, { env, login: 'ann', fetchImpl });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('**Ljubljana to Bled, 55 km, 1 h**');
    expect(r.text).toContain('- Turn left onto A2 (12000 m)');
    expect(r.text).not.toContain('Leave the roundabout');
    expect(r.text).toContain('[Open on the map](https://maps.flisk.si/route?x)');
  });

  it('find place lists the places with their map links', async () => {
    const { fetchImpl } = gateway({
      'maps.find_place': { q: 'pharmacy Bled', places: [{ name: 'Lekarna Bled', address: 'Cesta', kind: 'pharmacy', mapUrl: 'https://maps.flisk.si/p/1' }] },
    });
    const r = await runConnector({ id: 'maps', cmd: 'find-place', query: 'pharmacy Bled' }, { env, login: 'ann', fetchImpl });
    expect(r.text).toBe('1. **Lekarna Bled** — Cesta (pharmacy) · [map](https://maps.flisk.si/p/1)');
  });

  it('a notice from maps (nothing found) is shown as the answer', async () => {
    const { fetchImpl } = gateway({ 'maps.find_place': { notice: 'nothing found' } });
    const r = await runConnector({ id: 'maps', cmd: 'find-place', query: 'zzz' }, { env, login: 'ann', fetchImpl });
    expect(r).toEqual({ ok: true, text: 'nothing found' });
  });
});

describe('widgets through the gateway', () => {
  it('the weather card is drawn from the gateway forecast, with its place, icons and summary', async () => {
    const { fetchImpl } = gateway({
      'weather.find_place': { name: 'Bled', country: 'Slovenia', latitude: 46.37, longitude: 14.11, population: 5000 },
      'weather.forecast': { units: 'c', now: { temp: 12.4, feelsLike: 11.6, sky: 'partly cloudy', windKmh: 7.2 }, days: [{ date: '2026-12-01', min: 3, max: 9, rainPct: 40, sky: 'light rain' }] },
    });
    const { widget, input } = parseWidget({ kind: 'weather', place: 'Bled', units: 'c' });
    const r = await widget.run(input, { fetch: fetchImpl, gateway: { env, login: 'ann' } });
    expect(r.data.place).toBe('Bled, Slovenia');
    expect(r.data.now.icon).toBe('partly');
    expect(r.data.days[0]).toEqual({ date: '2026-12-01', sky: 'light rain', icon: 'rain', high: 9, low: 3, rain: 40 });
    expect(r.data.hours).toEqual([]);
    expect(r.summary.startsWith('Weather card shown for Bled, Slovenia: now 12.4°C and partly cloudy')).toBe(true);
  });

  it('the day out card keeps its places and map links from maps.day_out', async () => {
    const { fetchImpl } = gateway({
      'maps.day_out': { near: 'Bled', date: '2026-12-01', weather: 'rain', rain: 60, tmax: 6, km: 25, count: 1, kids: [3], adults: 2, places: [{ name: 'Pool', kind: 'swimming', km: 3, facts: ['indoor'], why: '', town: 'Bled', hours: '', web: '', mapUrl: 'https://maps.flisk.si/p/2' }], left: [], mapUrl: 'https://maps.flisk.si/', built: true },
    });
    const { widget, input } = parseWidget({ kind: 'dayout', near: 'Bled', kids: [3] });
    const r = await widget.run(input, { fetch: fetchImpl, gateway: { env, login: 'ann' } });
    expect(r.error).toBeUndefined();
    expect(r.data.places[0].map).toBe('https://maps.flisk.si/p/2');
    expect(r.data.map).toBe('https://maps.flisk.si/');
    expect(r.data.kids).toEqual([3]);
    expect(r.summary).toContain('Day out card shown for near Bled on 2026-12-01 (rain, 60% rain, up to 6°C), 1 places fit within 25 km');
  });
});
