import { expect, test } from 'bun:test';
import { noContacts } from '../src/sites.js';

test.each([
  'ISBN 978-0-525-55947-4',
  'ISBN 9780525559474',
  'ISBN-10: 080442957X',
  'Conference 12.01.2027-14.01.2027',
  'Conference 01.02.2027 12:30',
  'Doors 18.00 - 23.30 (2027)',
  'Team of 12 (2019 - 2024)',
  'Projects 2019 2020 2021 2022',
  'Seats: 120 150 200 250 guests',
  'Room 101 - 105 - 110',
  'Menu item 4.50 5.50 6.50',
  'Coordinates 46.0569 14.5058',
  'Open 1 2 3 4 5 6 7 8 9 days',
])('keeps non-contact numbers in %s', (text) => {
  expect(noContacts(text)).toBe(text);
});

test.each(['+386 1 234 5678', '+44 20 7946 0958', '(555) 123-4567', '555-123-4567',
  '012 345 6789', '5551234567', '(+44 20 7946 0958)'])('removes phone number %s', (number) => {
  expect(noContacts(`Call ${number}`)).toBe('Call ');
  expect(noContacts(`Details: ${number}`)).toBe('Details: ');
});

test('keeping a date does not keep a phone number beside it', () => {
  expect(noContacts('2027-06-12 · Call +44 20 7946 0958 or hi@example.com')).toBe('2027-06-12 · Call  or ');
});
