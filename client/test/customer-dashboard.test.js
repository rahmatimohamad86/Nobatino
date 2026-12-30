const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('customer registration requires male/female gender and persists it on the user', () => {
  const route = read('server/src/routes/auth.js');
  const schema = read('server/database/schema.sql');
  const html = read('client/customer.html');
  assert.match(route, /gender:\s*z\.enum\(\['male',\s*'female'\]\)/);
  assert.match(route, /INSERT INTO users\s*\(full_name, phone, email, password_hash, role, gender\)/);
  assert.match(route, /RETURNING id, full_name, phone, email, role, gender/);
  assert.match(schema, /ALTER TABLE users ADD COLUMN IF NOT EXISTS gender VARCHAR\(10\)/);
  assert.match(html, /name="gender" value="male" required/);
  assert.match(html, /name="gender" value="female" required/);
});

test('customer dashboard exposes profile, upcoming, history, invoices, payments and notifications', () => {
  const html = read('client/customer.html');
  const js = read('client/js/customer.js');
  for (const view of ['overview', 'profile', 'upcoming', 'history', 'finance', 'notifications']) {
    assert.match(html, new RegExp(`data-view="${view}"`));
    assert.match(html, new RegExp(`data-panel="${view}"`));
  }
  assert.match(js, /api\('\/appointments\/mine'\)/);
  assert.match(js, /api\('\/customer\/notifications'\)/);
  assert.match(js, /api\('\/auth\/me'/);
  assert.match(js, /method: 'PATCH'/);
});

test('customer profile is owner-scoped and can only be edited by its signed-in customer', () => {
  const route = read('server/src/routes/auth.js');
  assert.match(route, /router\.patch\('\/me', requireAuth/);
  assert.match(route, /req\.user\.role !== 'customer'/);
  assert.match(route, /WHERE id=\$5 AND role='customer' AND is_active=TRUE/);
});

test('real booking requires customer authentication and trusts the saved profile instead of form-submitted contact details', () => {
  const route = read('server/src/routes/appointments.js');
  const start = route.indexOf("router.post('/', requireAuth");
  const end = route.indexOf("// Customer may change the time", start);
  const block = route.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /req\.user\.role !== 'customer'/);
  assert.match(block, /SELECT full_name, phone, gender FROM users/);
  assert.match(block, /customer\.gender !== employee\.gender/);
  assert.match(block, /customer\.full_name, customer\.phone/);
});

test('customer dashboard notification endpoints only expose the signed-in customer notifications', () => {
  const route = read('server/src/routes/customer.js');
  assert.match(route, /router\.use\(allowRoles\('customer'\)\)/);
  assert.match(route, /WHERE user_id=\$1 AND channel='in_app'/);
  assert.match(route, /WHERE id=\$1 AND user_id=\$2 AND channel='in_app'/);
});

test('booking client redirects unauthenticated customers to signup and uses saved profile gender', () => {
  const js = read('client/js/app.js');
  assert.match(js, /window\.location\.assign\('\/customer\.html\?next=booking'\)/);
  assert.match(js, /user\.gender !== gender/);
  assert.match(js, /startBooking/);
});
