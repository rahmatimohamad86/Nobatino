const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('all dashboards load the larger luxe design layer after existing styles', () => {
  for (const file of ['client/customer.html', 'client/manager.html', 'client/barber.html', 'client/owner-subscriptions.html']) {
    const html = read(file);
    const pro = html.indexOf('/css/dashboard-pro.css');
    const luxe = html.indexOf('/css/dashboard-luxe.css');
    assert.ok(pro >= 0, `${file} must retain dashboard-pro.css`);
    assert.ok(luxe > pro, `${file} must load dashboard-luxe.css after dashboard-pro.css`);
  }
});

test('booking landing page loads the larger single-category layout', () => {
  const html = read('client/index.html');
  assert.match(html, /\/css\/landing-luxe\.css/);
  const css = read('client/css/landing-luxe.css');
  assert.match(css, /\.gender-grid:has\(\.gender-card\.hidden\)/);
  assert.match(css, /min-height:\s*350px/);
  assert.match(css, /@media\(max-width:560px\)/);
});

test('dashboard luxe layer has expanded desktop cards and responsive layouts', () => {
  const css = read('client/css/dashboard-luxe.css');
  for (const selector of [
    '.customer-welcome', '.customer-dashboard-layout', '.customer-stats article', '.profile-form',
    '.manager-welcome', '.manager-grid .metric', '.manager-panel', '.owner-head', '.owner-metric',
  ]) assert.ok(css.includes(selector), `missing luxe selector ${selector}`);
  assert.match(css, /@media\s*\(max-width:\s*820px\)/);
  assert.match(css, /@media\s*\(max-width:\s*560px\)/);
  assert.match(css, /prefers-reduced-motion/);
});
