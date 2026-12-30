const { HttpError } = require('../utils/httpError');

function summarizeSelectedServices(services) {
  if (!Array.isArray(services) || services.length < 1 || services.length > 10) {
    throw new HttpError(400, 'تعداد خدمات انتخاب‌شده معتبر نیست.', 'INVALID_SERVICES');
  }
  const durationMinutes = services.reduce((sum, item) => sum + Number(item.duration_minutes), 0);
  const subtotalToman = services.reduce((sum, item) => sum + Number(item.price_toman), 0);
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 720) {
    throw new HttpError(400, 'مدت مجموع خدمات باید بین ۵ دقیقه تا ۱۲ ساعت باشد.', 'DURATION_LIMIT');
  }
  if (!Number.isSafeInteger(subtotalToman) || subtotalToman < 0) {
    throw new HttpError(400, 'مبلغ مجموع خدمات معتبر نیست.', 'INVALID_SERVICE_PRICE');
  }
  return {
    durationMinutes,
    subtotalToman,
    services: services.map((item, index) => ({
      id: item.service_id, name: item.name, priceToman: Number(item.price_toman),
      durationMinutes: Number(item.duration_minutes), position: index
    }))
  };
}


module.exports = { summarizeSelectedServices };
