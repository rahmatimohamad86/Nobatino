const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeSelectedServices } = require('../server/src/services/service-summary');

test('summarizes selected services in their original order with exact price and duration totals', () => {
  const result = summarizeSelectedServices([
    { service_id: 'a', name: 'اصلاح', price_toman: '120000', duration_minutes: 30 },
    { service_id: 'b', name: 'فیشیال', price_toman: '280000', duration_minutes: 45 }
  ]);
  assert.equal(result.durationMinutes, 75);
  assert.equal(result.subtotalToman, 400000);
  assert.deepEqual(result.services.map(x => x.position), [0, 1]);
});

test('rejects empty or excessive service selections', () => {
  assert.throws(() => summarizeSelectedServices([]), /تعداد خدمات/);
  assert.throws(() => summarizeSelectedServices(Array.from({ length: 11 }, (_, i) => ({ service_id: String(i), name: 'x', price_toman: 1, duration_minutes: 5 }))), /تعداد خدمات/);
});

test('rejects a combined duration beyond twelve hours and unsafe prices', () => {
  assert.throws(() => summarizeSelectedServices([{ service_id: 'a', name: 'x', price_toman: 1, duration_minutes: 721 }]), /مدت مجموع/);
  assert.throws(() => summarizeSelectedServices([{ service_id: 'a', name: 'x', price_toman: Number.MAX_SAFE_INTEGER + 1, duration_minutes: 5 }]), /مبلغ مجموع/);
});
