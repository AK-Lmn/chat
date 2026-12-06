import { test, expect } from 'bun:test';
import { fleetClient } from '../src/fleet.js';
import { handle } from '../src/index.js';
import { makeSession } from '../src/session.js';

const env = {
  SESSION_SECRET: 'test-secret-test-secret',
  PUBLIC_ORIGIN: 'https://chat.flisk.si',
  FLEET_URL: 'https://fleet.flisk.si',
  FLEET_SERVICE_SECRET: 'x',
};

test('fleetClient passes AbortSignal.timeout to fetchImpl for connections and pod actions', async () => {
  const signals = [];
  const fake = async (_url, init) => {
    signals.push(init?.signal);
    return new Response(JSON.stringify({ connections: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const client = fleetClient(env, 'octocat', fake);
  await client.connections();
  await client.start();
  expect(signals).toHaveLength(2);
  expect(signals[0]).toBeInstanceOf(AbortSignal);
  expect(signals[1]).toBeInstanceOf(AbortSignal);
});

test('POST /api/run returns 502 when fleet connections times out', async () => {
  const cookie = await makeSession(env, 'octocat');
  const fake = (url, init) => {
    if (String(url).includes('fleet.flisk.si')) {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'));
    }
    return Promise.resolve(new Response('{}'));
  };
  const req = new Request('https://chat.flisk.si/api/run', {
    method: 'POST',
    headers: { cookie, origin: 'https://chat.flisk.si', 'content-type': 'application/json' },
    body: JSON.stringify({ task: 'build me a website', pod: true }),
  });
  const res = await handle(req, env, { fetchImpl: fake });
  expect(res.status).toBe(502);
  const body = await res.json();
  expect(body.error).toBe('chat could not reach fleet, try again in a minute');
});

test('GET /health passes AbortSignal.timeout and returns 503 when probe times out', async () => {
  const fake = (_url, init) => {
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    return Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'));
  };
  const req = new Request('https://chat.flisk.si/health', { method: 'GET' });
  const res = await handle(req, env, { fetchImpl: fake });
  expect(res.status).toBe(503);
  const body = await res.json();
  expect(body.ok).toBe(false);
});
