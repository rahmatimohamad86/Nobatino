'use strict';

const { normalizePhone } = require('./identity');
const { HttpError } = require('./httpError');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const USERNAME_RE = /^[\p{L}\p{N}._-]+$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requiredText(value, field, min, max) {
  const normalized = String(value ?? '').trim();
  if (normalized.length < min || normalized.length > max) {
    throw new HttpError(400, `فیلد «${field}» معتبر نیست.`, 'INVALID_EMPLOYEE_REGISTRATION');
  }
  return normalized;
}

function parseEmployeeRegistration(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'اطلاعات ثبت آرایشگر معتبر نیست.', 'INVALID_EMPLOYEE_REGISTRATION');
  }
  const fullName = requiredText(value.fullName, 'نام و نام خانوادگی', 2, 120);
  const username = requiredText(value.username, 'نام کاربری', 3, 32).toLocaleLowerCase();
  if (!USERNAME_RE.test(username)) {
    throw new HttpError(400, 'نام کاربری فقط می‌تواند شامل حروف، اعداد، نقطه، خط تیره و زیرخط باشد.', 'INVALID_EMPLOYEE_REGISTRATION');
  }
  const phone = normalizePhone(value.phone);
  if (!/^\+?[0-9]{10,15}$/.test(phone)) {
    throw new HttpError(400, 'شماره تماس معتبر نیست.', 'INVALID_EMPLOYEE_REGISTRATION');
  }
  const email = String(value.email ?? '').trim().toLocaleLowerCase();
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) {
    throw new HttpError(400, 'آدرس ایمیل معتبر نیست.', 'INVALID_EMPLOYEE_REGISTRATION');
  }
  const password = String(value.password ?? '');
  if (password.length < 10 || password.length > 128) {
    throw new HttpError(400, 'رمز عبور باید حداقل ۱۰ و حداکثر ۱۲۸ نویسه باشد.', 'INVALID_EMPLOYEE_REGISTRATION');
  }
  const branchId = String(value.branchId ?? '').trim();
  if (!UUID_RE.test(branchId)) {
    throw new HttpError(400, 'شعبه انتخاب‌شده معتبر نیست.', 'INVALID_EMPLOYEE_REGISTRATION');
  }
  const displayName = requiredText(value.displayName, 'نام نمایشی', 2, 120);
  const bio = String(value.bio ?? '').trim();
  if (bio.length > 3000) {
    throw new HttpError(400, 'توضیحات تخصص بیش از حد طولانی است.', 'INVALID_EMPLOYEE_REGISTRATION');
  }
  return { fullName, username, phone, email, password, branchId, displayName, bio };
}

module.exports = { parseEmployeeRegistration };
