const test = require('node:test');
const assert = require('node:assert/strict');
const {
  TERM_MONTHS,
  DEFAULT_TERM_PRICES_TOMAN,
  calculateSubscriptionPrice
} = require('../server/src/services/subscriptionPricing');

test('contains the four configured subscription terms and default prices', () => {
  assert.deepEqual(TERM_MONTHS, [3, 6, 9, 12]);
  assert.deepEqual(DEFAULT_TERM_PRICES_TOMAN, {
    3: 400_000,
    6: 800_000,
    9: 1_200_000,
    12: 1_500_000
  });
});

test('calculates a percentage increase in toman and rounds to the nearest toman', () => {
  assert.deepEqual(calculateSubscriptionPrice(800_000, 12.5), {
    baseAmountToman: 800_000,
    increasePercent: 12.5,
    increaseAmountToman: 100_000,
    payableToman: 900_000
  });
  assert.equal(calculateSubscriptionPrice(1_000, 1.25).payableToman, 1_013);
});

test('rejects invalid subscription price or percentage values', () => {
  assert.throws(() => calculateSubscriptionPrice(-1, 0), TypeError);
  assert.throws(() => calculateSubscriptionPrice(1.5, 0), TypeError);
  assert.throws(() => calculateSubscriptionPrice(100, -1), TypeError);
  assert.throws(() => calculateSubscriptionPrice(100, 1001), TypeError);
});
