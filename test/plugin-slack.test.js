import { describe, expect, it } from 'bun:test';
import { parseSlackCommand } from '../src/plugin-slack.js';

describe('parseSlackCommand', () => {
  it('parses post and search commands', () => {
    expect(parseSlackCommand('post deploy done to slack #general')).toEqual({ cmd: 'post-message', channel: 'general', message: 'deploy done' });
    expect(parseSlackCommand('search slack for release notes')).toEqual({ cmd: 'search-slack', query: 'release notes' });
  });

  it('ignores questions and code requests', () => {
    expect(parseSlackCommand('how do I post to slack')).toBeNull();
    expect(parseSlackCommand('write a script for slack webhook')).toBeNull();
  });

  it('supports bare post to slack, preserves casing/punctuation, and handles edge cases', () => {
    expect(parseSlackCommand('post to slack')).toEqual({ cmd: 'post-message', channel: 'general', message: '' });
    expect(parseSlackCommand('post to slack #engineering')).toEqual({ cmd: 'post-message', channel: 'engineering', message: '' });
    expect(parseSlackCommand('post Deploy v1.2.0! to slack #releases')).toEqual({ cmd: 'post-message', channel: 'releases', message: 'Deploy v1.2.0!' });
    expect(parseSlackCommand('search slack for')).toBeNull();
    expect(parseSlackCommand('post API deploy done to slack #ops')).toEqual({ cmd: 'post-message', channel: 'ops', message: 'API deploy done' });
    expect(parseSlackCommand('search slack for build logs')).toEqual({ cmd: 'search-slack', query: 'build logs' });
  });
});
