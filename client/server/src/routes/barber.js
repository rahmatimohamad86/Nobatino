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
    `SELECT e.id, e.salon_id, e.branch_id, e.display_name,
            s.name AS salon_name, s.gender AS salon_gender, s.phone AS salon_phone,
            b.name AS branch_name, b.province AS branch_province, b.city AS branch_city, b.address AS branch_address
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
       COUNT(*) FILTER (WHERE status = 'confirmed' AND (starts_at AT TIME ZONE $2)::date = (NOW() AT TIME ZONE $2)::date)::int AS today_count,
       COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_count
     FROM appointments WHERE employee_id = $1`,
    [employee.id, process.env.TIME_ZONE || 'Asia/Tehran']
  );
  res.json({ employee: { id: employee.id, displayName: employee.display_name, salonId: employee.salon_id, branchId: employee.branch_id, salonName: employee.salon_name, salonGender: employee.salon_gender, salonPhone: employee.salon_phone, branchName: employee.branch_name, province: employee.branch_province, city: employee.branch_city, address: employee.branch_address }, stats: result.rows[0] });
});

router.get('/services', async (req, res) => {
  const employee = await getEmployeeForUser(req.user.id);
  const result = await pool.query(
    `SELECT s.id, s.name, s.description, es.price_toman, es.price_max_toman, es.price_mode,
            es.duration_minutes, es.is_active
       FROM employee_services es JOIN services s ON s.id = es.service_id
      WHERE es.employee_id = $1 AND s.salon_id = $2 ORDER BY s.name`,
    [employee.id, employee.salon_id]
  );
  res.json({ services: result.rows.map((row) => ({
    id: row.id, name: row.name, description: row.description,
    priceToman: Number(row.price_toman), priceMinToman: Number(row.price_toman),
    priceMaxToman: row.price_max_toman == null ? null : Number(row.price_max_toman),
    priceMode: row.price_mode, priceConfigured: row.price_mode === 'consultation' || Number(row.price_toman) > 0,
    durationMinutes: row.duration_minutes, isActive: row.is_active
  })) });
});

const employeePriceSchema = z.object({
  priceMode: z.enum(['fixed', 'approximate', 'consultation']),
  priceMinToman: z.number().int().min(0).max(1000000000),
  priceMaxToman: z.number().int().min(0).max(1000000000).nullable().optional()
}).superRefine((value, context) => {
  if (value.priceMode === 'fixed' && (value.priceMinToman < 1 || (value.priceMaxToman ?? value.priceMinToman) !== value.priceMinToman)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'برای قیمت ثابت فقط یک مبلغ معتبر وارد کن.' });
  }
  if (value.priceMode === 'approximate' && (value.priceMinToman < 1 || !Number.isInteger(value.priceMaxToman) || value.priceMaxToman < value.priceMinToman)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'بازه قیمت تقریبی معتبر نیست؛ مبلغ تا باید بیشتر یا مساوی مبلغ از باشد.' });
  }
  if (value.priceMode === 'consultation' && (value.priceMinToman !== 0 || value.priceMaxToman != null)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'برای حالت پس از مشاوره نیازی به مبلغ نیست.' });
  }
});

