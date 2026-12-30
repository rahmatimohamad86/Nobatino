'use strict';

function nonNegativeAmount(value) {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? Math.max(0, amount) : 0;
}

function getAppointmentPaymentSummary({ totalToman, paidToman, pendingToman }) {
  const total = nonNegativeAmount(totalToman);
  const paid = nonNegativeAmount(paidToman);
  const pending = nonNegativeAmount(pendingToman);
  const remaining = Math.max(0, total - paid - pending);
  const outstanding = Math.max(0, total - paid);
  let paymentState = 'unpaid';

  if (total > 0 && paid >= total) paymentState = 'paid';
  else if (pending > 0) paymentState = 'processing';
  else if (paid > 0) paymentState = 'partial';

  return {
    paymentState,
    remainingToman: remaining,
    outstandingToman: outstanding,
    paidPercent: total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0
  };
}

module.exports = { getAppointmentPaymentSummary };
