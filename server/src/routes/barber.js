const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');
const { assertEmployeePermission, assertEmployeeBranchAccess } = require('../services/employee-access');

const router = express.Router();
router.use(allowRoles('barber'));

async function getEmployeeForUser(userId) {
  const result = await pool.query(
    `SELECT e.id, e.salon_id, e.branch_id, e.display_name, s.name AS salon_name
       FROM employees e JOIN salons s ON s.id = e.salon_id AND s.is_active = TRUE
       JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id AND b.is_active = TRUE
      WHERE e.user_id = $1 AND e.is_active = TRUE`,
    [userId]
  );
  if (!result.rowCount) throw new HttpError(403, 'پروفایل آرایشگر فعال پیدا نشد.', 'EMPLOYEE_PROFILE_MISSING');
  return result.rows[0];
}

router.get('/dashboard', async (req, res) => {
  const employee = await getEmployeeForUser(req.user.id);
  const result = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count,
       COUNT(*) FILTER (WHERE status = 'confirmed' AND starts_at::date = CURRENT_DATE)::int AS today_count,
       COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_count
     FROM appointments WHERE employee_id = $1`,
    [employee.id]
  );
  res.json({ employee: { id: employee.id, displayName: employee.display_name, salonName: employee.salon_name }, stats: result.rows[0] });
});

router.get('/services', async (req, res) => {
  const employee = await getEmployeeForUser(req.user.id);
  const result = await pool.query(
    `SELECT s.id, s.name, s.description, es.price_toman, es.duration_minutes, es.is_active
       FROM employee_services es JOIN services s ON s.id = es.service_id
      WHERE es.employee_id = $1 AND s.salon_id = $2 ORDER BY s.name`,
    [employee.id, employee.salon_id]
  );
  res.json({ services: result.rows.map((row) => ({
    id: row.id, name: row.name, description: row.description,
    priceToman: Number(row.price_toman), durationMinutes: row.duration_minutes,
    isActive: row.is_active
  })) });
});

router.patch('/services/:serviceId/price', async (req, res) => {
  const body = z.object({ priceToman: z.number().int().min(0).max(1000000000) }).parse(req.body);
  const serviceId = z.string().uuid().parse(req.params.serviceId);
  const employee = await getEmployeeForUser(req.user.id);
  const result = await pool.query(
    `UPDATE employee_services SET price_toman = $1, updated_at = NOW()
      WHERE employee_id = $2 AND service_id = $3 AND is_active = TRUE
        AND EXISTS (SELECT 1 FROM services s WHERE s.id = $3 AND s.salon_id = $4)
      RETURNING service_id, price_toman, duration_minutes`,
    [body.priceToman, employee.id, serviceId, employee.salon_id]
  );
  if (!result.rowCount) throw new HttpError(404, 'این خدمت برای حساب شما تعریف نشده است.', 'SERVICE_NOT_ASSIGNED');
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, 'employee_service.price_updated', 'service', $2, $3::jsonb)`,
    [req.user.id, serviceId, JSON.stringify({ employeeId: employee.id, priceToman: body.priceToman })]
  );
  res.json({ service: { id: result.rows[0].service_id, priceToman: Number(result.rows[0].price_toman), durationMinutes: result.rows[0].duration_minutes } });
});