router.patch('/services/:serviceId/price', async (req, res) => {
  const body = employeePriceSchema.parse(req.body);
  const serviceId = z.string().uuid().parse(req.params.serviceId);
  const employee = await getEmployeeForUser(req.user.id);
  const priceMax = body.priceMode === 'consultation' ? null : (body.priceMode === 'fixed' ? body.priceMinToman : body.priceMaxToman);
  const result = await pool.query(
    `UPDATE employee_services SET price_toman = $1, price_max_toman = $2, price_mode = $3, updated_at = NOW()
      WHERE employee_id = $4 AND service_id = $5 AND is_active = TRUE
        AND EXISTS (SELECT 1 FROM services s WHERE s.id = $5 AND s.salon_id = $6 AND s.is_active = TRUE)
      RETURNING service_id, price_toman, price_max_toman, price_mode, duration_minutes`,
    [body.priceMinToman, priceMax, body.priceMode, employee.id, serviceId, employee.salon_id]
  );
  if (!result.rowCount) throw new HttpError(404, 'این خدمت برای حساب شما تعریف نشده است.', 'SERVICE_NOT_ASSIGNED');
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, 'employee_service.price_updated', 'service', $2, $3::jsonb)`,
    [req.user.id, serviceId, JSON.stringify({ employeeId: employee.id, priceMode: body.priceMode, priceMinToman: body.priceMinToman, priceMaxToman: priceMax })]
  );
  res.json({ service: { id: result.rows[0].service_id, priceToman: Number(result.rows[0].price_toman), priceMinToman: Number(result.rows[0].price_toman), priceMaxToman: result.rows[0].price_max_toman == null ? null : Number(result.rows[0].price_max_toman), priceMode: result.rows[0].price_mode, durationMinutes: result.rows[0].duration_minutes } });
});


router.delete('/services/:serviceId/price', async (req, res) => {
  const serviceId = z.string().uuid().parse(req.params.serviceId);
  const employee = await getEmployeeForUser(req.user.id);
  const result = await pool.query(
    `UPDATE employee_services SET price_toman = 0, price_max_toman = NULL,
            price_mode = 'consultation', updated_at = NOW()
      WHERE employee_id = $1 AND service_id = $2 AND is_active = TRUE
        AND EXISTS (SELECT 1 FROM services s WHERE s.id = $2 AND s.salon_id = $3 AND s.is_active = TRUE)
      RETURNING service_id`,
    [employee.id, serviceId, employee.salon_id]
  );
  if (!result.rowCount) throw new HttpError(404, 'تعرفه فعال این خدمت پیدا نشد.', 'SERVICE_NOT_ASSIGNED');
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, 'employee_service.price_removed', 'service', $2, $3::jsonb)`,
    [req.user.id, serviceId, JSON.stringify({ employeeId: employee.id, salonId: employee.salon_id })]
  );
  res.json({ serviceId, priceMode: 'consultation', message: 'مبلغ عددی حذف شد؛ خدمت با وضعیت «پس از مشاوره» باقی ماند.' });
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
            a.customer_note, a.total_toman, a.estimated_max_toman, a.has_consultation_price,
            a.pricing_requires_confirmation, a.price_confirmation_status, a.final_total_toman,
            COALESCE(json_agg(json_build_object('name', aps.service_name_snapshot, 'priceToman', aps.price_toman_snapshot,
              'priceMaxToman', aps.price_max_toman_snapshot, 'priceMode', aps.price_mode_snapshot, 'durationMinutes', aps.duration_minutes_snapshot))
              FILTER (WHERE aps.id IS NOT NULL), '[]'::json) AS services
       FROM appointments a LEFT JOIN appointment_services aps ON aps.appointment_id = a.id
      WHERE a.employee_id = $1 ${statusClause}
      GROUP BY a.id ORDER BY a.starts_at ASC LIMIT 200`,
    values
  );
  res.json({ appointments: result.rows.map((row) => ({
    id: row.id, status: row.status, startsAt: row.starts_at, endsAt: row.ends_at,
    customerName: row.customer_name, customerPhone: row.customer_phone,
    note: row.customer_note, totalToman: Number(row.total_toman),
    estimatedMaxToman: row.estimated_max_toman == null ? null : Number(row.estimated_max_toman),
    hasConsultationPrice: row.has_consultation_price, pricingRequiresConfirmation: row.pricing_requires_confirmation,
    priceConfirmationStatus: row.price_confirmation_status, finalTotalToman: row.final_total_toman == null ? null : Number(row.final_total_toman),
    services: row.services
  })) });
});

router.post('/appointments/:appointmentId/decision', async (req, res) => {
  const body = z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(500).optional().default('') }).parse(req.body);
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const employee = await getEmployeeForUser(req.user.id);
  await assertEmployeePermission(req.user.id, employee.salon_id, 'appointments.manage');
  await assertEmployeeBranchAccess(req.user.id, employee.salon_id, employee.branch_id);
  const status = body.decision === 'approve' ? 'confirmed' : 'rejected';
  const eventType = status === 'confirmed' ? 'booking_confirmed' : 'booking_rejected';
  const client = await pool.connect();
  let appointment;
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE appointments SET status = $1, decision_note = $2, updated_at = NOW()
        WHERE id = $3 AND employee_id = $4 AND status = 'pending'
        RETURNING id, status, starts_at, ends_at, customer_user_id, salon_id`,
      [status, body.reason, appointmentId, employee.id]
    );
    if (!result.rowCount) throw new HttpError(409, 'درخواست پیدا نشد یا قبلاً تعیین تکلیف شده است.', 'APPOINTMENT_NOT_PENDING');
    appointment = result.rows[0];
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'appointment', $3, $4::jsonb)`,
      [req.user.id, `appointment.${status}`, appointmentId, JSON.stringify({ reason: body.reason })]
    );
    const { queueAppointmentEvent } = require('../services/notification-delivery');
    await queueAppointmentEvent(client, appointmentId, eventType);
    if (appointment.customer_user_id) {
      const salonResult = await client.query('SELECT name FROM salons WHERE id=$1', [appointment.salon_id]);
      const decisionTitle = status === 'confirmed' ? 'نوبت شما تأیید شد' : 'درخواست نوبت شما رد شد';
      const decisionBody = status === 'confirmed'
        ? `درخواست شما در ${salonResult.rows[0]?.name || 'سالن'} تأیید شد.`
        : `درخواست شما در ${salonResult.rows[0]?.name || 'سالن'} رد شد.${body.reason ? ` توضیح: ${body.reason}` : ''}`;
      await client.query(
        `INSERT INTO notifications(user_id,appointment_id,channel,title,body,status,sent_at)
         VALUES($1,$2,'in_app',$3,$4,'sent',NOW())`,
        [appointment.customer_user_id, appointmentId, decisionTitle, decisionBody]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  res.json({ appointment: { id: appointment.id, status: appointment.status, startsAt: appointment.starts_at, endsAt: appointment.ends_at } });
});


router.post('/appointments/:appointmentId/price-quote', async (req, res) => {
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const body = z.object({ finalTotalToman: z.number().int().min(1).max(1000000000), note: z.string().trim().max(500).optional().default('') }).parse(req.body);
  const employee = await getEmployeeForUser(req.user.id);
  await assertEmployeePermission(req.user.id, employee.salon_id, 'appointments.manage');
  await assertEmployeeBranchAccess(req.user.id, employee.salon_id, employee.branch_id);
  const client = await pool.connect();
  let appointment;
  try {
    await client.query('BEGIN');
    const current = await client.query(
      `SELECT id, customer_user_id, status, total_toman, estimated_max_toman,
              has_consultation_price, price_confirmation_status
         FROM appointments WHERE id=$1 AND employee_id=$2 FOR UPDATE`,
      [appointmentId, employee.id]
    );
    if (!current.rowCount) throw new HttpError(404, 'نوبت پیدا نشد.', 'APPOINTMENT_NOT_FOUND');
    const row = current.rows[0];
    if (row.status !== 'confirmed' || !['not_set', 'awaiting_customer'].includes(row.price_confirmation_status)) {
      throw new HttpError(409, 'فقط نوبت تأییدشده‌ای که قیمت آن نیازمند اعلام مبلغ نهایی است قابل قیمت‌گذاری است.', 'PRICE_QUOTE_NOT_ALLOWED');
    }
    if (body.finalTotalToman < Number(row.total_toman)) {
      throw new HttpError(400, 'مبلغ نهایی نمی‌تواند از حداقل برآورد اولیه کمتر باشد.', 'FINAL_PRICE_BELOW_ESTIMATE');
    }
    if (!row.has_consultation_price && row.estimated_max_toman != null && body.finalTotalToman > Number(row.estimated_max_toman)) {
      throw new HttpError(400, 'مبلغ نهایی از سقف بازه تقریبی بیشتر است؛ در صورت نیاز بازه خدمت را در تعرفه اصلاح کنید.', 'FINAL_PRICE_ABOVE_ESTIMATE');
    }
    const updated = await client.query(
      `UPDATE appointments SET final_total_toman=$1, final_price_note=$2,
              price_confirmation_status='awaiting_customer', final_price_set_at=NOW(), updated_at=NOW()
        WHERE id=$3 RETURNING id, final_total_toman, price_confirmation_status`,
      [body.finalTotalToman, body.note, appointmentId]
    );
    appointment = updated.rows[0];
    await client.query(
      `INSERT INTO audit_logs (actor_user_id,action,entity_type,entity_id,metadata)
       VALUES ($1,'appointment.final_price_quoted','appointment',$2,$3::jsonb)`,
      [req.user.id, appointmentId, JSON.stringify({ finalTotalToman: body.finalTotalToman, note: body.note })]
    );
    if (row.customer_user_id) {
      await client.query(
        `INSERT INTO notifications(user_id,appointment_id,channel,title,body,status,sent_at)
         VALUES($1,$2,'in_app','مبلغ نهایی نوبت آماده تأیید است',$3,'sent',NOW())`,
        [row.customer_user_id, appointmentId, `آرایشگر مبلغ نهایی ${body.finalTotalToman.toLocaleString('fa-IR')} تومان را اعلام کرده است. برای ادامه پرداخت و انجام خدمت، آن را در داشبورد خود تأیید کنید.${body.note ? ` توضیح: ${body.note}` : ''}`]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
  res.json({ appointment: { id: appointment.id, finalTotalToman: Number(appointment.final_total_toman), priceConfirmationStatus: appointment.price_confirmation_status } });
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
  const result = await pool.query(`UPDATE appointments SET status='completed', updated_at=NOW()
    WHERE id=$1 AND employee_id=$2 AND status='confirmed'
      AND (pricing_requires_confirmation=FALSE OR price_confirmation_status='confirmed')
    RETURNING id,status`, [appointmentId, employee.id]);
  if (!result.rowCount) throw new HttpError(409, 'فقط نوبت تأییدشده با مبلغ نهایی مورد تأیید مشتری قابل ثبت به‌عنوان انجام‌شده است.', 'APPOINTMENT_NOT_COMPLETABLE');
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


// Customer history is scoped to the signed-in employee and their assigned branch.
router.get('/customers', async (req, res) => {
  const employee = await getEmployeeForUser(req.user.id);
  await assertEmployeePermission(req.user.id, employee.salon_id, 'customers.view');
  await assertEmployeeBranchAccess(req.user.id, employee.salon_id, employee.branch_id);
  const query = z.string().trim().max(80).optional().default('').parse(req.query.q || '');
  const phoneQuery = require('../services/barber-reporting').normalizePhoneDigits(query);
  const result = await pool.query(
    `SELECT a.customer_phone,
            (ARRAY_AGG(a.customer_name ORDER BY a.starts_at DESC))[1] AS customer_name,
            COUNT(*)::int AS appointments_count,
            COUNT(*) FILTER (WHERE a.status='completed')::int AS completed_count,
            COUNT(*) FILTER (WHERE a.status='pending')::int AS pending_count,
            COALESCE(SUM(a.total_toman) FILTER (WHERE a.status='completed'),0)::bigint AS completed_value_toman,
            MAX(a.starts_at) AS last_visit_at
       FROM appointments a
      WHERE a.employee_id=$1 AND a.branch_id=$2
        AND ($3 = '' OR a.customer_name ILIKE '%' || $3 || '%'
          OR ($4 <> '' AND regexp_replace(translate(a.customer_phone, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^0-9]', '', 'g') LIKE '%' || $4 || '%'))
      GROUP BY a.customer_phone
      ORDER BY MAX(a.starts_at) DESC
      LIMIT 100`,
    [employee.id, employee.branch_id, query, phoneQuery]
  );
  res.json({ customers: result.rows.map(row => ({
    phone: row.customer_phone,
    name: row.customer_name,
    appointmentsCount: row.appointments_count,
    completedCount: row.completed_count,
    pendingCount: row.pending_count,
    completedValueToman: Number(row.completed_value_toman),
    lastVisitAt: row.last_visit_at
  })) });
});

router.get('/customers/:phone/history', async (req, res) => {
  const employee = await getEmployeeForUser(req.user.id);
  await assertEmployeePermission(req.user.id, employee.salon_id, 'customers.view');
  await assertEmployeeBranchAccess(req.user.id, employee.salon_id, employee.branch_id);
  const { normalizePhoneDigits, isValidPhoneDigits } = require('../services/barber-reporting');
  const phoneDigits = normalizePhoneDigits(req.params.phone);
  if (!isValidPhoneDigits(phoneDigits)) throw new HttpError(400, 'شماره تماس معتبر نیست.', 'INVALID_CUSTOMER_PHONE');
  const result = await pool.query(
    `SELECT a.id, a.status, a.starts_at, a.ends_at, a.customer_name, a.customer_phone,
            a.customer_note, a.total_toman,
            COALESCE(json_agg(json_build_object(
              'name', aps.service_name_snapshot,
              'priceToman', aps.price_toman_snapshot,
              'durationMinutes', aps.duration_minutes_snapshot
            ) ORDER BY aps.position) FILTER (WHERE aps.id IS NOT NULL), '[]'::json) AS services,
            COALESCE(pay.paid_toman,0)::bigint AS paid_toman,
            COALESCE(pay.refunded_toman,0)::bigint AS refunded_toman
       FROM appointments a
       LEFT JOIN appointment_services aps ON aps.appointment_id=a.id
       LEFT JOIN LATERAL (
         SELECT COALESCE(SUM(amount_toman) FILTER (WHERE status='paid'),0)::bigint AS paid_toman,
                COALESCE(SUM(amount_toman) FILTER (WHERE status='refunded'),0)::bigint AS refunded_toman
           FROM appointment_payments WHERE appointment_id=a.id
       ) pay ON TRUE
      WHERE a.employee_id=$1 AND a.branch_id=$2
        AND regexp_replace(translate(a.customer_phone, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^0-9]', '', 'g')=$3
      GROUP BY a.id, pay.paid_toman, pay.refunded_toman
      ORDER BY a.starts_at DESC
      LIMIT 100`,
    [employee.id, employee.branch_id, phoneDigits]
  );
  if (!result.rowCount) throw new HttpError(404, 'سوابقی برای این مشتری در نوبت‌های شما پیدا نشد.', 'CUSTOMER_HISTORY_NOT_FOUND');
  const rows = result.rows;
  const first = rows[0];
  res.json({
    customer: { name: first.customer_name, phone: first.customer_phone, appointmentsCount: rows.length },
    appointments: rows.map(row => ({
      id: row.id, status: row.status, startsAt: row.starts_at, endsAt: row.ends_at,
      note: row.customer_note, totalToman: Number(row.total_toman),
      paidToman: Number(row.paid_toman), refundedToman: Number(row.refunded_toman),
      services: row.services
    }))
  });
});

// Performance figures are gross completed service value and recorded payments, not salary or commission.
router.get('/reports/performance', async (req, res) => {
  const employee = await getEmployeeForUser(req.user.id);
  await assertEmployeePermission(req.user.id, employee.salon_id, 'reports.view');
  await assertEmployeeBranchAccess(req.user.id, employee.salon_id, employee.branch_id);
  const period = z.enum(['today', 'week', 'month', 'all']).default('month').parse(req.query.period || 'month');
  const timeZone = process.env.TIME_ZONE || 'Asia/Tehran';
  const summary = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE a.status='completed')::int AS completed_count,
       COUNT(*) FILTER (WHERE a.status='pending')::int AS pending_count,
       COUNT(*) FILTER (WHERE a.status='confirmed')::int AS confirmed_count,
       COALESCE(SUM(a.total_toman) FILTER (WHERE a.status='completed'),0)::bigint AS completed_value_toman,
       COALESCE(AVG(a.total_toman) FILTER (WHERE a.status='completed'),0)::numeric(18,2) AS average_ticket_toman
       FROM appointments a
      WHERE a.employee_id=$1 AND a.branch_id=$2
        AND ($3='all'
          OR ($3='today' AND (a.starts_at AT TIME ZONE $4)::date=(NOW() AT TIME ZONE $4)::date)
          OR ($3='week' AND a.starts_at >= NOW() - INTERVAL '7 days')
          OR ($3='month' AND date_trunc('month', a.starts_at AT TIME ZONE $4)=date_trunc('month', NOW() AT TIME ZONE $4)))`,
    [employee.id, employee.branch_id, period, timeZone]
  );
  const payments = await pool.query(
    `SELECT COALESCE(SUM(p.amount_toman) FILTER (WHERE p.status='paid'),0)::bigint AS paid_toman,
            COALESCE(SUM(p.amount_toman) FILTER (WHERE p.status='refunded'),0)::bigint AS refunded_toman
       FROM appointment_payments p JOIN appointments a ON a.id=p.appointment_id
      WHERE a.employee_id=$1 AND a.branch_id=$2
        AND ($3='all'
          OR ($3='today' AND (a.starts_at AT TIME ZONE $4)::date=(NOW() AT TIME ZONE $4)::date)
          OR ($3='week' AND a.starts_at >= NOW() - INTERVAL '7 days')
          OR ($3='month' AND date_trunc('month', a.starts_at AT TIME ZONE $4)=date_trunc('month', NOW() AT TIME ZONE $4)))`,
    [employee.id, employee.branch_id, period, timeZone]
  );
  const services = await pool.query(
    `SELECT aps.service_name_snapshot AS service_name,
            COUNT(DISTINCT a.id)::int AS appointment_count,
            COALESCE(SUM(aps.price_toman_snapshot),0)::bigint AS service_value_toman,
            COALESCE(SUM(aps.duration_minutes_snapshot),0)::int AS duration_minutes
       FROM appointments a JOIN appointment_services aps ON aps.appointment_id=a.id
      WHERE a.employee_id=$1 AND a.branch_id=$2 AND a.status='completed'
        AND ($3='all'
          OR ($3='today' AND (a.starts_at AT TIME ZONE $4)::date=(NOW() AT TIME ZONE $4)::date)
          OR ($3='week' AND a.starts_at >= NOW() - INTERVAL '7 days')
          OR ($3='month' AND date_trunc('month', a.starts_at AT TIME ZONE $4)=date_trunc('month', NOW() AT TIME ZONE $4)))
      GROUP BY aps.service_name_snapshot ORDER BY service_value_toman DESC, service_name ASC LIMIT 20`,
    [employee.id, employee.branch_id, period, timeZone]
  );
  const row = summary.rows[0];
  const paidToman = Number(payments.rows[0].paid_toman);
  const refundedToman = Number(payments.rows[0].refunded_toman);
  res.json({
    period, timeZone,
    summary: {
      completedCount: row.completed_count,
      pendingCount: row.pending_count,
      confirmedCount: row.confirmed_count,
      completedValueToman: Number(row.completed_value_toman),
      paidToman, refundedToman, netRecordedPaymentsToman: paidToman - refundedToman,
      averageTicketToman: Math.round(Number(row.average_ticket_toman))
    },
    services: services.rows.map(service => ({
      name: service.service_name,
      appointmentCount: service.appointment_count,
      serviceValueToman: Number(service.service_value_toman),
      durationMinutes: service.duration_minutes
    }))
  });
});

module.exports = router;
