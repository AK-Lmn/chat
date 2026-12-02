// ADR 0112 (chat side): the gdrive parser, the lookup decisions and the widget checks come from flisk-connectors.
// These tests pin that chat uses the connectors code and that the text the model reads did not change.
import { describe, expect, it } from 'bun:test';
import * as gdrive from 'flisk-connectors/client/google-drive.js';
import * as webSearch from 'flisk-connectors/client/web-search.js';
import { parseGdriveCommand } from '../src/plugin-gdrive.js';
import { mentionName, searchWords, wantsLookup } from '../src/lookup.js';
import { parseWidget } from '../src/widgets.js';

const json = (body) => ({ ok: true, json: async () => body });

describe('ADR 0112: chat uses the connectors helpers', () => {
  it('the gdrive parser is the connectors one', () => {
    expect(parseGdriveCommand).toBe(gdrive.parseGdriveCommand);
  });

  it('accepted change: a leading "tell me" is dropped by the shared splitter', () => {
    expect(parseGdriveCommand('tell me open my drive')).toEqual({ cmd: 'open-drive' });
    expect(parseGdriveCommand('open my drive')).toEqual({ cmd: 'open-drive' });
  });

  it('the lookup decisions are the connectors ones', () => {
    expect(searchWords).toBe(webSearch.searchWords);
    expect(wantsLookup).toBe(webSearch.wantsLookup);
    expect(mentionName).toBe(webSearch.mentionName);
    expect(wantsLookup('who cited flisk.sh')).toBe(true);
  });

  it('invalid widget input is still refused with the same message', () => {
    expect(parseWidget({ kind: 'weather' }).error).toContain('the weather widget needs different data. Send it like this:');
    expect(parseWidget({ kind: 'nope' }).error).toContain('there is no widget called "nope"');
  });

  it('the weather card summary the model reads is unchanged', async () => {
    const fetch = async (url) => {
      if (String(url).includes('geocoding')) return json({ results: [{ latitude: 46.37, longitude: 14.11, name: 'Bled', admin1: 'Upper Carniola', country: 'Slovenia' }] });
      return json({
        current: { time: '2026-12-02T10:00', temperature_2m: 5, apparent_temperature: 3, relative_humidity_2m: 80, wind_speed_10m: 12, weather_code: 0 },
        hourly: { time: ['2026-12-02T10:00'], temperature_2m: [5] },
        daily: { time: ['2026-12-02', '2026-12-03'], weather_code: [0, 63], temperature_2m_max: [9, 7], temperature_2m_min: [1, 0], precipitation_probability_max: [10, 80] },
      });
    };
    const { widget, input } = parseWidget({ kind: 'weather', place: 'Bled', units: 'c' });
    const { summary } = await widget.run(input, { fetch });
    expect(summary).toBe('Weather card shown for Bled, Upper Carniola, Slovenia: now 5°C and clear, today 1 to 9°C, rain chance 10%. Next 7 days (use only these numbers): 2026-12-02: Clear, high 9°C, low 1°C, rain 10%; 2026-12-03: Rain, high 7°C, low 0°C, rain 80%.');
  });
});
