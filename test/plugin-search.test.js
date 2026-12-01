import { describe, expect, it } from 'bun:test';
import { parseSearchCommand } from 'flisk-connectors/client/web-search.js';

describe('parseSearchCommand', () => {
  it('parses "search the web for ..." and keeps the query as typed', () => {
    expect(parseSearchCommand('search the web for Cheap Flights to Bled')).toEqual({ cmd: 'web-search', query: 'Cheap Flights to Bled' });
    expect(parseSearchCommand('Please search web node.js v22!')).toEqual({ cmd: 'web-search', query: 'node.js v22!' });
    expect(parseSearchCommand('web search ljubljana')).toEqual({ cmd: 'web-search', query: 'ljubljana' });
  });

  it('returns null without a query, for questions and for look-alikes', () => {
    expect(parseSearchCommand('search the web')).toBeNull();
    expect(parseSearchCommand('search the web for')).toBeNull();
    expect(parseSearchCommand('how do I search the web for x')).toBeNull();
    expect(parseSearchCommand('search slack for x')).toBeNull();
    expect(parseSearchCommand('build a web search engine')).toBeNull();
    expect(parseSearchCommand(`search the web for ${'a'.repeat(200)}`)).toBeNull();
    expect(parseSearchCommand('')).toBeNull();
  });
});
