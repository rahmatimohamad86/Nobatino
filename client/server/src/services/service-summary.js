const { HttpError } = require('../utils/httpError');

function summarizeSelectedServices(services) {
  if (!Array.isArray(services) || services.length < 1 || services.length > 10) {
    throw new HttpError(400, 'تعداد خدمات انتخاب‌شده معتبر نیست.', 'INVALID_SERVICES');
  }
  const durationMinutes = services.reduce((sum, item) => sum + Number(item.duration_minutes), 0);
  const subtotalToman = services.reduce((sum, item) => sum + Number(item.price_toman), 0);
  const hasConsultation = services.some((item) => item.price_mode === 'consultation');
  const hasApproximate = services.some((item) => item.price_mode === 'approximate');
  const maximumToman = hasConsultation ? null : services.reduce((sum, item) => sum + Number(item.price_max_toman ?? item.price_toman), 0);
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 720) {
    throw new HttpError(400, 'مدت مجموع خدمات باید بین ۵ دقیقه تا ۱۲ ساعت باشد.', 'DURATION_LIMIT');
  }
  if (!Number.isSafeInteger(subtotalToman) || subtotalToman < 0 || subtotalToman > 10000000000) {
    throw new HttpError(400, 'مبلغ مجموع خدمات معتبر نیست.', 'INVALID_SERVICE_PRICE');
  }
  for (const item of services) {
    const mode = item.price_mode;
    const min = Number(item.price_toman);
    const max = item.price_max_toman == null ? null : Number(item.price_max_toman);
    const valid = mode === 'consultation'
      ? min === 0 && max === null
      : mode === 'fixed'
        ? Number.isSafeInteger(min) && min > 0 && max === min
        : mode === 'approximate'
          ? Number.isSafeInteger(min) && min > 0 && Number.isSafeInteger(max) && max >= min
          : false;
    if (!valid) throw new HttpError(400, 'تعرفه یکی از خدمات توسط آرایشگر کامل یا معتبر ثبت نشده است.', 'INVALID_SERVICE_PRICE');
  }
  return {
    durationMinutes,
    subtotalToman,
    maximumToman,
    hasConsultation,
    hasApproximate,
    services: services.map((item, index) => ({
      id: item.service_id, name: item.name, priceToman: Number(item.price_toman),
      priceMaxToman: item.price_max_toman == null ? null : Number(item.price_max_toman),
      priceMode: item.price_mode,
      durationMinutes: Number(item.duration_minutes), position: index
    }))
  };
}


module.exports = { summarizeSelectedServices };
