import { test, expect } from 'bun:test';
import { fleetClient } from '../src/fleet.js';
import { handle } from '../src/index.js';
import { makeSession } from '../src/session.js';

const env = {
  SESSION_SECRET: 'test-secret-test-secret',
  PUBLIC_ORIGIN: 'https://chat.flisk.si',
  FLEET_URL: 'https://fleet.flisk.si',
  FLEET_SERVICE_SECRET: 'bad',
};

test("a fleet HTTP error is a 502, not 'connect a computer first'", async () => {
  const cookie = await makeSession(env, 'octocat');
  for (const status of [401, 403, 500]) {
    const fake = async (url) => {
      if (String(url).includes('fleet.flisk.si')) {
        return new Response(JSON.stringify({ error: 'nope' }), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}');
    };
    await expect(fleetClient(env, 'octocat', fake).connections()).rejects.toThrow();
    const req = new Request('https://chat.flisk.si/api/run', {
      method: 'POST',
      headers: { cookie, origin: 'https://chat.flisk.si', 'content-type': 'application/json' },
      body: JSON.stringify({ task: 'build me a website', pod: true }),
    });
    const res = await handle(req, env, { fetchImpl: fake });
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe('chat could not reach fleet, try again in a minute');
  }
});

test('a fleet 200 with empty connections still answers 409', async () => {
  const cookie = await makeSession(env, 'octocat');
  const fake = async (url) => {
    if (String(url).includes('fleet.flisk.si')) {
      return new Response(JSON.stringify({ connections: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('{}');
  };
  const req = new Request('https://chat.flisk.si/api/run', {
    method: 'POST',
    headers: { cookie, origin: 'https://chat.flisk.si', 'content-type': 'application/json' },
    body: JSON.stringify({ task: 'build me a website', pod: true }),
  });
  const res = await handle(req, env, { fetchImpl: fake });
  expect(res.status).toBe(409);
  const body = await res.json();
  expect(body.error).toBe('connect a computer first');
});

test('/health reports 503 when fleet probe answers 401 or 403', async () => {
  for (const status of [401, 403]) {
    const fake = async (url) => {
      if (String(url).includes('fleet.flisk.si')) {
        return new Response('unauthorized', { status });
      }
      return new Response('{}', { status: 200 });
    };
    const req = new Request('https://chat.flisk.si/health', { method: 'GET' });
    const res = await handle(req, env, { fetchImpl: fake });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.ok).toBe(false);
  }
});
