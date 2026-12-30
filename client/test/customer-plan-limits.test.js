const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { shouldBlockNewCustomer, customerQuotaSnapshot } = require('../server/src/services/customerLimit');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('base plan allows 20 unique customers and blocks the 21st', () => {
  assert.equal(shouldBlockNewCustomer({ currentCount: 19, maxCustomers: 20, alreadyLinked: false }), false);
  assert.equal(shouldBlockNewCustomer({ currentCount: 20, maxCustomers: 20, alreadyLinked: false }), true);
});

test('professional plan allows 50 unique customers and blocks the 51st', () => {
  assert.equal(shouldBlockNewCustomer({ currentCount: 49, maxCustomers: 50, alreadyLinked: false }), false);
  assert.equal(shouldBlockNewCustomer({ currentCount: 50, maxCustomers: 50, alreadyLinked: false }), true);
});

test('enterprise plan is unlimited and existing salon customers can book again', () => {
  assert.equal(shouldBlockNewCustomer({ currentCount: 50000, maxCustomers: null, alreadyLinked: false }), false);
  assert.equal(shouldBlockNewCustomer({ currentCount: 20, maxCustomers: 20, alreadyLinked: true }), false);
});

test('quota snapshot explains current, limit, remaining and unlimited state', () => {
  assert.deepEqual(customerQuotaSnapshot(12, 20), { current: 12, limit: 20, unlimited: false, remaining: 8, reached: false });
  assert.deepEqual(customerQuotaSnapshot(500, null), { current: 500, limit: null, unlimited: true, remaining: null, reached: false });
});

test('schema persists one customer relationship per salon and backfills existing booking history', () => {
  const schema = read('server/database/schema.sql');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS salon_customers/);
  assert.match(schema, /PRIMARY KEY\s*\(salon_id, customer_user_id\)/);
  assert.match(schema, /INSERT INTO salon_customers[\s\S]*FROM appointments[\s\S]*ON CONFLICT \(salon_id, customer_user_id\) DO NOTHING/);
  assert.match(schema, /ADD COLUMN IF NOT EXISTS max_customers INTEGER/);
});

test('appointment endpoint enforces the per-salon quota under a salon row lock', () => {
  const route = read('server/src/routes/appointments.js');
  assert.match(route, /SELECT id,is_active,is_published FROM salons WHERE id=\$1 FOR UPDATE/);
  assert.match(route, /FROM salon_customers WHERE salon_id=\$1/);
  assert.match(route, /SALON_CUSTOMER_LIMIT_REACHED/);
  assert.match(route, /INSERT INTO salon_customers/);
});

test('subscription plans seed to base 20, professional 50 and enterprise unlimited', () => {
  const seed = read('server/database/seed.js');
  assert.match(seed, /name: 'پایه'[^\n]*maxCustomers: 20/);
  assert.match(seed, /name: 'حرفه‌ای'[^\n]*maxCustomers: 50/);
  assert.match(seed, /name: 'سازمانی'[^\n]*maxCustomers: null/);
});

test('owner can edit customer limits and manager sees salon quota usage', () => {
  const route = read('server/src/routes/subscriptions.js');
  const ownerUi = read('client/js/owner-subscriptions.js');
  const managerUi = read('client/js/manager.js');
  assert.match(route, /maxCustomers:z\.union\(\[z\.number\(\)\.int\(\)\.min\(1\)[\s\S]*z\.null\(\)\]\)/);
  assert.match(route, /customerUsage:/);
  assert.match(ownerUi, /data-max-customers/);
  assert.match(managerUi, /ظرفیت مشتریان سالن/);
});
