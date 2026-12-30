'use strict';

const DIGIT_TRANSLATION = '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩';
const ASCII_DIGITS = '01234567890123456789';

function normalizeDigits(value) {
  return String(value ?? '').replace(/[۰-۹٠-٩]/g, (digit) => {
    const index = DIGIT_TRANSLATION.indexOf(digit);
    return index >= 0 ? ASCII_DIGITS[index] : digit;
  });
}

function normalizePhone(value) {
  return normalizeDigits(value).replace(/[^0-9+]/g, '');
}

function normalizeLoginIdentifier(value) {
  const identifier = String(value ?? '').trim().toLocaleLowerCase();
  const phone = normalizePhone(identifier);
  return {
    identifier,
    phone: /^\+?[0-9]{10,15}$/.test(phone) ? phone : null
  };
}

module.exports = { normalizeDigits, normalizePhone, normalizeLoginIdentifier };
