const templates = {
  booking_received: 'درخواست نوبت شما در {salon} ثبت شد. زمان: {date} ساعت {time}. وضعیت: در انتظار تأیید.',
  booking_confirmed: 'نوبت شما در {salon} تأیید شد. زمان: {date} ساعت {time}.',
  booking_rejected: 'متأسفانه درخواست نوبت شما در {salon} تأیید نشد. زمان درخواستی: {date} ساعت {time}. برای انتخاب زمان دیگری دوباره اقدام کنید.',
  booking_cancelled: 'نوبت شما در {salon} لغو شد. زمان: {date} ساعت {time}.',
  booking_reminder: 'یادآوری نوبت شما در {salon}: {date} ساعت {time}.',
  payment_received: 'پرداخت شما برای نوبت {salon} با موفقیت ثبت شد. مبلغ: {amount} تومان.'
};
function renderTemplate(template, values = {}) {
  return String(template || '').replace(/\{([a-zA-Z]+)\}/g, (_match, key) => String(values[key] ?? ''));
}
function normalizePhone(phone) {
  return String(phone || '').replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[^+\d]/g, '');
}
module.exports = { templates, renderTemplate, normalizePhone };
