const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { getEmployeeServiceSelection, calculateAvailability } = require('../services/availability');
const { summarizeSelectedServices } = require('../services/service-summary');
const { HttpError } = require('../utils/httpError');
const { DateTime } = require('luxon');
const { appOrigin } = require('../config/env');
const { shouldBlockNewCustomer } = require('../services/customerLimit');

const router = express.Router();
const createSchema = z.object({
  salonId: z.string().uuid(),
  branchId: z.string().uuid(),
  employeeId: z.string().uuid(),
  serviceIds: z.array(z.string().uuid()).min(1).max(10),
  startsAt: z.string().datetime({ offset: true }),
  customerName: z.string().trim().min(2).max(120).optional(),
  customerPhone: z.string().trim().regex(/^\+?[0-9۰-۹٠-٩]{10,15}$/).optional(),
  note: z.string().trim().max(1000).optional().default('')
});

router.post('/', requireAuth, async (req, res) => {
  if (req.user.role !== 'customer') throw new HttpError(403, 'برای ثبت نوبت باید با حساب مشتری وارد شوید.', 'CUSTOMER_ACCOUNT_REQUIRED');
  const data = createSchema.parse(req.body);
  const serviceIds = [...new Set(data.serviceIds)];
  if (serviceIds.length !== data.serviceIds.length) throw new HttpError(400, 'خدمت تکراری در درخواست وجود دارد.', 'DUPLICATE_SERVICE');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const customerResult = await client.query(
      `SELECT full_name, phone, gender FROM users
        WHERE id=$1 AND role='customer' AND is_active=TRUE FOR SHARE`,
      [req.user.id]
    );
    if (!customerResult.rowCount) throw new HttpError(401, 'پروفایل مشتری فعال پیدا نشد. دوباره وارد حساب شوید.', 'CUSTOMER_PROFILE_MISSING');
    const customer = customerResult.rows[0];
    if (!customer.gender) throw new HttpError(409, 'ابتدا جنسیت را در پروفایل مشتری تکمیل کنید.', 'CUSTOMER_GENDER_REQUIRED');

    // Serialize first-time customer acquisition for this salon so concurrent
    // requests cannot exceed the subscription's unique-customer allowance.
    const lockedSalon = await client.query(
      `SELECT id,is_active,is_published FROM salons WHERE id=$1 FOR UPDATE`,
      [data.salonId]
    );
    if (!lockedSalon.rowCount || !lockedSalon.rows[0].is_active || !lockedSalon.rows[0].is_published) {
      throw new HttpError(404, 'این سالن در حال حاضر برای رزرو در دسترس نیست.', 'SALON_NOT_PUBLISHED');
    }

    const employeeResult = await client.query(
      `SELECT e.id, e.salon_id, e.branch_id, s.gender
         FROM employees e
         JOIN salons s ON s.id = e.salon_id AND s.is_active = TRUE
         JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id AND b.is_active = TRUE
        WHERE e.id = $1 AND e.is_active = TRUE
        FOR SHARE OF e, s`,
      [data.employeeId]
    );
    if (!employeeResult.rowCount) throw new HttpError(404, 'آرایشگر فعال پیدا نشد.', 'EMPLOYEE_NOT_FOUND');
    const employee = employeeResult.rows[0];
    if (customer.gender !== employee.gender) {
      throw new HttpError(403, 'فقط سالن متناسب با جنسیت ثبت‌شده در پروفایل شما قابل رزرو است.', 'CUSTOMER_SALON_GENDER_MISMATCH');
    }
    if (employee.salon_id !== data.salonId || employee.branch_id !== data.branchId) {
      throw new HttpError(400, 'سالن یا شعبه با آرایشگر انتخاب‌شده هم‌خوانی ندارد.', 'BOOKING_SCOPE_MISMATCH');
    }

    // Serialize booking attempts per employee; the PostgreSQL exclusion constraint remains the final race-safe guard.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [data.employeeId]);
    const selected = await getEmployeeServiceSelection(data.employeeId, serviceIds, client);
    if (selected.some((item) => item.gender !== employee.gender)) {
      throw new HttpError(400, 'خدمات انتخاب‌شده با نوع سالن هم‌خوانی ندارند.', 'GENDER_MISMATCH');
    }
    const serviceSummary = summarizeSelectedServices(selected);
    const { durationMinutes } = serviceSummary;

    const start = DateTime.fromISO(data.startsAt, { setZone: true });
    if (!start.isValid || start.toUTC() <= DateTime.utc()) throw new HttpError(400, 'زمان شروع نوبت معتبر نیست.', 'INVALID_START_TIME');
    const startUtc = start.toUTC();
    const endUtc = startUtc.plus({ minutes: durationMinutes });
    const date = start.setZone(process.env.TIME_ZONE || 'Asia/Tehran').toISODate();
    const available = await calculateAvailability({
      employeeId: data.employeeId,
      date,
      durationMinutes,
      client
    });
    const slotMatches = available.some((slot) => DateTime.fromISO(slot.startsAt).toMillis() === startUtc.toMillis());
    if (!slotMatches) throw new HttpError(409, 'این زمان در حال حاضر آزاد نیست. ساعت دیگری انتخاب کنید.', 'SLOT_UNAVAILABLE');

    const customerLink = await client.query(
      'SELECT 1 FROM salon_customers WHERE salon_id=$1 AND customer_user_id=$2',
      [data.salonId, req.user.id]
    );
    if (!customerLink.rowCount) {
      const countResult = await client.query(
        'SELECT COUNT(*)::int AS total FROM salon_customers WHERE salon_id=$1',
        [data.salonId]
      );
      const activePlan = await client.query(
        `SELECT p.max_customers,p.name FROM subscriptions sub
          JOIN subscription_plans p ON p.id=sub.plan_id
         WHERE sub.salon_id=$1 AND sub.status='active' AND sub.starts_at<=NOW() AND sub.ends_at>NOW()
         ORDER BY sub.created_at DESC LIMIT 1`,
        [data.salonId]
      );
      let maxCustomers;
      let planName;
      if (activePlan.rowCount) {
        maxCustomers = activePlan.rows[0].max_customers == null ? null : Number(activePlan.rows[0].max_customers);
        planName = activePlan.rows[0].name;
      } else {
        const basePlan = await client.query(
          `SELECT max_customers,name FROM subscription_plans
            WHERE name IN ('پایه','پایه‌ای','Basic') AND is_active=TRUE
            ORDER BY CASE WHEN name='پایه' THEN 0 ELSE 1 END LIMIT 1`
        );
        maxCustomers = basePlan.rowCount && basePlan.rows[0].max_customers != null
          ? Number(basePlan.rows[0].max_customers) : 20;
        planName = basePlan.rows[0]?.name || 'پایه';
      }
      if (shouldBlockNewCustomer({ currentCount: Number(countResult.rows[0].total), maxCustomers, alreadyLinked: false })) {
        throw new HttpError(409,
          `ظرفیت مشتریان این سالن در پلن «${planName}» تکمیل شده است. مدیر سالن باید اشتراک را ارتقا دهد.`,
          'SALON_CUSTOMER_LIMIT_REACHED');
      }
      await client.query(
        `INSERT INTO salon_customers(salon_id,customer_user_id,first_booking_at,last_booking_at)
         VALUES($1,$2,NOW(),NOW()) ON CONFLICT(salon_id,customer_user_id)
         DO UPDATE SET last_booking_at=NOW()`,
        [data.salonId, req.user.id]
      );
    } else {
      await client.query(
        'UPDATE salon_customers SET last_booking_at=NOW() WHERE salon_id=$1 AND customer_user_id=$2',
        [data.salonId, req.user.id]
      );
    }

    const subtotal = serviceSummary.subtotalToman;
    const appointmentResult = await client.query(
      `INSERT INTO appointments
         (customer_user_id, salon_id, branch_id, employee_id, status,
          starts_at, ends_at, customer_name, customer_phone, customer_note,
          subtotal_toman, discount_toman, total_toman, estimated_max_toman,
          has_consultation_price, pricing_requires_confirmation, price_confirmation_status)
       VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7, $8, $9, $10, 0, $10, $11, $12, $13, $14)
       RETURNING id, status, starts_at, ends_at, total_toman, estimated_max_toman,
                 has_consultation_price, pricing_requires_confirmation, price_confirmation_status`,
      [req.user.id, data.salonId, data.branchId, data.employeeId, startUtc.toISO(), endUtc.toISO(), customer.full_name, customer.phone, data.note, subtotal,
        serviceSummary.maximumToman, serviceSummary.hasConsultation, serviceSummary.hasApproximate || serviceSummary.hasConsultation,
        (serviceSummary.hasApproximate || serviceSummary.hasConsultation) ? 'not_set' : 'not_required']
    );
    const appointment = appointmentResult.rows[0];
    for (let index = 0; index < selected.length; index += 1) {
      const item = selected[index];
      await client.query(
        `INSERT INTO appointment_services
           (appointment_id, service_id, service_name_snapshot, price_toman_snapshot,
            price_max_toman_snapshot, price_mode_snapshot, duration_minutes_snapshot, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [appointment.id, item.service_id, item.name, item.price_toman, item.price_max_toman, item.price_mode, item.duration_minutes, index]
      );
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, 'appointment.created', 'appointment', $2, $3::jsonb)`,
      [req.user?.id || null, appointment.id, JSON.stringify({ status: 'pending', estimatedTotalMinToman: subtotal, estimatedTotalMaxToman: serviceSummary.maximumToman, hasConsultation: serviceSummary.hasConsultation, hasApproximate: serviceSummary.hasApproximate })]
    );
    const salonInfo = await client.query('SELECT name FROM salons WHERE id=$1', [data.salonId]);
    const { templates, renderTemplate, normalizePhone } = require('../services/notifications');
    const setting = await client.query("SELECT message_template,is_enabled FROM salon_notification_settings WHERE salon_id=$1 AND event_type='booking_received'", [data.salonId]);
    if (!setting.rowCount || setting.rows[0].is_enabled) {
      const message = renderTemplate(setting.rows[0]?.message_template || templates.booking_received, { salon: salonInfo.rows[0]?.name || 'نوبتینو', date: start.setZone(process.env.TIME_ZONE || 'Asia/Tehran').toFormat('yyyy/LL/dd'), time: start.setZone(process.env.TIME_ZONE || 'Asia/Tehran').toFormat('HH:mm') });
      await client.query(`INSERT INTO notification_outbox(salon_id,appointment_id,event_type,recipient,message) VALUES($1,$2,'booking_received',$3,$4)`, [data.salonId, appointment.id, normalizePhone(customer.phone), message]);
    }
    await client.query(
      `INSERT INTO notifications(user_id,appointment_id,channel,title,body,status,sent_at)
       VALUES($1,$2,'in_app','درخواست نوبت ثبت شد',$3,'sent',NOW())`,
      [req.user.id, appointment.id, `درخواست شما برای ${salonInfo.rows[0]?.name || 'سالن'} ثبت شد و در انتظار تأیید آرایشگر است.`]
    );
    await client.query('COMMIT');
    res.status(201).json({
      appointment: {
        id: appointment.id, status: appointment.status,
        startsAt: appointment.starts_at, endsAt: appointment.ends_at,
        totalToman: Number(appointment.total_toman),
        estimatedTotalMinToman: Number(appointment.total_toman),
        estimatedTotalMaxToman: serviceSummary.maximumToman,
        hasConsultation: serviceSummary.hasConsultation,
        hasApproximate: serviceSummary.hasApproximate,
        pricingRequiresConfirmation: appointment.pricing_requires_confirmation,
        priceConfirmationStatus: appointment.price_confirmation_status,
        durationMinutes,
        message: 'درخواست نوبت ارسال شد و تا تأیید آرایشگر قطعی نیست. قیمت‌های تقریبی‌اند و مبلغ نهایی پیش از شروع خدمت اعلام می‌شود.'
      }
    });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23P01') throw new HttpError(409, 'این زمان با نوبت دیگری تداخل دارد. ساعت دیگری انتخاب کنید.', 'SLOT_CONFLICT');
    throw error;
  } finally {
    client.release();
  }
});

