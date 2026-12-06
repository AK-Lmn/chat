// When fleet cannot be reached at all (down, DNS, timeout), chat answers with a message the person can act on,
// instead of an unhandled exception that turns into a generic "chat failed".
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { handle } from '../src/index.js';
import { fleetClient, UNREACHABLE } from '../src/fleet.js';
import { makeSession } from '../src/session.js';
import { fakeD1 } from './d1.js';

const SCHEMA = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const ORIGIN = 'https://chat.test';
const env = () => ({ DB: fakeD1(SCHEMA), PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's', FLEET_URL: 'https://fleet.test', FLEET_SERVICE_SECRET: 'x'.repeat(40), INFERENCE_KEY: 'ik', INFERENCE_URL: 'https://inf.test/v1/chat/completions' });
const down = async () => { throw new TypeError('fetch failed'); };

describe('fleet unreachable', () => {
  test('a pod action returns an error instead of throwing', async () => {
    const r = await fleetClient({ FLEET_SERVICE_SECRET: 'x' }, 'octo', down).start([]);
    expect(r.error).toBe(UNREACHABLE);
    expect(r.data).toEqual({});
  });

  test('connections() throws the same message so callers can tell "no answer" from "no computers"', async () => {
    await expect(fleetClient({ FLEET_SERVICE_SECRET: 'x' }, 'octo', down).connections()).rejects.toThrow(UNREACHABLE);
  });

  test('fleet answering with an error is still passed through, not mistaken for unreachable', async () => {
    const fleet401 = async () => new Response(JSON.stringify({ error: 'bad secret' }), { status: 401 });
    const r = await fleetClient({ FLEET_SERVICE_SECRET: 'x' }, 'octo', fleet401).start([]);
    expect(r.error).toBe('bad secret');
    expect(r.status).toBe(401);
  });

  test('connecting a computer while fleet is down says to try again (502), not a bad key (400)', async () => {
    const e = env();
    const cookie = (await makeSession(e, 'octo')).split(';')[0];
    const res = await handle(new Request(`${ORIGIN}/api/connect`, { method: 'POST', headers: { cookie, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-proto': 'https' }, body: JSON.stringify({ provider: 'daytona', key: 'k' }) }), e, { fetchImpl: down });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe(UNREACHABLE);
  });
});
