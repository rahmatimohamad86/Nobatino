const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('database supports fixed, approximate and consultation pricing with valid ranges', () => {
  const schema = read('server/database/schema.sql');
  assert.match(schema, /price_max_toman BIGINT/);
  assert.match(schema, /price_mode VARCHAR\(20\) NOT NULL DEFAULT 'fixed'/);
  assert.match(schema, /price_mode = 'fixed' AND price_toman > 0 AND price_max_toman = price_toman/);
  assert.match(schema, /price_mode = 'approximate' AND price_toman > 0 AND price_max_toman >= price_toman/);
  assert.match(schema, /price_mode = 'consultation' AND price_toman = 0 AND price_max_toman IS NULL/);
});

test('barber API validates all three pricing modes and prevents invalid ranges', () => {
  const route = read('server/src/routes/barber.js');
  assert.match(route, /priceMode: z\.enum\(\['fixed', 'approximate', 'consultation'\]\)/);
  assert.match(route, /value\.priceMode === 'fixed'/);
  assert.match(route, /value\.priceMode === 'approximate'/);
  assert.match(route, /value\.priceMode === 'consultation'/);
  assert.match(route, /price_max_toman = \$2, price_mode = \$3/);
});

test('barber UI lets the professional edit a fixed price, estimate range or consultation mode', () => {
  const ui = read('client/js/barber.js');
  assert.match(ui, /<option value="fixed"/);
  assert.match(ui, /<option value="approximate"/);
  assert.match(ui, /<option value="consultation"/);
  assert.match(ui, /قیمت‌ها تقریبی هستند/);
  assert.match(ui, /مبلغ نهایی را پیش از شروع خدمت به مشتری اعلام و تأیید بگیر/);
});

test('customer booking cards clearly disclose approximate and provider-dependent prices', () => {
  const ui = read('client/js/app.js');
  assert.match(ui, /قیمت‌ها تقریبی هستند/);
  assert.match(ui, /بازه قیمت به آرایشگر انتخابی بستگی دارد/);
  assert.match(ui, /مبلغ نهایی را پیش از شروع خدمت اعلام می‌کند و باید آن را تأیید کنید/);
  assert.match(ui, /priceMode === 'approximate'/);
});

test('unreviewed catalogue estimates are copied as approximate starting prices when assigned to a barber', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.put('/salons/:salonId/employees/:employeeId/services'");
  const end = route.indexOf("router.get('/salons/:salonId/employees/:employeeId/working-hours'", start);
  const block = route.slice(start, end);
  assert.match(block, /suggested_price_min_toman/);
  assert.match(block, /suggested_price_max_toman/);
  assert.match(block, /THEN 'approximate' ELSE 'consultation' END/);
  assert.match(block, /DO UPDATE SET duration_minutes = EXCLUDED\.duration_minutes/);
  assert.match(block, /if \(item\.priceMode\)/);
  assert.match(block, /price_toman=EXCLUDED\.price_toman/);
  assert.match(block, /else \{/);
});

test('customer API distinguishes approximate, fixed, consultation and provider-dependent prices', () => {
  const route = read('server/src/routes/public.js');
  assert.match(route, /THEN 'consultation'/);
  assert.match(route, /THEN 'fixed'/);
  assert.match(route, /THEN 'approximate'/);
  assert.match(route, /ELSE 'provider_range'/);
  assert.match(route, /active_branch\.is_active = TRUE/);
});

test('final price quote requires customer approval before completion or payment', () => {
  const barberRoute = read('server/src/routes/barber.js');
  const appointmentRoute = read('server/src/routes/appointments.js');
  assert.match(barberRoute, /price_confirmation_status='awaiting_customer'/);
  assert.match(barberRoute, /مبلغ نهایی نوبت آماده تأیید است/);
  assert.match(appointmentRoute, /price-decision/);
  assert.match(appointmentRoute, /price_confirmation_status='confirmed'/);
  assert.match(appointmentRoute, /price_confirmation_status='rejected'/);
});

test('catalog includes requested female services and core male barber services', () => {
  const catalog = read('server/src/data/service-catalog.js');
  for (const term of ['اصلاح سر ساده', 'اصلاح سر و سایه‌دار', 'اصلاح با تیغ آرایشگری', 'ماسک صورت', 'شینیون ساده', 'اکستنشن مو', 'آمبره', 'سامبره', 'بالیاژ', 'کاشت ناخن', 'ترمیم کاشت ناخن', 'ریموو مژه', 'اپیلاسیون بدن', 'میکاپ مجلسی', 'میکروبلیدینگ ابرو', 'شیدینگ لب', 'خط چشم دائم', 'بن‌مژه دائم']) {
    assert.ok(catalog.includes(term), `missing catalog entry: ${term}`);
  }
  assert.match(catalog, /Illustrative starting ranges in toman/);
});
