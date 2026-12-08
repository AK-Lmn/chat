import { expect, test } from 'bun:test';
import { trustedSubmit } from '../src/link-submit.js';
import { chatPage } from '../src/app-page.js';

const sp = (s) => new URL('https://chat.flisk.si/' + s).searchParams;
const h = (o) => new Headers(o);

test('submit=1 is honoured for a same-site link and for the Flisk browser, nobody else', () => {
  expect(trustedSubmit(h({ 'sec-fetch-site': 'same-site', referer: 'https://search.flisk.si/?q=x' }), sp('?q=hi&submit=1'))).toBe(true);
  // build.flisk.si's prompt box: pressing Enter on that page starts the build here instead of only filling this box.
  expect(trustedSubmit(h({ 'sec-fetch-site': 'same-site', referer: 'https://build.flisk.si/' }), sp('?q=make%20a%20site&submit=1'))).toBe(true);
  expect(trustedSubmit(h({ 'sec-fetch-site': 'same-origin' }), sp('?q=hi&submit=1'))).toBe(true);
  expect(trustedSubmit(h({ 'x-flisk-browser': '1' }), sp('?q=hi&submit=1'))).toBe(true);
  expect(trustedSubmit(h({ 'sec-fetch-site': 'cross-site' }), sp('?q=hi&submit=1'))).toBe(false);   // a link on another site
  expect(trustedSubmit(h({ 'sec-fetch-site': 'none' }), sp('?q=hi&submit=1'))).toBe(false);         // a link opened from an email or typed
  expect(trustedSubmit(h({}), sp('?q=hi&submit=1'))).toBe(false);
  expect(trustedSubmit(h({ 'x-flisk-browser': 'yes' }), sp('?q=hi&submit=1'))).toBe(false);
});

test('submit needs the exact flag and a question', () => {
  const ok = h({ 'sec-fetch-site': 'same-site', referer: 'https://search.flisk.si/' });
  expect(trustedSubmit(ok, sp('?q=hi'))).toBe(false);
  expect(trustedSubmit(ok, sp('?q=hi&submit=true'))).toBe(false);
  expect(trustedSubmit(ok, sp('?q=%20%20&submit=1'))).toBe(false);
  expect(trustedSubmit(ok, sp('?submit=1'))).toBe(false);
  expect(trustedSubmit(ok, sp('?q=test?submit=true'))).toBe(false);
});

test('the page tells the app whether the visit is trusted', () => {
  expect(chatPage({ autoSubmit: true })).toContain('"autoSubmit":true');
  expect(chatPage({})).toContain('"autoSubmit":false');
});

test('a user-built app on the same site cannot send questions', () => {
  const q = sp('?q=hi&submit=1');
  expect(trustedSubmit(h({ 'sec-fetch-site': 'same-site', referer: 'https://evil-3000.app.flisk.si/' }), q)).toBe(false);
  expect(trustedSubmit(h({ 'sec-fetch-site': 'same-site' }), q)).toBe(false); // no Referer: cannot tell, so no
  expect(trustedSubmit(h({ 'sec-fetch-site': 'same-site', referer: 'https://search.flisk.si.evil.test/' }), q)).toBe(false);
  expect(trustedSubmit(h({ 'sec-fetch-site': 'same-site', referer: 'not a url' }), q)).toBe(false);
});
