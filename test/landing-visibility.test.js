const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../client/js/app.js'), 'utf8');

test('returning to the customer landing page reveals the gender choices', () => {
  const landingHelper = source.match(/function showLanding\(\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(landingHelper, 'showLanding helper should exist');
  assert.match(landingHelper[0], /showSection\(els\.intro\)/);
  assert.match(landingHelper[0], /els\.gender\.classList\.remove\(['"]hidden['"]\)/);
});

test('the new-booking button uses the shared landing reset', () => {
  const handler = source.match(/\$\('#newBookingButton'\)\.addEventListener\('click',[\s\S]*?\n  \}\);/);
  assert.ok(handler, 'new booking handler should exist');
  assert.match(handler[0], /showLanding\(\)/);
  assert.match(handler[0], /state\.branch = null/);
  assert.match(handler[0], /state\.customer\.note = ''/);
  assert.doesNotMatch(handler[0], /state\.customer = \{/);
});
