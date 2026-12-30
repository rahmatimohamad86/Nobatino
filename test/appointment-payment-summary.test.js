'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getAppointmentPaymentSummary } = require('../server/src/services/appointment-payment-summary');

test('marks a fully settled appointment as paid', () => {
  assert.deepEqual(getAppointmentPaymentSummary({ totalToman: 1800000, paidToman: 1800000, pendingToman: 0 }), {
    paymentState: 'paid', remainingToman: 0, outstandingToman: 0, paidPercent: 100
  });
});

test('keeps an initiated gateway payment separate from a settled payment', () => {
  assert.deepEqual(getAppointmentPaymentSummary({ totalToman: 1800000, paidToman: 0, pendingToman: 1800000 }), {
    paymentState: 'processing', remainingToman: 0, outstandingToman: 1800000, paidPercent: 0
  });
});

test('marks appointments with a successful part-payment as partial', () => {
  assert.deepEqual(getAppointmentPaymentSummary({ totalToman: 1800000, paidToman: 600000, pendingToman: 0 }), {
    paymentState: 'partial', remainingToman: 1200000, outstandingToman: 1200000, paidPercent: 33
  });
});

test('marks appointments with no successful or pending payment as unpaid', () => {
  assert.deepEqual(getAppointmentPaymentSummary({ totalToman: 1800000, paidToman: 0, pendingToman: 0 }), {
    paymentState: 'unpaid', remainingToman: 1800000, outstandingToman: 1800000, paidPercent: 0
  });
});

test('clamps bad and overpaid values safely', () => {
  assert.deepEqual(getAppointmentPaymentSummary({ totalToman: 100, paidToman: 150, pendingToman: -5 }), {
    paymentState: 'paid', remainingToman: 0, outstandingToman: 0, paidPercent: 100
  });
});
