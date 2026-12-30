const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('booking confirmation lets the customer distinguish self booking from a recipient booking', () => {
  const app = read('client/js/app.js');
  assert.match(app, /id="bookingForOther"/);
  assert.match(app, /نام و نام خانوادگی نوبت‌گیرنده/);
  assert.match(app, /شماره تماس نوبت‌گیرنده/);
  assert.match(app, /bookForOther:\s*Boolean\(state\.customer\.forOther\)/);
});

test('self booking uses the signed-in profile while a recipient booking is not linked to the account', () => {
  const route = read('server/src/routes/appointments.js');
  assert.match(route, /req\.user\?\.role === 'customer' && !data\.bookForOther/);
  assert.match(route, /SELECT id, full_name, phone\s+FROM users/);
  assert.match(route, /customerAccountLinked:\s*Boolean\(customerUserId\)/);
  assert.match(route, /bookingCustomerName = account\.rows\[0\]\.full_name/);
  assert.match(route, /bookingCustomerPhone = account\.rows\[0\]\.phone/);
  assert.match(route, /normalizePhone\(bookingCustomerPhone\)/);
});

test('booking receipt includes the actual recipient identity and contact number', () => {
  const app = read('client/js/app.js');
  assert.match(app, /نوبت‌گیرنده:/);
  assert.match(app, /شماره تماس:/);
});

test('ice-blue and coffee glass theme is loaded for the booking and role dashboards', () => {
  for (const file of [
    'client/index.html',
    'client/customer.html',
    'client/manager.html',
    'client/barber.html',
    'client/owner-subscriptions.html'
  ]) {
    assert.match(read(file), /ice-brown-glass-2\.36\.css\?v=2\.36\.0/);
  }
  assert.match(read('client/sw.js'), /nobatino-shell-v20/);
});
