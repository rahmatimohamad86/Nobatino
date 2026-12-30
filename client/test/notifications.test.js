const test = require('node:test');
const assert = require('node:assert/strict');
const { templates, renderTemplate, normalizePhone } = require('../server/src/services/notifications');
test('notification templates replace supported placeholders without leaking unknown values', () => {
  assert.equal(renderTemplate('سلام {name} {missing}', {name:'مینا'}), 'سلام مینا ');
});
test('default booking message includes salon and appointment time', () => {
  const message = renderTemplate(templates.booking_received, {salon:'آرایشگاه نمونه',date:'1405/10/01',time:'10:30'});
  assert.match(message, /آرایشگاه نمونه/);
  assert.match(message, /10:30/);
});
test('phone normalization converts Persian and Arabic numerals', () => {
  assert.equal(normalizePhone('۰۹۱۲۳۴۵۶۷۸۹'), '09123456789');
  assert.equal(normalizePhone('٠٩١٢٣٤٥٦٧٨٩'), '09123456789');
});

test('booking rejection has a clear customer notification template', () => {
  const message = renderTemplate(templates.booking_rejected, {salon:'سالن نمونه',date:'1405/10/01',time:'11:00'});
  assert.match(message, /تأیید نشد/);
  assert.match(message, /سالن نمونه/);
  assert.match(message, /11:00/);
});
