import { expect, test } from 'bun:test';
import { clearSession, makeSession, readSession } from '../src/session.js';

const env = { SESSION_SECRET: 'long-secret' };
const read = (cookie) => readSession(env, new Request('https://chat.flisk.si/', { headers: { cookie } }));
const pair = async (login) => (await makeSession(env, login)).split(';')[0];
const legacy = async (login) => (await pair(login)).replace('__Host-', '');

test('the session cookie is host-only', async () => {
  const cookie = await makeSession(env, 'alice');
  expect(cookie.startsWith('__Host-chat_sess=')).toBe(true);
  for (const part of ['Path=/', 'Secure']) expect(cookie).toContain(part);
  expect(cookie).not.toContain('Domain');
  expect(clearSession().startsWith('__Host-chat_sess=;')).toBe(true);
  expect(await read(await pair('alice'))).toEqual({ login: 'alice' });
});

test('the old cookie name never signs anyone in', async () => {
  expect(await read(await legacy('alice'))).toBe(null);
});

test('an old guest cookie keeps its guest id, and the new cookie wins over it', async () => {
  const guest = 'anon-0123456789abcdef';
  expect(await read(await legacy(guest))).toEqual({ login: guest });
  expect(await read(`${await legacy(guest)}; ${await pair('alice')}`)).toEqual({ login: 'alice' });
});
