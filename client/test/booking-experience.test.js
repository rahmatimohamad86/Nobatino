const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('booking landing page loads the premium discovery layer and benefits row', () => {
  const html = read('client/index.html');
  assert.match(html, /booking-experience\.css\?v=2\.34\.0/);
  assert.match(html, /booking-benefits/);
  assert.match(html, /انتخاب آگاهانه/);
  assert.match(html, /قیمت‌گذاری شفاف/);
});

test('public salon cards show actual salon identity, branch count and location', () => {
  const js = read('client/js/app.js');
  assert.match(js, /salon-directory-card/);
  assert.match(js, /salon\.coverUrl/);
  assert.match(js, /salon\.logoUrl/);
  assert.match(js, /branchCount/);
  assert.match(js, /salon\.branches/);
  assert.match(js, /salonCityFilter/);
  assert.match(js, /salonSearch/);
});

test('salon image URLs are restricted to same-origin paths or HTTP(S)', () => {
  const js = read('client/js/app.js');
  const start = js.indexOf('function safeImageUrl');
  const end = js.indexOf('function renderSalons', start);
  const block = js.slice(start, end);
  assert.match(block, /raw\.startsWith\('\/'\)/);
  assert.match(block, /\['http:', 'https:'\]/);
  assert.doesNotMatch(block, /javascript:/i);
});

test('premium booking visuals scale down for tablet and mobile with reduced-motion support', () => {
  const css = read('client/css/booking-experience.css');
  for (const selector of ['.gender-card', '.booking-benefits', '.salon-discovery-hero', '.salon-directory-grid', '.salon-directory-card']) {
    assert.ok(css.includes(selector), `missing ${selector}`);
  }
  assert.match(css, /@media\(max-width:820px\)/);
  assert.match(css, /@media\(max-width:620px\)/);
  assert.match(css, /prefers-reduced-motion/);
});
