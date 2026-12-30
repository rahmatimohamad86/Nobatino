const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('published active salons appear in the customer directory before booking setup is complete', () => {
  const route = read('server/src/routes/public.js');
  const start = route.indexOf("router.get('/salons'");
  const end = route.indexOf("router.get('/salons/:salonId'", start);
  const block = route.slice(start, end);
  assert.match(block, /s\.is_active = TRUE AND s\.is_published = TRUE AND b\.is_active = TRUE/);
  assert.match(block, /AS booking_ready/);
  assert.match(block, /AS active_service_count/);
  assert.match(block, /isBookingReady: Boolean\(row\.booking_ready\)/);
  assert.doesNotMatch(block, /WHERE[\s\S]*AND EXISTS\s*\([\s\S]*ready_employee/);
});

test('public salon detail no longer hides published salons without assigned employees', () => {
  const route = read('server/src/routes/public.js');
  const start = route.indexOf("router.get('/salons/:salonId'");
  const end = route.indexOf("router.get('/salons/:salonId/services'", start);
  const block = route.slice(start, end);
  assert.match(block, /s\.is_active = TRUE AND s\.is_published = TRUE AND b\.is_active = TRUE/);
  assert.doesNotMatch(block, /ready_employee/);
});

test('customer catalogue displays manager suggested ranges while keeping unassigned services non-bookable', () => {
  const route = read('server/src/routes/public.js');
  assert.match(route, /NULLIF\(s\.suggested_price_min_toman, 0\)/);
  assert.match(route, /NULLIF\(s\.suggested_price_max_toman, 0\)/);
  assert.match(route, /THEN 'approximate'/);
  assert.match(route, /isBookable: Number\(row\.provider_count\) > 0/);
});

test('customer salon directory loads national provinces and city data independently of existing salons', () => {
  const app = read('client/js/app.js');
  assert.match(app, /fetch\('\/data\/iran-provinces\.json'/);
  assert.match(app, /fetch\('\/data\/iran-cities\.json'/);
  assert.match(app, /state\.locations\.provinces\.map\(\(province\) => province\.name\)/);
  assert.match(app, /state\.locations\.cities\.filter\(\(city\) => city\.provinceId === selectedProvinceRecord\?\.id\)/);
  assert.match(app, /npm run locations:download/);
  assert.match(app, /ابتدا استان را انتخاب کن/);
});
