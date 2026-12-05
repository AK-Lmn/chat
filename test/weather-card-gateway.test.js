// Signed-in visitors get the weather card through connectors.flisk.si: it must carry humidity and the 24-hour line
// when the connector sends them (connectors #292), and leave them out when an older connector does not.
import { expect, test } from 'bun:test';
import { WIDGETS } from '../src/widgets.js';

const gateway = { env: { CONNECTORS_GATEWAY: '1', CONNECTORS_APP_SECRET: 'app-secret', CONNECTORS_ORIGIN: 'https://connectors.test' }, login: 'ann' };
const PLACE = { name: 'Ljubljana', country: 'Slovenia', latitude: 46.05, longitude: 14.51 };
const DAYS = [{ date: '2026-12-03', min: -6, max: -3, rainPct: 0, sky: 'fog' }];

function connectors(forecast) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    const data = body.action === 'find_place' ? PLACE : forecast;
    return new Response(JSON.stringify({ result: { data } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}

test('the gateway card has humidity and the next hours when the connector sends them', async () => {
  const fetch = connectors({ units: 'c', now: { temp: -4.7, feelsLike: -7.6, sky: 'fog', windKmh: 1.3, humidity: 99 }, hours: [{ time: '21:00', temp: -4.6 }, { time: '00:00', temp: -4.7 }, { time: 'x', temp: 1 }], days: DAYS });
  const r = await WIDGETS.weather.run({ place: 'Ljubljana', units: 'c' }, { fetch, gateway });
  expect(r.error).toBeUndefined();
  expect(r.data.now.humidity).toBe(99);
  expect(r.data.hours).toEqual([{ time: '21:00', temp: -4.6 }, { time: '00:00', temp: -4.7 }]);
  expect(r.data.place).toBe('Ljubljana, Slovenia');
});

test('an older connector without them still draws the card, without those parts', async () => {
  const fetch = connectors({ units: 'c', now: { temp: -4.7, feelsLike: -7.6, sky: 'fog', windKmh: 1.3 }, days: DAYS });
  const r = await WIDGETS.weather.run({ place: 'Ljubljana', units: 'c' }, { fetch, gateway });
  expect(r.data.now.humidity).toBeNull();
  expect(r.data.hours).toEqual([]);
});
