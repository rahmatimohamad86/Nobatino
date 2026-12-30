const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEmployeeRegistration } = require('../server/src/utils/employee-registration');

const base = {
  fullName: '  علی رضایی  ',
  username: 'Ali.Rezaei',
  phone: '۰۹۱۲ ۳۴۵ ۶۷۸۹',
  email: 'ALI@EXAMPLE.COM',
  password: 'StrongPass-2026',
  branchId: '123e4567-e89b-42d3-a456-426614174000',
  displayName: 'علی',
  bio: ''
};

test('employee registration normalizes username, Iranian phone digits and email', () => {
  const parsed = parseEmployeeRegistration(base);
  assert.equal(parsed.fullName, 'علی رضایی');
  assert.equal(parsed.username, 'ali.rezaei');
  assert.equal(parsed.phone, '09123456789');
  assert.equal(parsed.email, 'ali@example.com');
  assert.equal(parsed.bio, '');
});

test('employee registration accepts an omitted or empty optional email', () => {
  const parsed = parseEmployeeRegistration({ ...base, email: '' });
  assert.equal(parsed.email, '');
});

test('employee registration rejects weak password and malformed branch id', () => {
  assert.throws(() => parseEmployeeRegistration({ ...base, password: 'short' }));
  assert.throws(() => parseEmployeeRegistration({ ...base, branchId: 'not-a-uuid' }));
});

test('employee registration rejects usernames with whitespace or unsupported symbols', () => {
  assert.throws(() => parseEmployeeRegistration({ ...base, username: 'ali rezaei' }));
  assert.throws(() => parseEmployeeRegistration({ ...base, username: 'ali@rezaei' }));
});
