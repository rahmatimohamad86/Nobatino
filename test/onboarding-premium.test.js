const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('platform owner can provision a dedicated salon manager account securely', () => {
  const route = read('server/src/routes/subscriptions.js');
  const start = route.indexOf("router.post('/owner/salon-managers'");
  const end = route.indexOf("router.get('/owner/users'", start);
  assert.ok(start >= 0 && end > start, 'owner salon-manager provisioning endpoint must exist');
  const block = route.slice(start, end);
  assert.match(block, /allowRoles\('owner'\)/);
  assert.match(block, /bcrypt\.hash\(body\.password,\s*12\)/);
  assert.match(block, /role, is_active/);
  assert.match(block, /'salon_manager'/);
  assert.match(block, /audit_logs/);
  assert.match(block, /BEGIN/);
  assert.match(block, /COMMIT/);
});

test('salon manager registers salon and primary branch, and membership is persisted', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons'");
  const end = route.indexOf("router.patch('/salons/:salonId'", start);
  assert.ok(start >= 0 && end > start);
  const block = route.slice(start, end);
  assert.match(block, /INSERT INTO salons/);
  assert.match(block, /INSERT INTO branches/);
  assert.match(block, /salon_manager_memberships/);
  assert.match(block, /isPublished/);
  assert.match(block, /visibility/);
});

test('manager can import service catalog, assign providers and publish salon', () => {
  const manager = read('client/js/manager.js');
  const route = read('server/src/routes/salon-management.js');
  for (const phrase of ['کاتالوگ خدمات پیشنهادی', 'آرایشگرها را متصل کن', 'انتشار سالن']) {
    assert.ok(manager.includes(phrase), `manager workflow must mention ${phrase}`);
  }
  assert.match(route, /service-catalog\/import/);
  assert.match(route, /employees\/[^ ]*\/services/);
  assert.match(route, /\/publication/);
});

test('owner and role dashboards share the final premium visual layer', () => {
  const pages = ['client/index.html', 'client/customer.html', 'client/manager.html', 'client/barber.html', 'client/owner-subscriptions.html'];
  for (const page of pages) assert.match(read(page), /dashboard-ultimate\.css\?v=2\.32\.0/);
  const css = read('client/css/dashboard-ultimate.css');
  for (const selector of ['.customer-welcome', '.manager-welcome', '.owner-head', '.manager-panel', '.barber-panel', '.owner-provision-card']) {
    assert.ok(css.includes(selector), `premium dashboard styling should include ${selector}`);
  }
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /prefers-reduced-motion/);
});

test('salon membership is honored consistently when editing or activating a salon', () => {
  const route = read('server/src/routes/salon-management.js');
  const editStart = route.indexOf("router.patch('/salons/:salonId'");
  const editEnd = route.indexOf("router.patch('/salons/:salonId/status'", editStart);
  const editBlock = route.slice(editStart, editEnd);
  assert.match(editBlock, /salon_manager_memberships/);
  const statusStart = editEnd;
  const statusEnd = route.indexOf("router.patch('/salons/:salonId/publication'", statusStart);
  const statusBlock = route.slice(statusStart, statusEnd);
  assert.match(statusBlock, /salon_manager_memberships/);
});
