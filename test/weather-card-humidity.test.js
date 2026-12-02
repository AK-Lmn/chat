import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

// The gateway forecast has no humidity (ADR 0109: forecast returns now, days only). A card with no humidity must not
// show a bare "Humidity –" line, in the React card (web/src/Cards.jsx) or the classic page (src/page.js). The line is
// left out when the value is missing; the 24-hour line is already left out when there are no hours.
const root = new URL('../', import.meta.url);

describe('weather card without humidity', () => {
  it('the React card leaves the humidity item out when humidity is missing', () => {
    const src = readFileSync(new URL('web/src/Cards.jsx', root), 'utf8');
    expect(src).not.toContain("'Humidity ' + (d.now.humidity == null ? '–'");
    expect(src).toContain('d.now.humidity == null ? null');
  });

  it('the classic page leaves the humidity item out when humidity is missing', () => {
    const src = readFileSync(new URL('src/page.js', root), 'utf8');
    expect(src).not.toContain("'Humidity '+(d.now.humidity==null?'–'");
    expect(src).toContain("d.now.humidity==null?null:'Humidity '");
  });
});
