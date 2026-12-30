const { ZodError } = require('zod');
const { nodeEnv } = require('../config/env');

function notFound(_req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'مسیر موردنظر پیدا نشد.' } });
}

function errorHandler(error, _req, res, _next) {
  if (error instanceof ZodError) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'اطلاعات ارسالی معتبر نیست.', details: error.issues.map((item) => ({ path: item.path.join('.'), message: item.message })) }
    });
  }
  if (error.code === '23505') {
    return res.status(409).json({ error: { code: 'DUPLICATE', message: 'این اطلاعات قبلاً ثبت شده است.' } });
  }
  if (error.code === '23P01') {
    return res.status(409).json({ error: { code: 'SLOT_CONFLICT', message: 'این ساعت هم‌زمان توسط کاربر دیگری رزرو شده است. لطفاً ساعت دیگری انتخاب کنید.' } });
  }
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  res.status(status).json({
    error: {
      code: error.code || 'INTERNAL_ERROR',
      message: status >= 500 && nodeEnv === 'production' ? 'خطای داخلی سرور رخ داد.' : error.message
    }
  });
}

module.exports = { notFound, errorHandler };
