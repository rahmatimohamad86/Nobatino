const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeSelectedServices } = require('../server/src/services/service-summary');

test('summarizes selected services in their original order with exact price and duration totals', () => {
  const result = summarizeSelectedServices([
    { service_id: 'a', name: 'اصلاح', price_toman: '120000', price_max_toman: '120000', price_mode: 'fixed', duration_minutes: 30 },
    { service_id: 'b', name: 'فیشیال', price_toman: '280000', price_max_toman: '280000', price_mode: 'fixed', duration_minutes: 45 }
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
  assert.throws(() => summarizeSelectedServices([{ service_id: 'a', name: 'x', price_toman: 1, price_max_toman: 1, price_mode: 'fixed', duration_minutes: 721 }]), /مدت مجموع/);
  assert.throws(() => summarizeSelectedServices([{ service_id: 'a', name: 'x', price_toman: Number.MAX_SAFE_INTEGER + 1, price_max_toman: Number.MAX_SAFE_INTEGER + 1, price_mode: 'fixed', duration_minutes: 5 }]), /مبلغ مجموع/);
});


test('summarizes approximate service ranges and marks customer confirmation as required', () => {
  const result = summarizeSelectedServices([
    { service_id: 'a', name: 'بالیاژ', price_toman: '3000000', price_max_toman: '7000000', price_mode: 'approximate', duration_minutes: 180 }
  ]);
  assert.equal(result.subtotalToman, 3000000);
  assert.equal(result.maximumToman, 7000000);
  assert.equal(result.hasApproximate, true);
  assert.equal(result.hasConsultation, false);
  assert.equal(result.services[0].priceMode, 'approximate');
});

test('consultation services do not pretend to have a numeric price', () => {
  const result = summarizeSelectedServices([
    { service_id: 'a', name: 'اکستنشن مو', price_toman: '0', price_max_toman: null, price_mode: 'consultation', duration_minutes: 120 }
  ]);
  assert.equal(result.subtotalToman, 0);
  assert.equal(result.maximumToman, null);
  assert.equal(result.hasConsultation, true);
});

test('rejects invalid fixed, approximate and consultation price combinations', () => {
  assert.throws(() => summarizeSelectedServices([
    { service_id: 'a', name: 'خدمت', price_toman: 120000, price_max_toman: 150000, price_mode: 'fixed', duration_minutes: 30 }
  ]), /تعرفه/);
  assert.throws(() => summarizeSelectedServices([
    { service_id: 'a', name: 'خدمت', price_toman: 250000, price_max_toman: 200000, price_mode: 'approximate', duration_minutes: 30 }
  ]), /تعرفه/);
  assert.throws(() => summarizeSelectedServices([
    { service_id: 'a', name: 'خدمت', price_toman: 100000, price_max_toman: null, price_mode: 'consultation', duration_minutes: 30 }
  ]), /تعرفه/);
});
