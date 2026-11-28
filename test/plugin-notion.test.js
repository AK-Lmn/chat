import { describe, expect, it } from 'bun:test';
import { parseNotionCommand } from '../src/plugin-notion.js';

describe('parseNotionCommand', () => {
  it('parses notion search and page creation', () => {
    expect(parseNotionCommand('search notion for onboarding')).toEqual({ cmd: 'search-notion', query: 'onboarding' });
    expect(parseNotionCommand('create a notion page titled Q4 Goals')).toEqual({ cmd: 'create-page', title: 'Q4 Goals' });
  });

  it('ignores questions and code requests', () => {
    expect(parseNotionCommand('how do I use notion')).toBeNull();
    expect(parseNotionCommand('write a script for notion api')).toBeNull();
  });

  it('supports save to notion, preserves casing/punctuation, and handles edge cases', () => {
    expect(parseNotionCommand('save to notion')).toEqual({ cmd: 'save-to-notion', title: '' });
    expect(parseNotionCommand('save Meeting Notes to notion')).toEqual({ cmd: 'save-to-notion', title: 'Meeting Notes' });
    expect(parseNotionCommand('create a notion page titled v1.2.0')).toEqual({ cmd: 'create-page', title: 'v1.2.0' });
    expect(parseNotionCommand('search notion for node.js')).toEqual({ cmd: 'search-notion', query: 'node.js' });
    expect(parseNotionCommand('search notion for')).toBeNull();
    expect(parseNotionCommand('create a notion page titled')).toBeNull();
    expect(parseNotionCommand('search notion for api guide')).toEqual({ cmd: 'search-notion', query: 'api guide' });
    expect(parseNotionCommand('please can you search notion for roadmap')).toEqual({ cmd: 'search-notion', query: 'roadmap' });
  });
});
