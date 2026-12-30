const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('owner analytics endpoint is protected and uses real database aggregates', () => {
  const route = read('server/src/routes/subscriptions.js');
  const start = route.indexOf("router.get('/owner/analytics'");
  const end = route.indexOf("router.get('/owner/salons'", start);
  assert.ok(start >= 0 && end > start);
  const block = route.slice(start, end);
  assert.match(block, /allowRoles\('owner'\)/);
  for (const table of ['users', 'branches', 'appointments', 'subscription_payments', 'audit_logs', 'subscriptions']) {
    assert.ok(block.includes(table), `analytics endpoint should query ${table}`);
  }
  assert.match(block, /Asia\/Tehran/);
  assert.match(block, /monthlyRevenue/);
});

test('owner dashboard is designed as a premium responsive control center', () => {
  const html = read('client/owner-subscriptions.html');
  const css = read('client/css/owner-dashboard-premium.css');
  const js = read('client/js/owner-subscriptions.js');
  assert.match(html, /owner-dashboard-premium\.css\?v=2\.32\.0/);
  assert.match(html, /مرکز فرماندهی/);
  assert.match(html, /data-tab="overview"/);
  assert.match(css, /\.owner-hero/);
  assert.match(css, /\.owner-kpi-grid/);
  assert.match(css, /\.owner-chart/);
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /prefers-reduced-motion/);
  for (const token of ['owner/analytics', 'روند درآمد اشتراک', 'آخرین فعالیت‌های سامانه', 'پراکندگی سالن‌ها']) {
    assert.ok(js.includes(token), `owner overview should include ${token}`);
  }
});
