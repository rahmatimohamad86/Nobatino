const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('salon managers and platform owners can register a salon', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons'");
  const end = route.indexOf("router.patch('/salons/:salonId'", start);
  assert.ok(start >= 0 && end > start, 'salon creation route must exist');
  const block = route.slice(start, end);
  assert.match(block, /\['owner',\s*'salon_manager'\]\.includes\(req\.user\.role\)/);
  assert.doesNotMatch(block, /req\.user\.role\s*!==\s*'owner'/);
});

test('salon registration requires and creates a primary branch in the same transaction', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons'");
  const end = route.indexOf("router.patch('/salons/:salonId'", start);
  const block = route.slice(start, end);
  for (const field of ['branchName', 'city', 'address']) assert.match(block, new RegExp(field));
  assert.match(block, /await client\.query\('BEGIN'\)/);
  assert.match(block, /INSERT INTO salons/);
  assert.match(block, /INSERT INTO branches/);
  assert.match(block, /await client\.query\('COMMIT'\)/);
  assert.match(block, /await client\.query\('ROLLBACK'\)/);
});

test('manager dashboard exposes salon registration for existing and first-time salon managers', () => {
  const html = read('client/manager.html');
  const js = read('client/js/manager.js');
  assert.match(html, /id="registerSalonButton"/);
  assert.match(js, /\['owner','salon_manager'\]\.includes\(state\.user\?\.role\)/);
  assert.match(js, /ثبت سالن و شعبه اصلی/);
  assert.match(js, /name="branchName"/);
  assert.match(js, /name="city"/);
  assert.match(js, /name="address"/);
  assert.match(js, /loadSalons\(result\.salon\.id\)/);
});
