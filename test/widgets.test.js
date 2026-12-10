import { describe, expect, test } from 'bun:test';
import { WIDGETS, parseWidget, widgetPrompt } from '../src/widgets.js';
import { parseAction, runTask } from '../src/loop.js';
import { SYSTEM } from '../src/prompt.js';
import { appPage } from '../src/page.js';
import { shellPath } from './shell.js';

const hours = Array.from({ length: 48 }, (_, i) => `2026-11-13T${String(i % 24).padStart(2, '0')}:00`);
const forecast = {
  current: { time: '2026-11-13T15:00', temperature_2m: 7, apparent_temperature: 5.5, relative_humidity_2m: 55, wind_speed_10m: 5, weather_code: 0 },
  hourly: { time: hours, temperature_2m: hours.map((_, i) => 4 + (i % 5)) },
  daily: { time: ['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'], weather_code: [0, 2, 61, 63, 61, 61, 2], temperature_2m_max: [8, 9, 11, 12, 12, 12, 9], temperature_2m_min: [-2, -2, 4, 4, 8, 7, 2], precipitation_probability_max: [0, 10, 60, 55, 55, 25, 45] },
};
const calls = [];
const fakeFetch = async (url) => {
  calls.push(String(url));
  const u = new URL(url);
  if (u.host === 'geocoding-api.open-meteo.com') return Response.json(u.searchParams.get('name') === 'Nowhereville' ? {} : { results: [{ name: 'London', admin1: 'England', country: 'United Kingdom', latitude: 51.5, longitude: -0.12 }] });
  return Response.json(forecast);
};

describe('widgets registry', () => {
  test('every widget is listed in the model prompt', () => {
    for (const w of Object.values(WIDGETS)) expect(SYSTEM).toContain(w.prompt);
    expect(widgetPrompt().split('\n').length).toBe(Object.keys(WIDGETS).length);
  });
  test('parseWidget rejects unknown kinds and bad data, with a hint for the model', () => {
    expect(parseWidget({ kind: 'nope' }).error).toContain('weather');
    expect(parseWidget({ kind: 'weather' }).error).toContain('weather');
    expect(parseWidget({ kind: 'chart', labels: ['a'], series: [] }).error).toContain('chart');
    expect(parseWidget({ kind: 'weather', place: 'Kyiv', units: 'f' }).input).toEqual({ place: 'Kyiv', units: 'f' });
  });
  test('parseAction turns a widget reply into a widget action', () => {
    expect(parseAction('{"widget":{"kind":"weather","place":"London"}}')).toEqual({ type: 'widget', raw: { kind: 'weather', place: 'London' } });
    expect(parseAction('{"widget": nonsense').type).not.toBe('widget');
  });
  test('weather: finds the place, shapes the card, needs no computer', async () => {
    const r = await WIDGETS.weather.run({ place: 'London', units: 'c' }, { fetch: fakeFetch });
    expect(r.data.place).toBe('London, England, United Kingdom');
    expect(r.data.days).toHaveLength(7);
    expect(r.data.days[2]).toMatchObject({ sky: 'Light rain', icon: 'rain', high: 11, low: 4, rain: 60 });
    expect(r.data.now).toMatchObject({ temp: 7, sky: 'Clear', humidity: 55 });
    expect(r.data.hours.length).toBeGreaterThan(5);
    expect(r.summary).toContain('London');
    // The model writes the 7-day table from this summary, so every day's numbers must be in it (not invented).
    expect(r.summary).toContain('2026-11-15: Light rain, high 11°C, low 4°C, rain 60%');
    expect(r.summary).toContain('2026-11-19: Partly cloudy, high 9°C, low 2°C, rain 45%');
    expect((await WIDGETS.weather.run({ place: 'Nowhereville', units: 'c' }, { fetch: fakeFetch })).error).toContain('Nowhereville');
    expect(calls.some((c) => c.includes('fahrenheit'))).toBe(false);
  });
  test('weather: a Cyrillic place name is looked up in Ukrainian, the same as the voice path', async () => {
    // Open-Meteo only knows "Львів" when asked in Ukrainian; with language=en the widget said "could not find" (gateway on found it).
    const seen = [];
    const ukFetch = async (url) => {
      const u = new URL(String(url));
      if (u.host === 'geocoding-api.open-meteo.com') {
        seen.push(u.searchParams.get('language'));
        const hit = u.searchParams.get('language') === 'uk' && u.searchParams.get('name') === 'Львів';
        return Response.json(hit ? { results: [{ name: 'Львів', admin1: 'Львівська область', country: 'Україна', latitude: 49.84, longitude: 24.03 }] } : {});
      }
      return Response.json(forecast);
    };
    const r = await WIDGETS.weather.run({ place: 'Львів', units: 'c' }, { fetch: ukFetch });
    expect(r.error).toBeUndefined();
    expect(r.data.place).toBe('Львів, Львівська область, Україна');
    expect(seen).toEqual(['uk']);
  });
  test('chart: area type, source and up to six series', () => {
    const series = Array.from({ length: 8 }, (_, i) => ({ name: 's' + i, values: [1, 2] }));
    const r = parseWidget({ kind: 'chart', type: 'area', source: 'SpaceX API', labels: ['2019', '2020'], series });
    expect(r.input.type).toBe('area');
    expect(r.input.source).toBe('SpaceX API');
    expect(r.input.series.length).toBe(6);
  });
  test('chart: validates length, caps series, keeps numbers', () => {
    const ok = parseWidget({ kind: 'chart', type: 'bar', title: 'Sales', labels: ['Mon', 'Tue', 'Wed'], series: [{ name: 'a', values: [1, 2, 3] }] });
    expect(ok.input.type).toBe('bar');
    expect(parseWidget({ kind: 'chart', labels: ['Mon', 'Tue'], series: [{ name: 'a', values: [1] }] }).error).toBeTruthy();
    expect(parseWidget({ kind: 'chart', labels: ['Mon', 'Tue'], series: [{ name: 'a', values: ['x', 'y'] }] }).error).toBeTruthy();
  });
  test('services: reads flisk status --json from the computer', async () => {
    const computer = { run: async () => ({ data: { exitCode: 0, stdout: JSON.stringify({ data: { runtime: 'native', tilt: { readiness: { ready: true } }, resources: [{ name: 'api', type: 'backend' }, { name: 'web', type: 'frontend' }] } }), stderr: '' } }) };
    const r = await WIDGETS.services.run({}, { computer, podId: 'p1' });
    expect(r.data).toMatchObject({ runtime: 'local processes', ready: true });
    expect(r.data.services.map((s) => s.name)).toEqual(['api', 'web']);
    const none = await WIDGETS.services.run({}, { computer: { run: async () => ({ data: { stdout: '' } }) }, podId: 'p1' });
    expect(none.error).toContain('flisk up');
  });
});

