const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeDigits, normalizePhone, normalizeLoginIdentifier } = require('../server/src/utils/identity');

test('normalizes Persian and Arabic digits to ASCII', () => {
  assert.equal(normalizeDigits('۰۹۱۲٣٤٥٦٧٨٩'), '09123456789');
});

test('normalizes formatted phone numbers before account lookup', () => {
  assert.equal(normalizePhone('۰۹۱۲-۱۲۳ ۴۵۶۷'), '09121234567');
  assert.deepEqual(normalizeLoginIdentifier('+98 (912) 123-4567'), {
    identifier: '+98 (912) 123-4567',
    phone: '+989121234567'
  });
});

test('normalizes username and email lookup case', () => {
  assert.deepEqual(normalizeLoginIdentifier('  Customer.Name@Example.COM  '), {
    identifier: 'customer.name@example.com',
    phone: null
  });
  assert.deepEqual(normalizeLoginIdentifier('  User_One  '), {
    identifier: 'user_one',
    phone: null
  });
});
