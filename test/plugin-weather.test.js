import { describe, expect, it } from 'bun:test';
import { parseWeatherCommand } from 'flisk-connectors/client/weather.js';
import { runConnector } from '../src/connectors.js';

describe('parseWeatherCommand', () => {
  it('parses the weather phrases and keeps the place as typed', () => {
    expect(parseWeatherCommand("What's the weather in Bled")).toEqual({ cmd: 'forecast', place: 'Bled' });
    expect(parseWeatherCommand('What’s the weather in New York?')).toEqual({ cmd: 'forecast', place: 'New York' });
    expect(parseWeatherCommand('please weather in Ljubljana!')).toEqual({ cmd: 'forecast', place: 'Ljubljana' });
    expect(parseWeatherCommand('what is the weather for Graz')).toEqual({ cmd: 'forecast', place: 'Graz' });
    expect(parseWeatherCommand('forecast Bled')).toEqual({ cmd: 'forecast', place: 'Bled' });
    expect(parseWeatherCommand('weather Bled')).toEqual({ cmd: 'forecast', place: 'Bled' });
  });

  it('returns null without a place, for questions and for look-alikes', () => {
    expect(parseWeatherCommand("What's the weather in ")).toBeNull();
    expect(parseWeatherCommand("what's the weather like")).toBeNull();
    expect(parseWeatherCommand('weather')).toBeNull();
    expect(parseWeatherCommand('build a weather app in React')).toBeNull();
    expect(parseWeatherCommand('how is the weather in Bled')).toBeNull();
    expect(parseWeatherCommand(`weather in ${'a'.repeat(200)}`)).toBeNull();
    expect(parseWeatherCommand('')).toBeNull();
  });
});

const jsonReply = (data, status = 200) => new Response(JSON.stringify(data), { status });
const ctxOf = (fetchImpl) => ({ env: {}, login: 'ada', anon: false, origin: 'https://chat.test', fetchImpl });
const FORECAST = { current: { temperature_2m: 14.4, apparent_temperature: 12.6, weather_code: 2, wind_speed_10m: 9.2 }, daily: { time: ['2026-11-30', '2026-12-01'], weather_code: [61, 0], temperature_2m_max: [15.1, 11], temperature_2m_min: [6, 2.2], precipitation_probability_max: [70, 5] } };

describe('weather connector (Open-Meteo)', () => {
  it('looks the place up, then reads the forecast, with no key and no real network', async () => {
    const urls = [];
    const r = await runConnector({ id: 'weather', cmd: 'forecast', place: 'Bled' }, ctxOf(async (u) => {
      urls.push(String(u));
      return String(u).includes('geocoding') ? jsonReply({ results: [{ name: 'Bled', admin1: 'Upper Carniola', country: 'Slovenia', latitude: 46.37, longitude: 14.11 }] }) : jsonReply(FORECAST);
    }));
    expect(urls[0]).toBe('https://geocoding-api.open-meteo.com/v1/search?name=Bled&count=1&language=en&format=json');
    expect(urls[1]).toContain('https://api.open-meteo.com/v1/forecast?latitude=46.37&longitude=14.11');
    expect(r.ok).toBe(true);
    expect(r.text).toContain('**Weather in Bled, Upper Carniola, Slovenia** · Open-Meteo');
    expect(r.text).toContain('Now: partly cloudy, 14°C (feels like 13°C), wind 9 km/h');
    expect(r.text).toContain('- 2026-11-30: light rain, 6°C to 15°C, 70% chance of rain');
    expect(r.text).toContain('- 2026-12-01: clear sky, 2°C to 11°C, 5% chance of rain');
  });

  it('says so when the place is unknown, and when the service is down', async () => {
    const none = await runConnector({ id: 'weather', cmd: 'forecast', place: 'Zzzz' }, ctxOf(async () => jsonReply({})));
    expect(none).toEqual({ ok: true, text: 'No place found for "Zzzz".' });
    const down = await runConnector({ id: 'weather', cmd: 'forecast', place: 'Bled' }, ctxOf(async () => jsonReply({}, 503)));
    expect(down.ok).toBe(false);
    expect(down.text).toContain('HTTP 503');
    const broken = await runConnector({ id: 'weather', cmd: 'forecast', place: 'Bled' }, ctxOf(async (u) => { if (String(u).includes('geocoding')) return jsonReply({ results: [{ name: 'Bled', latitude: 1, longitude: 2 }] }); throw new Error('x'); }));
    expect(broken.ok).toBe(false);
  });

  it('escapes names that other people wrote and rejects a bad command', async () => {
    const r = await runConnector({ id: 'weather', cmd: 'forecast', place: 'x' }, ctxOf(async (u) => (String(u).includes('geocoding') ? jsonReply({ results: [{ name: '<b>*X*', latitude: 1, longitude: 2 }] }) : jsonReply(FORECAST))));
    expect(r.text).toContain('\\<b\\>\\*X\\*');
    expect((await runConnector({ id: 'weather', cmd: 'x' }, ctxOf(fetch))).ok).toBe(false);
    expect((await runConnector({ id: 'weather', cmd: 'forecast', place: '  ' }, ctxOf(fetch))).ok).toBe(false);
  });
});
