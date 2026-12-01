import { describe, expect, it } from 'bun:test';
import { parseMapsCommand } from 'flisk-connectors/client/maps.js';

describe('parseMapsCommand', () => {
  it('parses directions, with a travel mode', () => {
    expect(parseMapsCommand('directions from Ljubljana castle to Bled')).toEqual({ cmd: 'directions', from: 'Ljubljana castle', to: 'Bled', profile: 'car' });
    expect(parseMapsCommand('Please give me directions')).toBeNull();
    expect(parseMapsCommand('route from Porto to Faro on foot.')).toEqual({ cmd: 'directions', from: 'Porto', to: 'Faro', profile: 'foot' });
    expect(parseMapsCommand('navigate from 46.05,14.50 to Bled by bike')).toEqual({ cmd: 'directions', from: '46.05,14.50', to: 'Bled', profile: 'bike' });
  });

  it('needs both ends', () => {
    expect(parseMapsCommand('directions to Bled')).toBeNull();
    expect(parseMapsCommand('directions from Bled')).toBeNull();
    expect(parseMapsCommand('directions from to Bled')).toBeNull();
  });

  it('parses place searches and keeps the name as typed', () => {
    expect(parseMapsCommand('find place Pharmacy Ljubljana')).toEqual({ cmd: 'find-place', query: 'Pharmacy Ljubljana' });
    expect(parseMapsCommand('find a place Bled')).toEqual({ cmd: 'find-place', query: 'Bled' });
    expect(parseMapsCommand('show Tivoli Park on the map')).toEqual({ cmd: 'find-place', query: 'Tivoli Park' });
    expect(parseMapsCommand('find place')).toBeNull();
  });

  it('ignores questions, code requests and long text', () => {
    expect(parseMapsCommand('how do I get directions from A to B')).toBeNull();
    expect(parseMapsCommand('build a maps app')).toBeNull();
    expect(parseMapsCommand(`directions from ${'a'.repeat(200)} to b`)).toBeNull();
    expect(parseMapsCommand('')).toBeNull();
  });
});