describe('runTask with widgets', () => {
  const script = (replies) => { let i = 0; return async () => ({ text: replies[i++] }); };
  test('a weather widget runs with no computer and the answer follows', async () => {
    const events = [];
    const computer = { start: async () => { throw new Error('no computer should start'); } };
    const r = await runTask({ task: 'weather in london', model: script(['{"widget":{"kind":"weather","place":"London"}}', '{"say":"- Cold but bright."}']), computer, fetchImpl: fakeFetch, publish: null, emit: (e) => events.push(e) });
    expect(r.answer).toBe('- Cold but bright.');
    const w = events.find((e) => e.type === 'widget');
    expect(w.kind).toBe('weather');
    expect(events.some((e) => e.type === 'pod_starting')).toBe(false);
  });
  test('a bad widget is sent back to the model, which tries again', async () => {
    const sent = [];
    const model = async (m) => { sent.push(m[m.length - 1].content); return { text: sent.length === 1 ? '{"widget":{"kind":"zzz"}}' : '{"say":"ok"}' }; };
    const r = await runTask({ task: 't', model, computer: {}, fetchImpl: fakeFetch, emit: () => {} });
    expect(r.answer).toBe('ok');
    expect(sent[1]).toContain('no widget called');
  });
  test('the services widget starts a computer first', async () => {
    const events = [];
    const computer = {
      start: async () => ({ data: { id: 'p1', provider: 'daytona' } }), stop: async () => ({ status: 200 }),
      run: async () => ({ data: { exitCode: 0, stdout: JSON.stringify({ data: { runtime: 'native', resources: [{ name: 'api' }] } }), stderr: '' } }),
    };
    const r = await runTask({ task: 't', model: script(['{"widget":{"kind":"services"}}', '{"say":"api is up"}']), computer, emit: (e) => events.push(e) });
    expect(r.answer).toBe('api is up');
    expect(events.find((e) => e.type === 'widget')?.kind).toBe('services');
  });
});

describe('page', () => {
  test('has a drawer for every widget kind', () => {
    const html = appPage({ login: 'x' });
    for (const id of Object.keys(WIDGETS)) expect(html).toMatch(new RegExp(`\\b${id}\\(d\\)\\{`));
  });
});

