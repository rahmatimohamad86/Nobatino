const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('all role dashboards load the shared professional glass design layer last', () => {
  const pages = [
    ['client/customer.html', 'customer-page'],
    ['client/manager.html', 'manager-page'],
    ['client/barber.html', 'barber-page'],
    ['client/owner-subscriptions.html', 'owner-page'],
  ];
  for (const [file, bodyClass] of pages) {
    const html = read(file);
    assert.match(html, new RegExp(`class="[^"]*${bodyClass}[^"]*"`), `${file} must have a dashboard body scope`);
    assert.match(html, /\/css\/dashboard-pro\.css/, `${file} must load dashboard-pro.css`);
    assert.ok(html.indexOf('dashboard-pro.css') > html.indexOf('/css/app.css'), `${file} must load the shared dashboard layer after app.css`);
  }
});

test('professional dashboard stylesheet includes desktop, mobile and reduced-motion layouts', () => {
  const css = read('client/css/dashboard-pro.css');
  for (const selector of [
    '.customer-welcome', '.customer-dashboard-layout', '.customer-menu', '.customer-stats', '.profile-form',
    '.manager-welcome', '.manager-tabs', '.manager-panel', '.manager-grid',
    '.owner-head', '.owner-tabs', '.owner-grid', '.owner-table-wrap',
  ]) assert.ok(css.includes(selector), `missing dashboard style: ${selector}`);
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /prefers-reduced-motion/);
});