// Customer must approve the final quoted total for approximate/consultation services before payment or service completion.
router.post('/:appointmentId/price-decision', requireAuth, async (req, res) => {
  if (req.user.role !== 'customer') throw new HttpError(403, 'این عملیات مخصوص مشتریان است.', 'FORBIDDEN');
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const { decision } = z.object({ decision: z.enum(['confirm', 'reject']) }).parse(req.body);
  const client = await pool.connect();
  let resultRow;
  try {
    await client.query('BEGIN');
    const current = await client.query(
      `SELECT id, status, price_confirmation_status, final_total_toman, discount_toman,
              employee_id, salon_id
         FROM appointments
        WHERE id=$1 AND customer_user_id=$2
        FOR UPDATE`,
      [appointmentId, req.user.id]
    );
    if (!current.rowCount || current.rows[0].price_confirmation_status !== 'awaiting_customer') {
      throw new HttpError(409, 'مبلغ نهایی در انتظار تأیید پیدا نشد یا قبلاً تعیین تکلیف شده است.', 'PRICE_QUOTE_NOT_PENDING');
    }
    const appointment = current.rows[0];
    if (appointment.status !== 'confirmed') throw new HttpError(409, 'برای این نوبت امکان تأیید مبلغ وجود ندارد.', 'APPOINTMENT_NOT_CONFIRMED');
    const accepted = decision === 'confirm';
    if (accepted) {
      const finalTotal = Number(appointment.final_total_toman);
      await client.query(
        `UPDATE appointments
            SET subtotal_toman=$1, total_toman=$1, price_confirmation_status='confirmed',
                final_price_confirmed_at=NOW(), updated_at=NOW()
          WHERE id=$2`,
        [finalTotal, appointmentId]
      );
    } else {
      await client.query(
        `UPDATE appointments
            SET status='cancelled', price_confirmation_status='rejected',
                decision_note='مبلغ نهایی توسط مشتری تأیید نشد.', updated_at=NOW()
          WHERE id=$1`,
        [appointmentId]
      );
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'appointment', $3, $4::jsonb)`,
      [req.user.id, accepted ? 'appointment.price_confirmed_by_customer' : 'appointment.price_rejected_by_customer', appointmentId,
        JSON.stringify({ finalTotalToman: Number(appointment.final_total_toman) })]
    );
    const barber = await client.query('SELECT user_id FROM employees WHERE id=$1', [appointment.employee_id]);
    if (barber.rowCount) {
      await client.query(
        `INSERT INTO notifications(user_id,appointment_id,channel,title,body,status,sent_at)
         VALUES($1,$2,'in_app',$3,$4,'sent',NOW())`,
        [barber.rows[0].user_id, appointmentId,
          accepted ? 'مبلغ نهایی تأیید شد' : 'مبلغ نهایی تأیید نشد',
          accepted ? 'مشتری مبلغ نهایی خدمت را تأیید کرد؛ امکان ادامه فرایند پرداخت و انجام خدمت وجود دارد.' : 'مشتری مبلغ نهایی را نپذیرفت؛ درخواست نوبت لغو شد.']
      );
    }
    resultRow = { id: appointmentId, decision, finalTotalToman: Number(appointment.final_total_toman) };
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
  res.json({ appointment: resultRow, message: decision === 'confirm' ? 'مبلغ نهایی تأیید شد.' : 'مبلغ نهایی رد شد و درخواست نوبت لغو شد.' });
});

// Customer may change the time only while the request is pending and in the future.
router.post('/:appointmentId/reschedule', requireAuth, async (req, res) => {
  if (req.user.role !== 'customer') throw new HttpError(403, 'این عملیات مخصوص مشتریان است.', 'FORBIDDEN');
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const body = z.object({ startsAt: z.string().datetime({ offset: true }) }).parse(req.body);
  const start = DateTime.fromISO(body.startsAt, { setZone: true });
  if (!start.isValid || start.toUTC() <= DateTime.utc()) throw new HttpError(400, 'زمان جدید باید در آینده باشد.', 'INVALID_START_TIME');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query(
      `SELECT id, employee_id, status, starts_at, ends_at,
              EXTRACT(EPOCH FROM (ends_at - starts_at)) / 60 AS duration_minutes
         FROM appointments WHERE id = $1 AND customer_user_id = $2 FOR UPDATE`,
      [appointmentId, req.user.id]
    );
    if (!current.rowCount || current.rows[0].status !== 'pending' || new Date(current.rows[0].starts_at) <= new Date()) {
      throw new HttpError(409, 'فقط درخواست‌های در انتظار و آینده قابل تغییر زمان هستند.', 'APPOINTMENT_NOT_RESCHEDULABLE');
    }
    const appointment = current.rows[0];
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [appointment.employee_id]);
    const durationMinutes = Number(appointment.duration_minutes);
    const end = start.toUTC().plus({ minutes: durationMinutes });
    const date = start.setZone(process.env.TIME_ZONE || 'Asia/Tehran').toISODate();
    const slots = await calculateAvailability({ employeeId: appointment.employee_id, date, durationMinutes, excludeAppointmentId: appointmentId, client });
    if (!slots.some(slot => DateTime.fromISO(slot.startsAt).toMillis() === start.toUTC().toMillis())) {
      throw new HttpError(409, 'زمان انتخابی آزاد نیست یا با برنامه کاری و مرخصی آرایشگر هم‌خوانی ندارد.', 'SLOT_UNAVAILABLE');
    }
    const updated = await client.query(
      `UPDATE appointments SET starts_at=$1, ends_at=$2, updated_at=NOW()
        WHERE id=$3 AND customer_user_id=$4 AND status='pending'
        RETURNING id,status,starts_at,ends_at,total_toman`,
      [start.toUTC().toISO(), end.toISO(), appointmentId, req.user.id]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1,'appointment.rescheduled_by_customer','appointment',$2,$3::jsonb)`,
      [req.user.id, appointmentId, JSON.stringify({ startsAt: updated.rows[0].starts_at })]
    );
    await client.query('COMMIT');
    res.json({ appointment: { id: updated.rows[0].id, status: updated.rows[0].status, startsAt: updated.rows[0].starts_at, endsAt: updated.rows[0].ends_at, totalToman: Number(updated.rows[0].total_toman) } });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23P01') throw new HttpError(409, 'این زمان با نوبت دیگری تداخل دارد.', 'SLOT_CONFLICT');
    throw error;
  } finally { client.release(); }
});

