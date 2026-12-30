const { HttpError } = require('../utils/httpError');

const DEFAULT_PRODUCTION_API_BASE = 'https://api.zarinpal.com/pg/v4/payment';
const SANDBOX_API_BASE = 'https://sandbox.zarinpal.com/pg/v4/payment';

function isSandbox() {
  return String(process.env.ZARINPAL_SANDBOX || '').toLowerCase() === 'true';
}
function merchantId() {
  return String(process.env.ZARINPAL_MERCHANT_ID || '').trim();
}
function isConfigured() {
  return Boolean(merchantId());
}
function apiBaseUrl() {
  const base = isSandbox()
    ? SANDBOX_API_BASE
    : String(process.env.ZARINPAL_API_BASE_URL || DEFAULT_PRODUCTION_API_BASE).trim();
  let parsed;
  try { parsed = new URL(base); }
  catch { throw new HttpError(500, 'نشانی API زرین‌پال در تنظیمات سرور معتبر نیست.', 'INVALID_GATEWAY_URL'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new HttpError(500, 'نشانی API زرین‌پال باید یک نشانی HTTPS معتبر باشد.', 'INVALID_GATEWAY_URL');
  }
  return base.replace(/\/+$/, '');
}
function callbackUrl(pathname, origin = process.env.APP_ORIGIN || 'http://localhost:3000') {
  let parsed;
  try { parsed = new URL(String(origin)); }
  catch { throw new HttpError(500, 'نشانی عمومی سایت برای بازگشت از درگاه معتبر نیست.', 'INVALID_CALLBACK_ORIGIN'); }
  const localHost = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(parsed.hostname) || /\.local$/i.test(parsed.hostname);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname && parsed.pathname !== '/')) {
    throw new HttpError(500, 'APP_ORIGIN باید فقط نشانی اصلی سایت باشد.', 'INVALID_CALLBACK_ORIGIN');
  }
  if (!isSandbox() && (parsed.protocol !== 'https:' || localHost)) {
    throw new HttpError(500, 'برای پرداخت عملیاتی، APP_ORIGIN باید دامنه عمومی HTTPS باشد؛ در محیط محلی حالت Sandbox را فعال کنید.', 'PUBLIC_HTTPS_ORIGIN_REQUIRED');
  }
  const route = String(pathname || '').startsWith('/') ? String(pathname) : `/${String(pathname || '')}`;
  return new URL(route, parsed.origin).toString();
}
function startPayUrl(authority) {
  const token = String(authority || '').trim();
  if (!token || token.length > 80) throw new HttpError(400, 'شناسه پرداخت زرین‌پال معتبر نیست.', 'INVALID_AUTHORITY');
  const base = isSandbox()
    ? 'https://sandbox.zarinpal.com/pg/StartPay/'
    : String(process.env.ZARINPAL_STARTPAY_BASE_URL || 'https://www.zarinpal.com/pg/StartPay/').trim();
  let parsed;
  try { parsed = new URL(base); }
  catch { throw new HttpError(500, 'نشانی صفحه پرداخت زرین‌پال معتبر نیست.', 'INVALID_GATEWAY_URL'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new HttpError(500, 'نشانی صفحه پرداخت زرین‌پال باید HTTPS باشد.', 'INVALID_GATEWAY_URL');
  }
  return `${base.replace(/\/+$/, '')}/${encodeURIComponent(token)}`;
}
async function postJson(endpoint, payload, fetchImpl = global.fetch) {
  if (!isConfigured()) throw new HttpError(503, 'کد پذیرنده زرین‌پال در تنظیمات سرور وارد نشده است.', 'GATEWAY_NOT_CONFIGURED');
  const url = `${apiBaseUrl()}/${String(endpoint).replace(/^\/+/, '')}`;
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000)
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw new HttpError(timedOut ? 504 : 502,
      timedOut ? 'پاسخ زرین‌پال دیر رسید؛ وضعیت پرداخت را از پروفایل بررسی کنید.' : 'ارتباط با زرین‌پال برقرار نشد؛ وضعیت پرداخت را از پروفایل بررسی کنید.',
      timedOut ? 'GATEWAY_TIMEOUT' : 'GATEWAY_NETWORK_ERROR');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const gatewayMessage = result?.errors?.message;
    throw new HttpError(502, gatewayMessage ? `خطای درگاه زرین‌پال: ${String(gatewayMessage).slice(0, 180)}` : 'زرین‌پال پاسخ موفقی برنگرداند.', 'GATEWAY_HTTP_ERROR');
  }
  if (!result || typeof result !== 'object') {
    throw new HttpError(502, 'پاسخ زرین‌پال قابل خواندن نبود.', 'GATEWAY_INVALID_RESPONSE');
  }
  return result;
}
async function requestPayment({ amountRial, callbackUrl, description, metadata = {} }, fetchImpl) {
  const amount = Number(amountRial);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new HttpError(400, 'مبلغ ارسالی به درگاه معتبر نیست.', 'INVALID_GATEWAY_AMOUNT');
  }
  let callback;
  try { callback = new URL(callbackUrl); }
  catch { throw new HttpError(500, 'نشانی بازگشت درگاه معتبر نیست.', 'INVALID_CALLBACK_URL'); }
  if (!['http:', 'https:'].includes(callback.protocol)) throw new HttpError(500, 'نشانی بازگشت درگاه معتبر نیست.', 'INVALID_CALLBACK_URL');
  return postJson('request.json', {
    merchant_id: merchantId(),
    amount,
    currency: 'IRR',
    description: String(description || 'پرداخت در نوبتینو').slice(0, 250),
    callback_url: callback.toString(),
    metadata
  }, fetchImpl);
}
async function verifyPayment({ amountRial, authority }, fetchImpl) {
  const amount = Number(amountRial);
  const token = String(authority || '').trim();
  if (!Number.isSafeInteger(amount) || amount <= 0 || !token || token.length > 80) {
    throw new HttpError(400, 'اطلاعات تأیید پرداخت معتبر نیست.', 'INVALID_GATEWAY_VERIFICATION');
  }
  return postJson('verify.json', { merchant_id: merchantId(), amount, authority: token }, fetchImpl);
}

module.exports = {
  DEFAULT_PRODUCTION_API_BASE,
  SANDBOX_API_BASE,
  isSandbox,
  isConfigured,
  merchantId,
  apiBaseUrl,
  startPayUrl,
  callbackUrl,
  postJson,
  requestPayment,
  verifyPayment
};
