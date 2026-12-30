const dotenv = require('dotenv');
const dotenvResult = dotenv.config();

// Windows or hosting environments may define this variable as an empty string.
// dotenv does not overwrite existing process variables by default, so recover
// the non-empty value from .env only when the inherited value is blank.
const fileMerchantId = String(dotenvResult.parsed?.ZARINPAL_MERCHANT_ID || '').trim();
if (!String(process.env.ZARINPAL_MERCHANT_ID || '').trim() && fileMerchantId) {
  process.env.ZARINPAL_MERCHANT_ID = fileMerchantId;
}

const required = ['DATABASE_URL', 'JWT_SECRET'];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
}
if (process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long.');
}

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  appOrigin: process.env.APP_ORIGIN || 'http://localhost:3000',
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  cookieDomain: process.env.COOKIE_DOMAIN || undefined,
  timeZone: process.env.TIME_ZONE || 'Asia/Tehran'
};
