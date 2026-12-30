(function attachNobatinoCalendar(global) {
  'use strict';

  function parts(isoDate) {
    const date = new Date(`${isoDate}T12:00:00+03:30`);
    const fields = new Intl.DateTimeFormat('en-US-u-ca-persian', {
      timeZone: 'Asia/Tehran', year: 'numeric', month: 'numeric', day: 'numeric'
    }).formatToParts(date);
    const values = Object.fromEntries(fields.map((field) => [field.type, field.value]));
    return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
  }

  function toIso(year, month, day) {
    if (![year, month, day].every(Number.isInteger) || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const offsetDays = month <= 7
      ? (month - 1) * 31 + day - 1
      : 6 * 31 + (month - 7) * 30 + day - 1;
    const estimate = new Date(Date.UTC(year + 621, 2, 20 + offsetDays));
    for (let shift = -4; shift <= 4; shift += 1) {
      const candidate = new Date(estimate.getTime() + shift * 86400000);
      const iso = `${candidate.getUTCFullYear()}-${String(candidate.getUTCMonth() + 1).padStart(2, '0')}-${String(candidate.getUTCDate()).padStart(2, '0')}`;
      const result = parts(iso);
      if (result.year === year && result.month === month && result.day === day) return iso;
    }
    return null;
  }

  function monthDays(year, month) {
    if (month >= 1 && month <= 6) return 31;
    if (month >= 7 && month <= 11) return 30;
    if (month !== 12) throw new RangeError('Invalid Persian month');
    const first = toIso(year, 12, 1);
    const next = toIso(year + 1, 1, 1);
    return Math.round((Date.parse(`${next}T12:00:00Z`) - Date.parse(`${first}T12:00:00Z`)) / 86400000);
  }

  function weekdayIndex(isoDate) {
    const date = new Date(`${isoDate}T12:00:00+03:30`);
    const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tehran', weekday: 'short' }).format(date);
    const sundayFirst = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday);
    return (sundayFirst + 1) % 7;
  }

  function nextMonth(year, month, delta) {
    const date = new Date(Date.UTC(year, month - 1 + delta, 1));
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
  }

  function monthTitle(year, month) {
    const names = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
    return `${names[month - 1]} ${new Intl.NumberFormat('fa-IR').format(year)}`;
  }

  const api = Object.freeze({ parts, toIso, monthDays, weekdayIndex, nextMonth, monthTitle });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.NobatinoCalendar = api;
})(typeof window !== 'undefined' ? window : globalThis);
