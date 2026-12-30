const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('manager-created salons receive an explicit manager membership', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons'");
  const end = route.indexOf("router.patch('/salons/:salonId'", start);
  const block = route.slice(start, end);
  assert.match(block, /req\.user\.role === 'salon_manager'/);
  assert.match(block, /INSERT INTO salon_manager_memberships/);
  assert.match(block, /ON CONFLICT \(salon_id, manager_user_id\) DO NOTHING/);
});

test('salon and primary branch registration can be safely retried', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons'");
  const end = route.indexOf("router.patch('/salons/:salonId'", start);
  const block = route.slice(start, end);
  assert.match(block, /ON CONFLICT \(owner_user_id, name, gender\) DO UPDATE/);
  assert.match(block, /ON CONFLICT \(salon_id, name\) DO UPDATE/);
  assert.match(block, /await client\.query\('COMMIT'\)/);
  assert.match(block, /await client\.query\('ROLLBACK'\)/);
});

test('salon registration response exposes whether its active branch is public', () => {
  const route = read('server/src/routes/salon-management.js');
  assert.match(route, /visibility:\s*\{/);
  assert.match(route, /isPublic:\s*Boolean\(salon\.is_active && salon\.is_published && branch\.is_active\)/);
});

test('manager dashboard shows structured API validation errors', () => {
  const js = read('client/js/manager.js');
  assert.match(js, /data\?\.error\?\.message/);
  assert.match(js, /data\?\.error\?\.details/);
});

test('public salon catalogue only lists active salons with active branches', () => {
  const route = read('server/src/routes/public.js');
  const start = route.indexOf("router.get('/salons'");
  const end = route.indexOf("router.get('/salons/:salonId'", start);
  const block = route.slice(start, end);
  assert.match(block, /s\.is_active = TRUE/);
  assert.match(block, /b\.is_active = TRUE/);
});
