const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('manager can archive a salon without physically deleting its history', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.delete('/salons/:salonId'");
  const end = route.indexOf("router.patch('/salons/:salonId/publication'", start);
  const block = route.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /requireSalonOwner\(salonId, req\.user\.id\)/);
  assert.match(block, /is_active = FALSE, is_published = FALSE/);
  assert.match(block, /salon\.archived/);
  assert.doesNotMatch(block, /DELETE FROM salons/i);
});

test('manager can edit, reactivate or archive a branch while preserving appointment references', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.delete('/salons/:salonId/branches/:branchId'");
  const end = route.indexOf('const employeeSchema', start);
  const block = route.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /ownedSalon\(salonId, req\.user\.id\)/);
  assert.match(block, /UPDATE branches SET is_active = FALSE/);
  assert.doesNotMatch(block, /DELETE FROM branches/i);
});

test('manager can create, edit, activate, deactivate and archive salon services', () => {
  const route = read('server/src/routes/salon-management.js');
  const js = read('client/js/manager.js');
  assert.match(route, /router\.post\('\/salons\/:salonId\/services'/);
  assert.match(route, /router\.patch\('\/salons\/:salonId\/services\/:serviceId'/);
  assert.match(route, /router\.patch\('\/salons\/:salonId\/services\/:serviceId\/status'/);
  const start = route.indexOf("router.delete('/salons/:salonId/services/:serviceId'");
  const end = route.indexOf('const appointmentStatuses', start);
  const block = route.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /UPDATE services SET is_active = FALSE/);
  assert.match(block, /UPDATE employee_services SET is_active = FALSE/);
  assert.doesNotMatch(block, /DELETE FROM services/i);
  assert.match(js, /data-service-edit/);
  assert.match(js, /data-service-delete/);
  assert.match(js, /data-service-status/);
});

test('manager can remove one barber price without removing the service assignment', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.delete('/salons/:salonId/employees/:employeeId/services/:serviceId/price'");
  const end = route.indexOf("router.get('/salons/:salonId/employees/:employeeId/services'", start);
  const block = route.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /ownedEmployee\(salonId, employeeId, req\.user\.id\)/);
  assert.match(block, /price_toman = 0, price_max_toman = NULL/);
  assert.match(block, /price_mode = 'consultation'/);
  assert.doesNotMatch(block, /is_active = FALSE/);
  assert.match(read('client/js/manager.js'), /data-clear-manager-price/);
});

test('barber can edit and clear only their own assigned service price', () => {
  const route = read('server/src/routes/barber.js');
  const ui = read('client/js/barber.js');
  assert.match(route, /router\.patch\('\/services\/:serviceId\/price'/);
  const start = route.indexOf("router.delete('/services/:serviceId/price'");
  const end = route.indexOf("router.get('/appointments'", start);
  const block = route.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /getEmployeeForUser\(req\.user\.id\)/);
  assert.match(block, /employee_id = \$1 AND service_id = \$2/);
  assert.match(block, /price_mode = 'consultation'/);
  assert.match(ui, /data-clear-barber-price/);
});

test('customer salon directory lists only published salons with active branches and at least one active barber service', () => {
  const route = read('server/src/routes/public.js');
  const start = route.indexOf("router.get('/salons'");
  const end = route.indexOf("router.get('/salons/:salonId'", start);
  const block = route.slice(start, end);
  assert.match(block, /s\.is_active = TRUE AND s\.is_published = TRUE AND b\.is_active = TRUE/);
  assert.match(block, /EXISTS \([\s\S]*FROM employees ready_employee/);
  assert.match(block, /JOIN employee_services ready_assignment[\s\S]*ready_assignment\.is_active = TRUE/);
  assert.match(block, /JOIN services ready_service[\s\S]*ready_service\.is_active = TRUE/);
});

test('customer booking progression is salon and branch, then services, then barber, then time and submit', () => {
  const js = read('client/js/app.js');
  assert.match(js, /1: \['انتخاب سالن'/);
  assert.match(js, /2: \['انتخاب خدمات'/);
  assert.match(js, /3: \['انتخاب آرایشگر'/);
  assert.match(js, /4: \['انتخاب زمان'/);
  assert.match(js, /if \(step === 1\) renderSalons\(\)/);
  assert.match(js, /if \(step === 2\) renderServices\(\)/);
  assert.match(js, /if \(step === 3\) renderEmployees\(\)/);
});
