const MAX_ATTEMPTS = Math.max(1, Math.min(10, Number.parseInt(process.env.SMS_MAX_ATTEMPTS || '5', 10) || 5));
const REMINDER_HOURS = Math.max(1, Math.min(168, Number.parseInt(process.env.BOOKING_REMINDER_HOURS || '24', 10) || 24));
function providerConfig() {
  const endpoint = process.env.SMS_PROVIDER_URL || '';
  const token = process.env.SMS_PROVIDER_TOKEN || '';
  if (!endpoint || !token) return null;
  const parsed = new URL(endpoint);
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') throw new Error('در محیط عملیاتی، نشانی ارائه‌دهنده پیامک باید HTTPS باشد.');
  if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('پروتکل ارائه‌دهنده پیامک معتبر نیست.');
  return { endpoint: parsed.toString(), token };
}
module.exports = { MAX_ATTEMPTS, REMINDER_HOURS, providerConfig };
