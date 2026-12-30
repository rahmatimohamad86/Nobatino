const { DateTime } = require('luxon');
const { timeZone } = require('../config/env');

function parseBusinessDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return null;
  const parsed = DateTime.fromISO(date, { zone: timeZone });
  return parsed.isValid && parsed.toISODate() === date ? parsed : null;
}

function toBusinessDateTime(date, time) {
  const [hour, minute] = String(time).slice(0, 5).split(':').map(Number);
  return date.set({ hour, minute, second: 0, millisecond: 0 });
}

function toUtcIso(localDateTime) {
  return localDateTime.toUTC().toISO({ suppressMilliseconds: true });
}

module.exports = { parseBusinessDate, toBusinessDateTime, toUtcIso };
