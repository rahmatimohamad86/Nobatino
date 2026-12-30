const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('salon schema stores publication, service categories and suggested estimate ranges', () => {
  const sql = read('server/database/schema.sql');
  assert.match(sql, /is_published BOOLEAN NOT NULL DEFAULT TRUE/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS service_categories/);
  assert.match(sql, /suggested_price_min_toman BIGINT NOT NULL DEFAULT 0/);
  assert.match(sql, /suggested_price_max_toman BIGINT NOT NULL DEFAULT 0/);
  assert.match(sql, /default_duration_minutes INTEGER NOT NULL DEFAULT 30/);
  assert.match(sql, /ALTER TABLE services ADD COLUMN IF NOT EXISTS suggested_price_min_toman/);
  assert.match(sql, /price_mode VARCHAR\(20\) NOT NULL DEFAULT 'fixed'/);
  assert.match(sql, /price_confirmation_status VARCHAR\(24\)/);
});

test('manager can publish or hide only a salon it manages', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.patch('/salons/:salonId/publication'");
  const end = route.indexOf("router.get('/salons/:salonId/branches'", start);
  const block = route.slice(start, end);
  assert.match(block, /await ownedSalon\(salonId, req.user.id\)/);
  assert.match(block, /UPDATE salons SET is_published/);
});

test('manager creates services with default duration while barber controls price', () => {
  const route = read('server/src/routes/salon-management.js');
  assert.match(route, /defaultDurationMinutes: z\.number\(\)\.int\(\)\.min\(5\)/);
  assert.match(route, /INSERT INTO services .*base_price_toman,[\s\S]*suggested_price_min_toman[\s\S]*default_duration_minutes/s);
  assert.match(route, /suggestedPriceMinToman/);
  assert.match(route, /suggestedPriceMaxToman/);
});

test('new barber service assignments inherit suggested ranges and preserve existing custom prices', () => {
  const route = read('server/src/routes/salon-management.js');
  assert.match(route, /SELECT \$1, s\.id,/);
  assert.match(route, /suggested_price_min_toman/);
  assert.match(route, /suggested_price_max_toman/);
  assert.match(route, /'approximate'/);
  assert.match(route, /DO UPDATE SET duration_minutes = EXCLUDED\.duration_minutes/);
  assert.doesNotMatch(route.slice(route.indexOf('DO UPDATE SET duration_minutes'), route.indexOf('DO UPDATE SET duration_minutes') + 160), /price_toman\s*=/);
});

test('public customer catalogue exposes published salon services and barber-specific pricing modes', () => {
  const route = read('server/src/routes/public.js');
  assert.match(route, /s\.is_published = TRUE/);
  assert.match(route, /es\.price_toman/);
  assert.match(route, /es\.price_max_toman/);
  assert.match(route, /es\.price_mode/);
  assert.match(route, /LEFT JOIN employee_services es/);
  assert.match(route, /isBookable: Number\(row\.provider_count\) > 0/);
});

test('customer service cards clearly label approximate prices and services without providers', () => {
  const js = read('client/js/app.js');
  assert.match(js, /قیمت‌ها تقریبی هستند/);
  assert.match(js, /قیمت پس از مشاوره/);
  assert.match(js, /const assigned = Number\(service\.providerCount \|\| 0\) > 0/);
  assert.match(js, /assigned \? '' : 'disabled'/);
  assert.match(js, /بازه قیمت به آرایشگر انتخابی بستگی دارد/);
  assert.match(js, /priceMode === 'approximate'/);
});
