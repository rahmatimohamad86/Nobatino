const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('salon manager can create a barber login and attach it to an active branch in one transaction', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons/:salonId/barber-accounts'");
  const end = route.indexOf("router.get('/salons/:salonId/employees'", start);
  assert.ok(start >= 0 && end > start);
  const block = route.slice(start, end);
  for (const marker of ['ownedSalon(salonId, req.user.id)', "'barber'", 'bcrypt.hash', 'INSERT INTO employees', 'working_hours', 'COMMIT', 'ROLLBACK']) assert.ok(block.includes(marker), marker);
  assert.match(block, /salon_user_branch_access/);
  assert.match(block, /BARBER_ACCOUNT_EXISTS/);
});

test('manager can set each assigned barber service fixed, approximate, or consultation pricing', () => {
  const route = read('server/src/routes/salon-management.js');
  assert.match(route, /priceMode: z\.enum\(\['fixed', 'approximate', 'consultation'\]\)\.optional\(\)/);
  assert.match(route, /employee_services[\s\S]*price_mode=EXCLUDED\.price_mode/);
  assert.match(route, /employee_service\.price_updated|employee\.services_updated/);
});

test('manager can save editable suggested prices on custom salon services', () => {
  const route = read('server/src/routes/salon-management.js');
  const js = read('client/js/manager.js');
  assert.match(route, /suggestedPriceMinToman: z\.number\(\)\.int\(\)/);
  assert.match(route, /suggested_price_min_toman, suggested_price_max_toman, default_duration_minutes/);
  assert.match(js, /name="suggestedPriceMinToman"/);
  assert.match(js, /name="suggestedPriceMaxToman"/);
});

test('manager can create barber accounts and edit salon and branch details in the dashboard', () => {
  const js = read('client/js/manager.js');
  assert.match(js, /id="createBarberAccount"/);
  assert.match(js, /\/barber-accounts/);
  assert.match(js, /salonProfileForm/);
  assert.match(js, /data-branch-edit/);
});

test('barber dashboard loads its own salon and branch profile details', () => {
  const route = read('server/src/routes/barber.js');
  const ui = read('client/js/barber.js');
  assert.match(route, /branch_name/);
  assert.match(route, /branch_province/);
  assert.match(route, /salon_phone/);
  assert.match(ui, /MY SALON & BRANCH/);
  assert.match(ui, /branchName/);
});

test('customer service catalogue stays tied to published salon, active branch, assigned barber and price mode', () => {
  const route = read('server/src/routes/public.js');
  assert.match(route, /s\.is_published = TRUE/);
  assert.match(route, /b\.is_active = TRUE/);
  assert.match(route, /e\.branch_id = \$2/);
  assert.match(route, /price_mode/);
  assert.match(route, /provider_count/);
});


test('new barber account accepts a blank optional display name and falls back to full name', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons/:salonId/barber-accounts'");
  const end = route.indexOf("router.get('/salons/:salonId/employees'", start);
  const block = route.slice(start, end);
  assert.match(block, /displayName: z\.string\(\)\.trim\(\)\.min\(2\)\.max\(120\)\.optional\(\)\.or\(z\.literal\(''\)\)/);
  assert.match(block, /body\.displayName \|\| body\.fullName/);
  assert.match(block, /BARBER_ACCOUNT_EXISTS/);
});
