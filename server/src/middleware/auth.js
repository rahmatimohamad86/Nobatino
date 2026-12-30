const jwt = require('jsonwebtoken');
const { jwtSecret, cookieSecure, cookieDomain, nodeEnv } = require('../config/env');
const { HttpError } = require('../utils/httpError');

const cookieOptions = {
  httpOnly: true,
  secure: cookieSecure,
  sameSite: 'lax',
  path: '/',
  ...(cookieDomain ? { domain: cookieDomain } : {}),
  ...(nodeEnv === 'production' ? { maxAge: 1000 * 60 * 60 * 12 } : { maxAge: 1000 * 60 * 60 * 12 })
};

function issueSession(res, user) {
  const token = jwt.sign(
    { sub: user.id, role: user.role, email: user.email },
    jwtSecret,
    { expiresIn: '12h', issuer: 'nobatino' }
  );
  res.cookie('nobatino_session', token, cookieOptions);
}

function clearSession(res) {
  res.clearCookie('nobatino_session', { ...cookieOptions, maxAge: undefined });
}

function optionalAuth(req, _res, next) {
  const token = req.cookies?.nobatino_session;
  if (!token) return next();
  try {
    const payload = jwt.verify(token, jwtSecret, { issuer: 'nobatino' });
    req.user = { id: payload.sub, role: payload.role, email: payload.email };
  } catch (_error) {
    req.user = null;
  }
  next();
}

function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'برای ادامه وارد حساب کاربری شوید.', 'AUTH_REQUIRED'));
  next();
}

function allowRoles(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'ابتدا وارد حساب کاربری شوید.', 'AUTH_REQUIRED'));
    if (!roles.includes(req.user.role)) return next(new HttpError(403, 'اجازه دسترسی به این بخش را ندارید.', 'FORBIDDEN'));
    next();
  };
}

module.exports = { issueSession, clearSession, optionalAuth, requireAuth, allowRoles };
