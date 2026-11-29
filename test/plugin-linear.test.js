import { describe, expect, it } from 'bun:test';
import { parseLinearCommand } from '../src/plugin-linear.js';

describe('parseLinearCommand', () => {
  it('parses my issues (the catalog voice phrase)', () => {
    expect(parseLinearCommand('my issues')).toEqual({ cmd: 'my-issues' });
    expect(parseLinearCommand('My issues.')).toEqual({ cmd: 'my-issues' });
  });

  it('parses issue lookups, with or without the words linear and issue', () => {
    expect(parseLinearCommand('open ENG-123')).toEqual({ cmd: 'get-issue', key: 'ENG-123' });
    expect(parseLinearCommand('show linear issue eng-9')).toEqual({ cmd: 'get-issue', key: 'ENG-9' });
    expect(parseLinearCommand('Please can you check linear ABC1-45!')).toEqual({ cmd: 'get-issue', key: 'ABC1-45' });
    expect(parseLinearCommand('open ENG-123 and ENG-124')).toBeNull();
    expect(parseLinearCommand('open the pod-bay doors')).toBeNull();
  });

  it('parses issue creation and keeps the title as typed', () => {
    expect(parseLinearCommand('create a linear issue for Fix login on iOS 17.2')).toEqual({ cmd: 'create-issue', title: 'Fix login on iOS 17.2' });
    expect(parseLinearCommand('file linear issue titled API guide: v1.2.0!')).toEqual({ cmd: 'create-issue', title: 'API guide: v1.2.0!' });
    expect(parseLinearCommand('add a linear issue build checklist')).toEqual({ cmd: 'create-issue', title: 'build checklist' });
  });

  it('takes a team key written in capitals', () => {
    expect(parseLinearCommand('create a linear issue in ENG for Fix login')).toEqual({ cmd: 'create-issue', title: 'Fix login', team: 'ENG' });
    expect(parseLinearCommand('create a linear issue in the car')).toEqual({ cmd: 'create-issue', title: 'in the car' });
    expect(parseLinearCommand('create a linear issue in ENG')).toBeNull();
  });

  it('returns null when the title is missing', () => {
    expect(parseLinearCommand('create a linear issue')).toBeNull();
    expect(parseLinearCommand('create a linear issue for')).toBeNull();
    expect(parseLinearCommand('create a linear issue titled')).toBeNull();
  });

  it('ignores questions, code requests and long text', () => {
    expect(parseLinearCommand('how do I create a linear issue')).toBeNull();
    expect(parseLinearCommand('write a script that creates a linear issue')).toBeNull();
    expect(parseLinearCommand(`create a linear issue ${'a'.repeat(120)}`)).toBeNull();
    expect(parseLinearCommand('')).toBeNull();
  });

  it('stays fast on long hostile input', () => {
    const start = performance.now();
    parseLinearCommand(`please ${'can you '.repeat(14)}open`);
    parseLinearCommand(`create ${' a'.repeat(55)}`);
    expect(performance.now() - start).toBeLessThan(50);
  });
});