describe('services widget finds the project folder', () => {
  const { SERVICES_CMD } = require('../src/widgets.js');
  const { mkdtempSync, mkdirSync, writeFileSync, realpathSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const windows = process.platform === 'win32';
  const run = (home) => {
    const command = 'PATH=/usr/bin:/bin\n' + SERVICES_CMD;
    const sh = Bun.spawnSync([shellPath('sh'), '-c', command], {
      env: { ...process.env, HOME: home.replaceAll('\\', '/') }, cwd: home,
    });
    expect(sh.exitCode).toBe(0);
    return realpathSync(sh.stdout.toString().trim());
  };
  // A fake flisk that answers with the folder it was started in, as the real one only sees the project from inside it.
  const fakeFlisk = (bin) => {
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'flisk'), `#!/bin/sh\npwd${windows ? ' -W' : ''}\n`, { mode: 0o755 });
  };
  test('runs flisk status in ~/app, not in the home folder', () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'home-')));
    mkdirSync(join(home, 'app', 'api'), { recursive: true });
    writeFileSync(join(home, 'app', 'api', 'service.json'), '{}');
    fakeFlisk(join(home, '.local', 'bin'));
    expect(run(home)).toBe(join(home, 'app'));
  });
  test('finds another project folder under home, and falls back to home when there is none', () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'home-')));
    fakeFlisk(join(home, '.local', 'bin'));
    mkdirSync(join(home, 'shop', '.flisk'), { recursive: true });
    expect(run(home)).toBe(join(home, 'shop'));
    const empty = realpathSync(mkdtempSync(join(tmpdir(), 'home-')));
    fakeFlisk(join(empty, '.local', 'bin'));
    expect(run(empty)).toBe(empty);
  });
  test('the widget runs that command', async () => {
    const seen = [];
    const computer = { run: async (_p, cmd) => (seen.push(cmd), { data: { stdout: '' } }) };
    await WIDGETS.services.run({}, { computer, podId: 'p1' });
    expect(seen[0]).toBe(SERVICES_CMD);
  });
});

describe('dayout widget (maps.flisk.si)', () => {
  const API = { near: { name: 'Breda', lat: 51.589, lon: 4.776 }, date: '2026-12-05', weather: { weather: 'rain', rain: 80, tmax: 6 }, km: 25, count: 2, coverage: 'built', map_url: 'https://maps.flisk.si/#map=11/51.589/4.776',
    places: [{ name: 'Monkey Town', kind: 'Indoor playground', km: 3, facts: ['Indoor', 'All ages'], map_url: 'https://maps.flisk.si/?place=51.6,4.7&name=Monkey%20Town' }, { name: 'Evil', kind: 'x', km: 1, facts: [], map_url: 'javascript:alert(1)' }],
    left_out: [{ name: 'Buitenbad De Bosselaar', kind: 'Swimming pool', km: 9, facts: [], why: 'Outdoor pool, open May to Aug' }] };
  test('clean keeps what the model may send, with defaults', () => {
    const { widget, input } = parseWidget({ kind: 'dayout', near: 'Breda', kids: [3, 7, 40], km: 7, want: ['swimming', 'golf'] });
    expect(widget.id).toBe('dayout');
    expect(input).toEqual({ near: 'Breda', date: '', adults: 2, kids: [3, 7], km: 25, want: ['swimming'], indoor: false });
    expect(parseWidget({ kind: 'dayout', near: 'Breda', indoor: true }).input.indoor).toBe(true);
    expect(parseWidget({ kind: 'dayout', near: 'Breda', indoor: 'yes' }).input.indoor).toBe(false);
    expect(parseWidget({ kind: 'dayout' }).error).toContain('dayout');
  });
  test('calls maps through the binding, draws safe links and tells the model the picks', async () => {
    let asked = '';
    const maps = async (u) => ((asked = u), Response.json(API));
    // The date must be within 60 days of today (cleanDayout), so the test uses tomorrow instead of a fixed day.
    const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const { input } = parseWidget({ kind: 'dayout', near: 'Breda', kids: [3, 7], date: day });
    const r = await WIDGETS.dayout.run(input, { fetch: () => { throw new Error('public fetch'); }, maps });
    expect(asked).toBe(`https://maps.flisk.si/api/dayout?near=Breda&adults=2&km=25&limit=8&date=${day}&kids=3%2C7`);
    await WIDGETS.dayout.run({ ...input, indoor: true }, { maps });
    expect(asked).toEndWith('&indoor=true');
    expect(r.data.places[1].map).toBe('');
    expect(r.data.left[0].why).toBe('Outdoor pool, open May to Aug');
    expect(r.summary).toContain('1. Monkey Town (Indoor playground, 3 km): Indoor, All ages');
  });
  test('an error from maps reaches the model', async () => {
    const maps = async () => Response.json({ error: 'No place found for "Xyz".' }, { status: 400 });
    expect((await WIDGETS.dayout.run({ near: 'Xyz', date: '', adults: 2, kids: [], km: 25, want: [] }, { maps })).error).toBe('maps.flisk.si: No place found for "Xyz".');
  });
});

describe('the model knows what day it is', () => {
  const { taskPrompt, todayNote } = require('../src/prompt.js');
  test('the prompt says today\'s date, so "tomorrow" can be worked out', () => {
    const now = new Date('2026-11-29T18:00:00Z');
    expect(todayNote(now)).toContain('Today is Sunday 29 November 2026 (2026-11-29, UTC)');
    expect(taskPrompt({ task: 'day out tomorrow', now })).toContain('Today is Sunday 29 November 2026');
  });
  test('a day out date that is past or months ahead is a guess, so today is used', () => {
    const iso = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
    expect(parseWidget({ kind: 'dayout', near: 'Breda', date: iso(1) }).input.date).toBe(iso(1));
    expect(parseWidget({ kind: 'dayout', near: 'Breda', date: iso(-30) }).input.date).toBe('');
    expect(parseWidget({ kind: 'dayout', near: 'Breda', date: iso(180) }).input.date).toBe('');
  });
});
