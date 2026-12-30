const test = require('node:test');
const assert = require('node:assert/strict');
const calendar = require('../client/js/jalali-calendar');

test('converts Gregorian date to Persian calendar parts', () => {
  assert.deepEqual(calendar.parts('2026-12-22'), { year: 1405, month: 10, day: 1 });
  assert.deepEqual(calendar.parts('2025-03-21'), { year: 1404, month: 1, day: 1 });
});

test('converts Persian date to Gregorian ISO date', () => {
  assert.equal(calendar.toIso(1405, 10, 1), '2026-12-22');
  assert.equal(calendar.toIso(1404, 1, 1), '2025-03-21');
});

test('handles Persian leap-year Esfand length', () => {
  assert.equal(calendar.monthDays(1403, 12), 30);
  assert.equal(calendar.monthDays(1404, 12), 29);
});

test('uses Saturday as the first day of the week', () => {
  assert.equal(calendar.weekdayIndex('2026-03-21'), 0);
  assert.equal(calendar.weekdayIndex('2026-03-22'), 1);
});
