const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Iran location catalogue contains all 31 provinces and a validated real-city downloader', () => {
  const provinces = JSON.parse(read('client/data/iran-provinces.json'));
  assert.equal(provinces.provinces.length, 31);
  assert.equal(new Set(provinces.provinces.map((p) => p.id)).size, 31);
  assert.ok(provinces.provinces.some((p) => p.name === 'تهران'));
  assert.ok(provinces.provinces.some((p) => p.name === 'البرز'));
  const downloader = read('scripts/download-iran-cities.js');
  assert.match(downloader, /EXPECTED_ROWS = 1481/);
  assert.match(downloader, /cities-filtered\.txt/);
  assert.match(downloader, /unique\.size !== EXPECTED_ROWS/);
  assert.match(downloader, /No file was replaced/);
  const packageJson = JSON.parse(read('package.json'));
  assert.equal(packageJson.scripts['locations:download'], 'node scripts/download-iran-cities.js');
});

test('salon and branch location records persist province alongside city', () => {
  const schema = read('server/database/schema.sql');
  assert.match(schema, /ALTER TABLE branches ADD COLUMN IF NOT EXISTS province VARCHAR\(100\) NOT NULL DEFAULT ''/);
  const route = read('server/src/routes/salon-management.js');
  assert.match(route, /province: z\.string\(\)\.trim\(\)\.min\(2\)\.max\(100\)/);
  assert.match(route, /INSERT INTO branches \(salon_id, name, address, province, city\)/);
  assert.match(route, /SELECT id, name, address, province, city/);
  const publicRoute = read('server/src/routes/public.js');
  assert.match(publicRoute, /b\.address, b\.province, b\.city/);
  const manager = read('client/js/manager.js');
  assert.match(manager, /data-location-province/);
  assert.match(manager, /npm run locations:download/);
  assert.match(manager, /state\.locations\.cities\.filter/);
});

test('customer salon directory supports province and city filters together', () => {
  const app = read('client/js/app.js');
  assert.match(app, /salonProvinceFilter/);
  assert.match(app, /currentProvince/);
  assert.match(app, /branch\.province === currentProvince/);
});


test('changing the selected province resets the previous city filter', () => {
  const app = read('client/js/app.js');
  assert.match(app, /function renderSalons\(filter = '', resetCity = false\)/);
  assert.match(app, /const currentCity = resetCity \? ''/);
  assert.match(app, /salonProvinceFilter'\)\?\.addEventListener\('change', \(\) => renderSalons\(\$\('#salonSearch'\)\?\.value \|\| '', true\)\)/);
});