router.get('/appointments', async (req, res) => {
  const employee = await getEmployeeForUser(req.user.id);
  await assertEmployeePermission(req.user.id, employee.salon_id, 'appointments.view');
  await assertEmployeeBranchAccess(req.user.id, employee.salon_id, employee.branch_id);
  const status = req.query.status ? z.enum(['pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'no_show']).parse(req.query.status) : null;
  const values = [employee.id];
  const statusClause = status ? `AND a.status = $${values.push(status)}` : '';
  const result = await pool.query(
    `SELECT a.id, a.status, a.starts_at, a.ends_at, a.customer_name, a.customer_phone,
            a.customer_note, a.total_toman,
            COALESCE(json_agg(json_build_object('name', aps.service_name_snapshot, 'priceToman', aps.price_toman_snapshot, 'durationMinutes', aps.duration_minutes_snapshot))
              FILTER (WHERE aps.id IS NOT NULL), '[]'::json) AS services
       FROM appointments a LEFT JOIN appointment_services aps ON aps.appointment_id = a.id
      WHERE a.employee_id = $1 ${statusClause}
      GROUP BY a.id ORDER BY a.starts_at ASC LIMIT 200`,
    values
  );
  res.json({ appointments: result.rows.map((row) => ({
    id: row.id, status: row.status, startsAt: row.starts_at, endsAt: row.ends_at,
    customerName: row.customer_name, customerPhone: row.customer_phone,
    note: row.customer_note, totalToman: Number(row.total_toman), services: row.services
  })) });
});

router.post('/appointments/:appointmentId/decision', async (req, res) => {
  const body = z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(500).optional().default('') }).parse(req.body);
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const employee = await getEmployeeForUser(req.user.id);
  await assertEmployeePermission(req.user.id, employee.salon_id, 'appointments.manage');
  await assertEmployeeBranchAccess(req.user.id, employee.salon_id, employee.branch_id);
  const status = body.decision === 'approve' ? 'confirmed' : 'rejected';
  const result = await pool.query(
    `UPDATE appointments SET status = $1, decision_note = $2, updated_at = NOW()
      WHERE id = $3 AND employee_id = $4 AND status = 'pending'
      RETURNING id, status, starts_at, ends_at`,
    [status, body.reason, appointmentId, employee.id]
  );
  if (!result.rowCount) throw new HttpError(409, 'درخواست پیدا نشد یا قبلاً تعیین تکلیف شده است.', 'APPOINTMENT_NOT_PENDING');
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, 'appointment', $3, $4::jsonb)`,
    [req.user.id, `appointment.${status}`, appointmentId, JSON.stringify({ reason: body.reason })]
  );
  if (status === 'confirmed') {
    const { queueAppointmentEvent } = require('../services/notification-delivery');
    await queueAppointmentEvent(pool, appointmentId, 'booking_confirmed');
  }
  res.json({ appointment: { id: result.rows[0].id, status: result.rows[0].status, startsAt: result.rows[0].starts_at, endsAt: result.rows[0].ends_at } });
});


// Weekly schedule: one row per weekday (0=Sunday ... 6=Saturday).
router.get('/working-hours', async (req, res) => {
  const employee = await getEmployeeForUser(req.user.id);
  const result = await pool.query(
    `SELECT day_of_week, start_time::text, end_time::text, is_working
       FROM working_hours WHERE employee_id = $1 ORDER BY day_of_week`, [employee.id]
  );
  res.json({ workingHours: result.rows.map(r => ({ dayOfWeek: r.day_of_week, startTime: r.start_time.slice(0,5), endTime: r.end_time.slice(0,5), isWorking: r.is_working })) });
});

router.put('/working-hours', async (req, res) => {
  const body = z.object({ days: z.array(z.object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    isWorking: z.boolean()
  })).length(7) }).parse(req.body);
  if (new Set(body.days.map(d => d.dayOfWeek)).size !== 7) throw new HttpError(400, 'برای هر روز هفته دقیقاً یک برنامه لازم است.', 'INVALID_WEEKLY_SCHEDULE');
  for (const day of body.days) if (day.endTime <= day.startTime) throw new HttpError(400, 'ساعت پایان باید بعد از ساعت شروع باشد.', 'INVALID_WORKING_TIME');
  const employee = await getEmployeeForUser(req.user.id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const day of body.days) await client.query(
      `INSERT INTO working_hours (employee_id, day_of_week, start_time, end_time, is_working)
       VALUES ($1,$2,$3::time,$4::time,$5)
       ON CONFLICT (employee_id, day_of_week) DO UPDATE SET start_time=EXCLUDED.start_time, end_time=EXCLUDED.end_time, is_working=EXCLUDED.is_working`,
      [employee.id, day.dayOfWeek, day.startTime, day.endTime, day.isWorking]
    );
    await client.query(`INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata) VALUES ($1,'barber.working_hours.updated','employee',$2,$3::jsonb)`, [req.user.id, employee.id, JSON.stringify({ days: body.days.length })]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  res.json({ ok: true, message: 'برنامه هفتگی ذخیره شد.' });
});

router.get('/time-off', async (req, res) => {
  const employee = await getEmployeeForUser(req.user.id);
  const result = await pool.query(`SELECT id, starts_at, ends_at, reason FROM time_off WHERE employee_id=$1 AND ends_at > NOW() ORDER BY starts_at LIMIT 100`, [employee.id]);
  res.json({ timeOff: result.rows });
});

router.post('/time-off', async (req, res) => {
  const body = z.object({ startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }), reason: z.string().trim().max(250).optional().default('') }).parse(req.body);
  if (new Date(body.endsAt) <= new Date(body.startsAt)) throw new HttpError(400, 'پایان مرخصی باید بعد از شروع آن باشد.', 'INVALID_TIME_OFF_RANGE');
  const employee = await getEmployeeForUser(req.user.id);
  const result = await pool.query(`INSERT INTO time_off (employee_id, starts_at, ends_at, reason) VALUES ($1,$2,$3,$4) RETURNING id, starts_at, ends_at, reason`, [employee.id, body.startsAt, body.endsAt, body.reason]);
  await pool.query(`INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata) VALUES ($1,'barber.time_off.created','time_off',$2,$3::jsonb)`, [req.user.id, result.rows[0].id, JSON.stringify({ employeeId: employee.id })]);
  res.status(201).json({ timeOff: result.rows[0] });
});

router.delete('/time-off/:timeOffId', async (req, res) => {
  const timeOffId = z.string().uuid().parse(req.params.timeOffId);
  const employee = await getEmployeeForUser(req.user.id);
  const result = await pool.query(`DELETE FROM time_off WHERE id=$1 AND employee_id=$2 AND starts_at > NOW() RETURNING id`, [timeOffId, employee.id]);
  if (!result.rowCount) throw new HttpError(404, 'مرخصی پیدا نشد یا زمان آن شروع شده است.', 'TIME_OFF_NOT_FOUND');
  res.json({ ok: true });
});

router.post('/appointments/:appointmentId/complete', async (req, res) => {
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const employee = await getEmployeeForUser(req.user.id);
  await assertEmployeePermission(req.user.id, employee.salon_id, 'appointments.manage');
  await assertEmployeeBranchAccess(req.user.id, employee.salon_id, employee.branch_id);
  const result = await pool.query(`UPDATE appointments SET status='completed', updated_at=NOW() WHERE id=$1 AND employee_id=$2 AND status='confirmed' RETURNING id,status`, [appointmentId, employee.id]);
  if (!result.rowCount) throw new HttpError(409, 'فقط نوبت تأییدشده قابل ثبت به‌عنوان انجام‌شده است.', 'APPOINTMENT_NOT_COMPLETABLE');
  await pool.query(`INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata) VALUES ($1,'appointment.completed','appointment',$2,'{}'::jsonb)`, [req.user.id, appointmentId]);
  res.json({ appointment: result.rows[0] });
});

router.post('/appointments/:appointmentId/no-show', async (req, res) => {
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const employee = await getEmployeeForUser(req.user.id);
  await assertEmployeePermission(req.user.id, employee.salon_id, 'appointments.manage');
  await assertEmployeeBranchAccess(req.user.id, employee.salon_id, employee.branch_id);
  const result = await pool.query(`UPDATE appointments SET status='no_show', updated_at=NOW() WHERE id=$1 AND employee_id=$2 AND status='confirmed' AND ends_at < NOW() RETURNING id,status`, [appointmentId, employee.id]);
  if (!result.rowCount) throw new HttpError(409, 'غیبت فقط برای نوبت تأییدشده‌ای که زمانش گذشته قابل ثبت است.', 'APPOINTMENT_NOT_NO_SHOW');
  await pool.query(`INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata) VALUES ($1,'appointment.no_show','appointment',$2,'{}'::jsonb)`, [req.user.id, appointmentId]);
  res.json({ appointment: result.rows[0] });
});

module.exports = router;