router.post('/:appointmentId/cancel', requireAuth, async (req, res) => {
  if (req.user.role !== 'customer') throw new HttpError(403, 'این عملیات مخصوص مشتریان است.', 'FORBIDDEN');
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE appointments
          SET status = 'cancelled', updated_at = NOW()
        WHERE id = $1 AND customer_user_id = $2 AND status = 'pending' AND starts_at > NOW()
        RETURNING id, status, starts_at`,
      [appointmentId, req.user.id]
    );
    if (!result.rowCount) throw new HttpError(409, 'این نوبت پیدا نشد یا امکان لغو آن وجود ندارد. فقط درخواست‌های در انتظار و آینده قابل لغو هستند.', 'APPOINTMENT_NOT_CANCELLABLE');
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, 'appointment.cancelled_by_customer', 'appointment', $2, '{}'::jsonb)`,
      [req.user.id, appointmentId]
    );
    const { queueAppointmentEvent } = require('../services/notification-delivery');
    await queueAppointmentEvent(client, appointmentId, 'booking_cancelled');
    await client.query('COMMIT');
    res.json({ appointment: { id: result.rows[0].id, status: result.rows[0].status, startsAt: result.rows[0].starts_at } });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});



// Customer-initiated online payment for an appointment. Appointment payments are
// deliberately separate from salon subscription payments.
const appointmentGatewayMerchant = () => process.env.ZARINPAL_MERCHANT_ID || '';
const appointmentGatewayBase = () => process.env.ZARINPAL_SANDBOX === 'true'
  ? 'https://sandbox.zarinpal.com/pg/v4/payment'
  : 'https://api.zarinpal.com/pg/v4/payment';
