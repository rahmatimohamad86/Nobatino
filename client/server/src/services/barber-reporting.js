const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function normalizePhoneDigits(value) {
  return String(value ?? '').replace(/[۰-۹٠-٩]/g, digit => {
    const persianIndex = PERSIAN_DIGITS.indexOf(digit);
    if (persianIndex >= 0) return String(persianIndex);
    const arabicIndex = ARABIC_DIGITS.indexOf(digit);
    return arabicIndex >= 0 ? String(arabicIndex) : digit;
  }).replace(/[^0-9]/g, '');
}

function isValidPhoneDigits(value) {
  return /^\d{10,15}$/.test(String(value ?? ''));
}

module.exports = { normalizePhoneDigits, isValidPhoneDigits };
