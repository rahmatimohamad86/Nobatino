const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { SERVICE_CATALOG } = require('../server/src/data/service-catalog');

test('complete gender-separated service catalog contains all listed starter services', () => {
  const male = SERVICE_CATALOG.male.flatMap((category) => category.services.map((service) => service[0]));
  const female = SERVICE_CATALOG.female.flatMap((category) => category.services.map((service) => service[0]));
  assert.equal(male.length, 31);
  assert.equal(female.length, 46);
  for (const name of ['اصلاح سر ساده', 'اصلاح سر و سایه‌دار', 'فید صفر (Skin Fade)', 'اصلاح ریش با تیغ', 'جوگندمی کردن مو', 'ماسک صورت', 'بافت حرفه‌ای مو', 'ماساژ سر', 'اصلاح با تیغ آرایشگری']) assert.ok(male.includes(name), `male catalog missing ${name}`);
  for (const name of ['کوتاهی مو', 'شینیون مجلسی', 'اکستنشن مو', 'آمبره', 'سامبره', 'بالیاژ', 'کاشت ناخن', 'ترمیم کاشت ناخن', 'ریموو کاشت ناخن', 'کاشت و اکستنشن مژه', 'ترمیم مژه', 'ریموو مژه', 'اپیلاسیون بدن', 'میکاپ مجلسی', 'میکروبلیدینگ ابرو', 'فیبروز ابرو', 'شیدینگ لب', 'خط چشم دائم', 'بن‌مژه دائم']) assert.ok(female.includes(name), `female catalog missing ${name}`);
});

test('new salon registration automatically imports the matching gender catalogue', () => {
  const route = read('server/src/routes/salon-management.js');
  const start = route.indexOf("router.post('/salons'");
  const end = route.indexOf("router.patch('/salons/:salonId'", start);
  const registration = route.slice(start, end);
  assert.match(registration, /ensureSalonServiceCatalog\(client, salon\.id, salon\.gender\)/);
  assert.match(registration, /assignCatalogToSoleActiveEmployee\(client, salon\.id\)/);
});

test('first and only active barber receives suggested approximate prices without overwriting custom assignments', () => {
  const helper = read('server/src/services/salon-catalog.js');
  assert.match(helper, /employees\.rowCount !== 1/);
  assert.match(helper, /'approximate'/);
  assert.match(helper, /ON CONFLICT \(employee_id, service_id\) DO NOTHING/);
  assert.match(helper, /requiresManualAssignment/);
});

test('existing salons can be safely populated without re-seeding demo accounts', () => {
  const script = read('scripts/populate-salon-catalogs.js');
  assert.match(script, /SELECT id, name, gender FROM salons WHERE is_active = TRUE/);
  assert.match(script, /ensureSalonServiceCatalog/);
  assert.match(script, /assignCatalogToSoleActiveEmployee/);
  assert.doesNotMatch(script, /bcrypt|upsertUser|DELETE FROM users|db:seed/);
});

test('manager can bulk-select all services for a barber and use suggested estimate ranges', () => {
  const manager = read('client/js/manager.js');
  assert.match(manager, /selectAllEmployeeServices/);
  assert.match(manager, /انتخاب همه خدمات فعال سالن/);
  assert.match(manager, /suggestedPriceMinToman/);
  assert.match(manager, /priceMode/);
});

test('customer service step renders the full catalogue with search, category filter and assignment status', () => {
  const app = read('client/js/app.js');
  assert.match(app, /state\.services\.length/);
  assert.match(app, /serviceSearch/);
  assert.match(app, /serviceCategoryFilter/);
  assert.match(app, /در انتظار اختصاص به آرایشگر/);
  assert.match(app, /قیمت‌ها تقریبی هستند/);
});
