'use strict';

/**
 * A salon customer is a unique customer account that has made at least one
 * booking request with that salon. Cancelled/rejected history does not free a slot.
 * maxCustomers === null means unlimited.
 */
function shouldBlockNewCustomer({ currentCount, maxCustomers, alreadyLinked }) {
  if (alreadyLinked) return false;
  if (maxCustomers === null || maxCustomers === undefined) return false;
  const count = Number(currentCount);
  const limit = Number(maxCustomers);
  if (!Number.isSafeInteger(count) || count < 0) throw new TypeError('currentCount must be a non-negative integer');
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('maxCustomers must be a positive integer or null');
  return count >= limit;
}

function customerQuotaSnapshot(currentCount, maxCustomers) {
  const current = Number(currentCount);
  const unlimited = maxCustomers === null || maxCustomers === undefined;
  return {
    current,
    limit: unlimited ? null : Number(maxCustomers),
    unlimited,
    remaining: unlimited ? null : Math.max(0, Number(maxCustomers) - current),
    reached: !unlimited && current >= Number(maxCustomers)
  };
}

module.exports = { shouldBlockNewCustomer, customerQuotaSnapshot };
