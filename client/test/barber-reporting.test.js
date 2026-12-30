const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhoneDigits, isValidPhoneDigits } = require('../server/src/services/barber-reporting');

test('normalizes Persian and Arabic numerals to ASCII digits', () => {
  assert.equal(normalizePhoneDigits('۰۹۱۲-۳۴۵-۶۷۸۹'), '09123456789');
  assert.equal(normalizePhoneDigits('٠٩١٢٣٤٥٦٧٨٩'), '09123456789');
});

test('removes phone formatting but preserves the complete number', () => {
  assert.equal(normalizePhoneDigits('+98 (912) 345-6789'), '989123456789');
});

test('accepts only phone searches containing 10 to 15 digits', () => {
  assert.equal(isValidPhoneDigits('09123456789'), true);
  assert.equal(isValidPhoneDigits('989123456789'), true);
  assert.equal(isValidPhoneDigits('12345'), false);
  assert.equal(isValidPhoneDigits('09123ABC789'), false);
});
