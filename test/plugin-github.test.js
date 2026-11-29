import { describe, expect, it } from 'bun:test';
import { parseGithubPluginCommand } from '../src/plugin-github.js';

describe('parseGithubPluginCommand', () => {
  it('parses open my pull requests (the catalog voice phrase)', () => {
    expect(parseGithubPluginCommand('open my pull requests')).toEqual({ cmd: 'my-prs' });
    expect(parseGithubPluginCommand('Please show my pull requests.')).toEqual({ cmd: 'my-prs' });
  });

  it('parses PR lookups', () => {
    expect(parseGithubPluginCommand('open pr 12')).toEqual({ cmd: 'get-pr', number: 12 });
    expect(parseGithubPluginCommand('Check GitHub PR #565')).toEqual({ cmd: 'get-pr', number: 565 });
    expect(parseGithubPluginCommand('review pull request 7!')).toEqual({ cmd: 'get-pr', number: 7 });
  });

  it('parses issue lookups', () => {
    expect(parseGithubPluginCommand('show issue 498')).toEqual({ cmd: 'get-issue', number: 498 });
    expect(parseGithubPluginCommand('please can you open github issue #35')).toEqual({ cmd: 'get-issue', number: 35 });
    expect(parseGithubPluginCommand('review issue 5')).toBeNull();
  });

  it('parses a repo target: owner/repo#12, "12 in owner/repo", or a bare owner/repo#12', () => {
    expect(parseGithubPluginCommand('open pr flisk-sh/chat#565')).toEqual({ cmd: 'get-pr', number: 565, repo: 'flisk-sh/chat' });
    expect(parseGithubPluginCommand('show pr 565 in flisk-sh/chat')).toEqual({ cmd: 'get-pr', number: 565, repo: 'flisk-sh/chat' });
    expect(parseGithubPluginCommand('show issue #7 of a/b.c')).toEqual({ cmd: 'get-issue', number: 7, repo: 'a/b.c' });
    expect(parseGithubPluginCommand('open flisk-sh/chat#12')).toEqual({ cmd: 'get-item', number: 12, repo: 'flisk-sh/chat' });
    expect(parseGithubPluginCommand('open 12')).toBeNull();
    expect(parseGithubPluginCommand('review a/b#1')).toBeNull();
    expect(parseGithubPluginCommand('open pr 12 in nowhere')).toBeNull();
  });

  it('returns null when the number is missing or there is more text', () => {
    expect(parseGithubPluginCommand('open pr')).toBeNull();
    expect(parseGithubPluginCommand('open pr abc')).toBeNull();
    expect(parseGithubPluginCommand('open pr 12 and 13')).toBeNull();
    expect(parseGithubPluginCommand('open pr 123456789')).toBeNull();
  });

  it('ignores questions, code requests and long text', () => {
    expect(parseGithubPluginCommand('how do I open a pr')).toBeNull();
    expect(parseGithubPluginCommand('write an api that lists pull requests')).toBeNull();
    expect(parseGithubPluginCommand(`open pr ${'1'.repeat(120)}`)).toBeNull();
    expect(parseGithubPluginCommand('')).toBeNull();
  });

  it('stays fast on long hostile input', () => {
    const start = performance.now();
    parseGithubPluginCommand(`please ${'can you '.repeat(14)}open`);
    expect(performance.now() - start).toBeLessThan(50);
  });
});
