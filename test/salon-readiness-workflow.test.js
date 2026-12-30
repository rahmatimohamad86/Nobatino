const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('new salons start private and are only published after setup', () => {
  const route = read('server/src/routes/salon-management.js');
  const schema = route.slice(route.indexOf('const salonSchema'), route.indexOf('const branchSchema'));
  assert.match(schema, /isPublished: z\.boolean\(\)\.optional\(\)\.default\(false\)/);
  const manager = read('client/js/manager.js');
  assert.match(manager, /name="isPublished"/);
  assert.match(manager, /پس از تکمیل خدمات و تعرفه‌ها/);
});

test('manager readiness endpoint checks active branch, services, employee schedule and priced assignments', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.get('/salons/:salonId/readiness'");
  const end = route.indexOf("router.get('/salons'", start);
  const block = route.slice(start, end);
  for (const token of ['active_branches', 'active_services', 'active_employees', 'bookable_services', 'working_hours', 'checks', 'canPublish', 'blockers']) {
    assert.ok(block.includes(token), `readiness endpoint must include ${token}`);
  }
});

test('server refuses publication until salon has an active branch, active service and a scheduled priced barber', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.patch('/salons/:salonId/publication'");
  const end = route.indexOf("router.get('/salons/:salonId/branches'", start);
  const block = route.slice(start, end);
  assert.match(block, /if \(isPublished\)/);
  assert.match(block, /has_branch/);
  assert.match(block, /has_service/);
  assert.match(block, /has_bookable_service/);
  assert.match(block, /SALON_NOT_READY/);
});

test('manager dashboard presents a setup checklist and deep links to branches, services and employees', () => {
  const manager = read('client/js/manager.js');
  assert.match(manager, /management\/salons\/\$\{state\.salon\.id\}\/readiness/);
  assert.match(manager, /SALON LAUNCH CHECKLIST/);
  assert.match(manager, /data-jump="branches"/);
  assert.match(manager, /data-jump="services"/);
  assert.match(manager, /data-jump="employees"/);
  assert.match(manager, /readiness\.canPublish/);
});

test('booking-flow diagnostic is available as a project command and does not print credentials', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts['diagnose:booking'], 'node scripts/diagnose-booking-flow.js');
  const script = read('scripts/diagnose-booking-flow.js');
  assert.match(script, /FROM salons s/);
  assert.match(script, /bookable_services/);
  assert.match(script, /فهرست عمومی مشتریان/);
  assert.doesNotMatch(script, /DATABASE_URL|PGPASSWORD|password/i);
});

test('connecting an existing barber account creates starter working hours without overwriting custom days', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons/:salonId/employees'");
  const end = route.indexOf("router.patch('/salons/:salonId/employees/:employeeId'", start);
  const block = route.slice(start, end);
  assert.match(block, /INSERT INTO working_hours/);
  assert.match(block, /ON CONFLICT \(employee_id, day_of_week\) DO NOTHING/);
  assert.match(block, /defaultScheduleCreated: true/);
});

test('retrying salon registration does not silently unpublish an already published salon', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons'");
  const end = route.indexOf("router.patch('/salons/:salonId'", start);
  const block = route.slice(start, end);
  assert.match(block, /is_published = salons\.is_published/);
});
