const test = require('node:test');
const assert = require('node:assert/strict');
const { providerConfig, MAX_ATTEMPTS, REMINDER_HOURS } = require('../server/src/services/sms-provider-config');

test('SMS delivery stays disabled unless both provider URL and token exist', () => {
  const url = process.env.SMS_PROVIDER_URL;
  const token = process.env.SMS_PROVIDER_TOKEN;
  delete process.env.SMS_PROVIDER_URL;
  delete process.env.SMS_PROVIDER_TOKEN;
  assert.equal(providerConfig(), null);
  process.env.SMS_PROVIDER_URL = url;
  process.env.SMS_PROVIDER_TOKEN = token;
});

test('production SMS provider requires HTTPS', () => {
  const old = { env: process.env.NODE_ENV, url: process.env.SMS_PROVIDER_URL, token: process.env.SMS_PROVIDER_TOKEN };
  process.env.NODE_ENV = 'production';
  process.env.SMS_PROVIDER_URL = 'http://sms.example.test/send';
  process.env.SMS_PROVIDER_TOKEN = 'test-token';
  assert.throws(() => providerConfig(), /HTTPS/);
  process.env.NODE_ENV = old.env;
  process.env.SMS_PROVIDER_URL = old.url;
  process.env.SMS_PROVIDER_TOKEN = old.token;
});

test('reminder and retry limits remain within safe bounds', () => {
  assert.ok(MAX_ATTEMPTS >= 1 && MAX_ATTEMPTS <= 10);
  assert.ok(REMINDER_HOURS >= 1 && REMINDER_HOURS <= 168);
});
