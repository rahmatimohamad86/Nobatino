const { DateTime } = require('luxon');
const { pool } = require('../db/pool');
const { timeZone } = require('../config/env');
const { parseBusinessDate, toBusinessDateTime, toUtcIso } = require('../utils/time');
const { HttpError } = require('../utils/httpError');
const { summarizeSelectedServices } = require('./service-summary');

async function getEmployeeServiceSelection(employeeId, serviceIds, client = pool) {
  const result = await client.query(
    `SELECT es.service_id, es.price_toman, es.price_max_toman, es.price_mode, es.duration_minutes,
            s.name, s.gender, s.is_active AS service_active
       FROM employee_services es
       JOIN employees e ON e.id = es.employee_id AND e.is_active = TRUE
       JOIN salons salon ON salon.id = e.salon_id AND salon.is_active = TRUE AND salon.is_published = TRUE
       JOIN services s ON s.id = es.service_id AND s.salon_id = e.salon_id
                     AND s.gender = salon.gender
      WHERE es.employee_id = $1 AND es.service_id = ANY($2::uuid[])
        AND es.is_active = TRUE
      ORDER BY array_position($2::uuid[], es.service_id)`,
    [employeeId, serviceIds]
  );
  if (result.rowCount !== serviceIds.length || result.rows.some((row) => !row.service_active)) {
    throw new HttpError(400, 'یک یا چند خدمت برای این آرایشگر فعال نیست.', 'INVALID_SERVICES');
  }
  return result.rows;
}


async function calculateAvailability({ employeeId, date, durationMinutes, excludeAppointmentId, client = pool }) {
  const businessDate = parseBusinessDate(date);
  if (!businessDate) throw new HttpError(400, 'تاریخ انتخاب‌شده معتبر نیست.', 'INVALID_DATE');
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 720) {
    throw new HttpError(400, 'مدت خدمات معتبر نیست.', 'INVALID_DURATION');
  }

  const dayOfWeek = businessDate.weekday % 7; // PostgreSQL: Sunday=0.
  const working = await client.query(
    `SELECT start_time::text, end_time::text
       FROM working_hours
      WHERE employee_id = $1 AND day_of_week = $2 AND is_working = TRUE`,
    [employeeId, dayOfWeek]
  );
  if (!working.rowCount) return [];

  const dayStart = businessDate.startOf('day').toUTC().toISO();
  const dayEnd = businessDate.plus({ days: 1 }).startOf('day').toUTC().toISO();
  const [appointments, timeOff] = await Promise.all([
    client.query(
      `SELECT starts_at, ends_at FROM appointments
        WHERE employee_id = $1 AND status IN ('pending', 'confirmed')
          AND starts_at < $3 AND ends_at > $2
          AND ($4::uuid IS NULL OR id <> $4::uuid)`,
      [employeeId, dayStart, dayEnd, excludeAppointmentId || null]
    ),
    client.query(
      `SELECT starts_at, ends_at FROM time_off
        WHERE employee_id = $1 AND starts_at < $3 AND ends_at > $2`,
      [employeeId, dayStart, dayEnd]
    )
  ]);
  const blocked = [...appointments.rows, ...timeOff.rows].map((item) => ({
    start: DateTime.fromJSDate(new Date(item.starts_at), { zone: 'utc' }),
    end: DateTime.fromJSDate(new Date(item.ends_at), { zone: 'utc' })
  }));

  const slots = [];
  for (const range of working.rows) {
    const open = toBusinessDateTime(businessDate, range.start_time);
    const close = toBusinessDateTime(businessDate, range.end_time);
    for (let cursor = open; cursor.plus({ minutes: durationMinutes }) <= close; cursor = cursor.plus({ minutes: 15 })) {
      const end = cursor.plus({ minutes: durationMinutes });
      const startUtc = DateTime.fromISO(toUtcIso(cursor), { zone: 'utc' });
      const endUtc = DateTime.fromISO(toUtcIso(end), { zone: 'utc' });
      const overlaps = blocked.some((item) => startUtc < item.end && endUtc > item.start);
      if (!overlaps && cursor > DateTime.now().setZone(timeZone)) {
        slots.push({ startsAt: toUtcIso(cursor), endsAt: toUtcIso(end), label: cursor.toFormat('HH:mm') });
      }
    }
  }
  return slots;
}

module.exports = { getEmployeeServiceSelection, calculateAvailability };
