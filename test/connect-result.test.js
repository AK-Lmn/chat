// The message after saving a computer key: a server outage must not be reported as a wrong key.
import { describe, expect, test } from 'bun:test';
import { connectResult } from '../web/src/connect-result.js';

const res = (status) => ({ ok: status >= 200 && status < 300, status });

describe('connectResult', () => {
  test('success', () => {
    expect(connectResult(res(200), { ok: true })).toEqual({ ok: true, error: '' });
  });

  test('no answer at all is a connection problem', () => {
    expect(connectResult(null, {})).toEqual({ ok: false, error: 'Could not reach Chat. Check your connection.' });
  });

  test('the server message is shown as is', () => {
    expect(connectResult(res(400), { error: 'pick one of the providers' })).toEqual({ ok: false, error: 'pick one of the providers' });
    expect(connectResult(res(502), { error: 'chat could not reach fleet, try again in a minute' }).error).toBe('chat could not reach fleet, try again in a minute');
  });

  test('a 5xx page with no message blames the server, not the key', () => {
    for (const status of [500, 502, 503, 524]) {
      const r = connectResult(res(status), {});
      expect(r.ok).toBe(false);
      expect(r.error).toBe('Chat could not save the key right now. Try again in a minute.');
    }
  });

  test('a 4xx with no message asks to check the key', () => {
    expect(connectResult(res(400), {}).error).toBe('Could not save that key. Check it and try again.');
  });
});