const appointmentPaymentPage = () => process.env.ZARINPAL_SANDBOX === 'true'
  ? 'https://sandbox.zarinpal.com/pg/StartPay/'
  : 'https://www.zarinpal.com/pg/StartPay/';
async function appointmentGatewayRequest(endpoint, payload) {
  const response = await fetch(`${appointmentGatewayBase()}${endpoint}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new HttpError(502, 'ارتباط با زرین‌پال برقرار نشد.', 'GATEWAY_HTTP_ERROR');
  return result;
}
function appointmentPaymentResultPage(success, message, reference = '') {
  const safe = String(message).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ref = reference ? `<p>شماره پیگیری: <b>${String(reference).replace(/[^0-9]/g, '')}</b></p>` : '';
  return `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>پرداخت نوبت نوبتینو</title><body style="font-family:tahoma;background:#eef2f7;padding:28px;text-align:center"><main style="max-width:520px;margin:8vh auto;background:white;padding:30px;border-radius:20px"><h2>${success ? 'پرداخت موفق' : 'پرداخت ناموفق'}</h2><p>${safe}</p>${ref}<a href="${appOrigin.replace(/\/$/,'')}/customer.html">بازگشت به نوبتینو</a></main></body></html>`;
}

router.post('/:appointmentId/payments/zarinpal/request', requireAuth, async (req, res) => {
  if (req.user.role !== 'customer') throw new HttpError(403, 'این عملیات مخصوص مشتریان است.', 'FORBIDDEN');
  if (!appointmentGatewayMerchant()) throw new HttpError(503, 'تنظیمات زرین‌پال روی سرور کامل نشده است.', 'GATEWAY_NOT_CONFIGURED');
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const body = z.object({ amountToman: z.number().int().positive().max(1000000000) }).parse(req.body);
  const client = await pool.connect();
  let payment;
  try {
    await client.query('BEGIN');
    const ap = await client.query(`SELECT id,total_toman,status,pricing_requires_confirmation,price_confirmation_status FROM appointments
      WHERE id=$1 AND customer_user_id=$2 FOR UPDATE`, [appointmentId, req.user.id]);
    if (!ap.rowCount) throw new HttpError(404, 'نوبت پیدا نشد یا متعلق به این حساب نیست.', 'APPOINTMENT_NOT_FOUND');
    if (['cancelled'].includes(ap.rows[0].status)) throw new HttpError(409, 'برای نوبت لغوشده امکان پرداخت وجود ندارد.', 'APPOINTMENT_CANCELLED');
    if (ap.rows[0].pricing_requires_confirmation && ap.rows[0].price_confirmation_status !== 'confirmed') {
      throw new HttpError(409, 'ابتدا باید مبلغ نهایی را در داشبورد مشتری تأیید کنید.', 'PRICE_CONFIRMATION_REQUIRED');
    }
    // Abandoned gateway attempts must not reserve the customer's balance forever.
    await client.query(`UPDATE appointment_payments SET status='failed'
      WHERE appointment_id=$1 AND status='pending' AND created_at < NOW() - INTERVAL '30 minutes'`, [appointmentId]);
    const sums = await client.query(`SELECT COALESCE(SUM(amount_toman),0)::bigint AS reserved
      FROM appointment_payments WHERE appointment_id=$1 AND status IN ('paid','pending')`, [appointmentId]);
    const remaining = Number(ap.rows[0].total_toman) - Number(sums.rows[0].reserved);
    if (body.amountToman > remaining) throw new HttpError(409, 'مبلغ درخواستی از مانده قابل پرداخت بیشتر است.', 'PAYMENT_EXCEEDS_BALANCE');
    const created = await client.query(`INSERT INTO appointment_payments
      (appointment_id,amount_toman,method,status) VALUES($1,$2,'online','pending')
      RETURNING id,amount_toman`, [appointmentId, body.amountToman]);
    payment = created.rows[0];
    await client.query(`INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
      VALUES($1,'appointment.payment_requested','appointment_payment',$2,$3::jsonb)`,
      [req.user.id, payment.id, JSON.stringify({ appointmentId, amountToman: body.amountToman })]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK'); throw error;
  } finally { client.release(); }

  const callbackUrl = `${appOrigin.replace(/\/$/, '')}/api/appointments/zarinpal/callback`;
  let gateway;
  try {
    gateway = await appointmentGatewayRequest('/request.json', {
      merchant_id: appointmentGatewayMerchant(), amount: Number(payment.amount_toman) * 10,
      currency: 'IRR', description: 'پرداخت هزینه نوبت در نوبتینو', callback_url: callbackUrl,
      metadata: { payment_id: payment.id, appointment_id: appointmentId }
    });
  } catch (error) {
    await pool.query("UPDATE appointment_payments SET status='failed' WHERE id=$1 AND status='pending'", [payment.id]);
    throw error;
  }
  const data = gateway.data || {};
  if (data.code !== 100 || !data.authority) {
    await pool.query("UPDATE appointment_payments SET status='failed' WHERE id=$1 AND status='pending'", [payment.id]);
    throw new HttpError(502, 'زرین‌پال درخواست پرداخت نوبت را نپذیرفت.', 'GATEWAY_REQUEST_FAILED');
  }
  const saved = await pool.query(`UPDATE appointment_payments SET gateway_authority=$2,gateway_request_payload=$3::jsonb
    WHERE id=$1 AND status='pending' RETURNING id`, [payment.id, data.authority, JSON.stringify(gateway)]);
  if (!saved.rowCount) throw new HttpError(409, 'وضعیت پرداخت تغییر کرده است.', 'PAYMENT_STATE_CHANGED');
  res.status(200).json({ paymentId: payment.id, authority: data.authority, paymentUrl: appointmentPaymentPage() + encodeURIComponent(data.authority) });
});

router.get('/zarinpal/callback', async (req, res) => {
  const authority = String(req.query.Authority || '');
  if (!authority || authority.length > 80) return res.status(400).send(appointmentPaymentResultPage(false, 'اطلاعات بازگشت از درگاه معتبر نیست.'));
  const found = await pool.query(`SELECT id,appointment_id,amount_toman,status FROM appointment_payments
    WHERE gateway_authority=$1 LIMIT 1`, [authority]);
  if (!found.rowCount) return res.status(404).send(appointmentPaymentResultPage(false, 'پرداخت پیدا نشد.'));
  const payment = found.rows[0];
  if (payment.status === 'paid') return res.send(appointmentPaymentResultPage(true, 'این پرداخت قبلاً تأیید شده است.', payment.provider_reference || ''));
  if (String(req.query.Status || '') !== 'OK') {
    await pool.query("UPDATE appointment_payments SET status='failed' WHERE id=$1 AND status='pending'", [payment.id]);
    return res.send(appointmentPaymentResultPage(false, 'پرداخت انجام نشد یا توسط کاربر لغو شد.'));
  }
  if (!appointmentGatewayMerchant()) return res.status(503).send(appointmentPaymentResultPage(false, 'تنظیمات درگاه کامل نیست.'));
  const verification = await appointmentGatewayRequest('/verify.json', {
    merchant_id: appointmentGatewayMerchant(), amount: Number(payment.amount_toman) * 10, authority
  });
  const data = verification.data || {};
  if (![100, 101].includes(data.code)) {
    await pool.query("UPDATE appointment_payments SET status='failed',gateway_verify_payload=$2::jsonb WHERE id=$1 AND status='pending'", [payment.id, JSON.stringify(verification)]);
    return res.status(402).send(appointmentPaymentResultPage(false, 'تأیید پرداخت از سوی زرین‌پال انجام نشد.'));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query('SELECT * FROM appointment_payments WHERE id=$1 FOR UPDATE', [payment.id]);
    if (!locked.rowCount) throw new Error('Appointment payment not found');
    if (locked.rows[0].status !== 'paid') {
      if (locked.rows[0].status !== 'pending') throw new HttpError(409, 'وضعیت پرداخت قبلاً تغییر کرده است.', 'PAYMENT_STATE_CHANGED');
      await client.query(`UPDATE appointment_payments SET status='paid',provider_reference=$2,
        gateway_verify_payload=$3::jsonb,paid_at=NOW() WHERE id=$1`,
        [payment.id, String(data.ref_id || ''), JSON.stringify(verification)]);
      await client.query(`INSERT INTO audit_logs(action,entity_type,entity_id,metadata)
        VALUES('appointment.payment_verified','appointment_payment',$1,$2::jsonb)`,
        [payment.id, JSON.stringify({ appointmentId: payment.appointment_id, reference: data.ref_id || null })]);
      const { queueAppointmentEvent } = require('../services/notification-delivery');
      await queueAppointmentEvent(client, payment.appointment_id, 'payment_received');
    }
    await client.query('COMMIT');
    res.send(appointmentPaymentResultPage(true, 'پرداخت نوبت با موفقیت تأیید شد.', data.ref_id || ''));
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
});


router.get('/mine', requireAuth, async (req, res) => {
  if (req.user.role !== 'customer') throw new HttpError(403, 'این بخش مخصوص مشتریان است.', 'FORBIDDEN');
  const result = await pool.query(
    `SELECT a.id, a.status, a.starts_at, a.ends_at, a.total_toman,
            a.estimated_max_toman, a.has_consultation_price, a.pricing_requires_confirmation,
            a.price_confirmation_status, a.final_total_toman, a.final_price_note,
            s.name AS salon_name, e.display_name AS employee_name,
            i.id AS invoice_id, i.invoice_number, i.issued_at AS invoice_issued_at,
            COALESCE(json_agg(json_build_object('name', aps.service_name_snapshot, 'priceToman', aps.price_toman_snapshot,
              'priceMaxToman', aps.price_max_toman_snapshot, 'priceMode', aps.price_mode_snapshot))
              FILTER (WHERE aps.id IS NOT NULL), '[]'::json) AS services
       FROM appointments a
       JOIN salons s ON s.id = a.salon_id
       JOIN employees e ON e.id = a.employee_id
       LEFT JOIN invoices i ON i.appointment_id = a.id
       LEFT JOIN appointment_services aps ON aps.appointment_id = a.id
      WHERE a.customer_user_id = $1
      GROUP BY a.id, s.name, e.display_name, i.id, i.invoice_number, i.issued_at
      ORDER BY a.starts_at DESC LIMIT 100`,
    [req.user.id]
  );
  const ids = result.rows.map(row => row.id);
  const paymentResult = ids.length ? await pool.query(
    `SELECT appointment_id,
            COALESCE(SUM(amount_toman) FILTER (WHERE status='paid'),0)::bigint AS paid_toman,
            COALESCE(SUM(amount_toman) FILTER (WHERE status='pending'),0)::bigint AS pending_toman,
            COALESCE(json_agg(json_build_object(
              'id',id,'amountToman',amount_toman,'status',status,'method',method,
              'reference',provider_reference,'createdAt',created_at,'paidAt',paid_at
            ) ORDER BY created_at DESC) FILTER (WHERE id IS NOT NULL),'[]'::json) AS payments
       FROM appointment_payments WHERE appointment_id = ANY($1::uuid[])
      GROUP BY appointment_id`, [ids]
  ) : { rows: [] };
  const paymentMap = new Map(paymentResult.rows.map(row => [row.appointment_id, row]));
  res.json({ appointments: result.rows.map((row) => {
    const payment = paymentMap.get(row.id);
    const paidToman = Number(payment?.paid_toman || 0);
    const pendingToman = Number(payment?.pending_toman || 0);
    const totalToman = Number(row.total_toman);
    return {
      id: row.id, status: row.status, startsAt: row.starts_at, endsAt: row.ends_at,
      totalToman, estimatedMaxToman: row.estimated_max_toman == null ? null : Number(row.estimated_max_toman),
      hasConsultationPrice: row.has_consultation_price, pricingRequiresConfirmation: row.pricing_requires_confirmation,
      priceConfirmationStatus: row.price_confirmation_status, finalTotalToman: row.final_total_toman == null ? null : Number(row.final_total_toman),
      finalPriceNote: row.final_price_note, paidToman, pendingToman,
      remainingToman: Math.max(0, totalToman - paidToman),
      salonName: row.salon_name, employeeName: row.employee_name,
      invoice: row.invoice_id ? { id: row.invoice_id, number: row.invoice_number, issuedAt: row.invoice_issued_at } : null,
      services: row.services, payments: payment?.payments || []
    };
  }) });
});

module.exports = router;
