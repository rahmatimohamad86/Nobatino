const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('salon managers are explicitly linked to a salon in the database schema', () => {
  const schema = read('server/database/schema.sql');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS salon_manager_memberships/);
  assert.match(schema, /PRIMARY KEY\s*\(salon_id,\s*manager_user_id\)/);
});

test('demo seed links the sample manager to the sample male salon', () => {
  const seed = read('server/database/seed.js');
  assert.match(seed, /INSERT INTO salon_manager_memberships\s*\(salon_id, manager_user_id, created_by\)/);
  assert.match(seed, /\[maleSalonId, maleManagerId, ownerId\]/);
});

test('manager salon listing and tenant access check membership instead of trusting a salon id', () => {
  const route = read('server/src/routes/salon-management.js');
  assert.match(route, /salon_manager_memberships sm/);
  assert.match(route, /sm\.manager_user_id = \$2/);
  assert.match(route, /sm\.manager_user_id = \$1/);
});

test('manager dashboard exposes appointment and customer operations', () => {
  const html = read('client/manager.html');
  const js = read('client/js/manager.js');
  const route = read('server/src/routes/salon-management.js');
  assert.match(html, /data-tab="appointments"/);
  assert.match(html, /data-tab="customers"/);
  assert.match(js, /\/management\/salons\/\$\{state\.salon\.id\}\/appointments/);
  assert.match(js, /\/management\/salons\/\$\{state\.salon\.id\}\/customers/);
  assert.match(route, /router\.post\('\/salons\/:salonId\/appointments\/:appointmentId\/decision'/);
  assert.match(route, /router\.get\('\/salons\/:salonId\/customers\/:phone\/history'/);
});


test('manager assigns service with suggested estimate but cannot overwrite barber-customized pricing', () => {
  const route = read('server/src/routes/salon-management.js');
  const assignment = route.slice(route.indexOf("router.put('/salons/:salonId/employees/:employeeId/services'"), route.indexOf("router.get('/salons/:salonId/employees/:employeeId/working-hours'"));
  assert.match(assignment, /CASE WHEN s\.suggested_price_min_toman > 0 THEN s\.suggested_price_min_toman ELSE 0 END/);
  assert.match(assignment, /CASE WHEN s\.suggested_price_min_toman > 0 THEN s\.suggested_price_max_toman ELSE NULL END/);
  assert.match(assignment, /CASE WHEN s\.suggested_price_min_toman > 0 THEN 'approximate' ELSE 'consultation' END/);
  assert.match(assignment, /DO UPDATE SET duration_minutes = EXCLUDED\.duration_minutes/);
  assert.match(assignment, /UPDATE employee_services es SET is_active=FALSE/);
  assert.doesNotMatch(assignment, /priceToman/);
});

test('public catalogue and availability reject services without a barber price', () => {
  const publicRoutes = read('server/src/routes/public.js');
  const availability = read('server/src/services/availability.js');
  assert.match(publicRoutes, /es\.price_mode/);
  assert.match(publicRoutes, /es\.price_toman/);
  assert.match(availability, /es\.price_max_toman/);
  assert.match(availability, /es\.price_mode/);
  const barberRoute = read('server/src/routes/barber.js');
  assert.match(barberRoute, /priceMode: z\.enum\(\['fixed', 'approximate', 'consultation'\]\)/);
});

test('manager UI makes service assignment and price ownership explicit', () => {
  const managerJs = read('client/js/manager.js');
  const barberJs = read('client/js/barber.js');
  assert.match(managerJs, /تخصیص خدمات و مدت انجام/);
  assert.match(managerJs, /data-manager-price-mode/);
  assert.match(managerJs, /مدیر سالن و آرایشگر هر دو می‌توانند تعرفه اختصاصی/);
  assert.match(barberJs, /قیمت ثابت/);
  assert.match(barberJs, /بازه قیمت تقریبی/);
  assert.match(barberJs, /پس از مشاوره/);
});


test('owner and salon manager can open employee access control only for a salon they own or are assigned to', () => {
  const route = read('server/src/routes/access-control.js');
  assert.match(route, /allowRoles\('owner', 'salon_manager'\)/);
  assert.match(route, /owner_user_id=\$2 OR EXISTS/);
  assert.match(route, /salon_manager_memberships sm/);
});
