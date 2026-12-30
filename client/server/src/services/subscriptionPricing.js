const TERM_MONTHS = Object.freeze([3, 6, 9, 12]);

// Initial prices are entered as 400 / 800 / 1200 / 1500 thousand toman.
// They are seeded for every plan tier and remain editable by the platform owner.
const DEFAULT_TERM_PRICES_TOMAN = Object.freeze({
  3: 400_000,
  6: 800_000,
  9: 1_200_000,
  12: 1_500_000
});

function calculateSubscriptionPrice(baseAmountToman, increasePercent = 0) {
  if (!Number.isSafeInteger(baseAmountToman) || baseAmountToman < 0) {
    throw new TypeError('baseAmountToman must be a non-negative safe integer.');
  }
  if (typeof increasePercent !== 'number' || !Number.isFinite(increasePercent) || increasePercent < 0 || increasePercent > 1000) {
    throw new TypeError('increasePercent must be a number between 0 and 1000.');
  }

  const payableToman = Math.round(baseAmountToman * (1 + increasePercent / 100));
  if (!Number.isSafeInteger(payableToman)) {
    throw new RangeError('Calculated subscription price exceeds the safe integer range.');
  }

  return {
    baseAmountToman,
    increasePercent,
    increaseAmountToman: payableToman - baseAmountToman,
    payableToman
  };
}

module.exports = { TERM_MONTHS, DEFAULT_TERM_PRICES_TOMAN, calculateSubscriptionPrice };
