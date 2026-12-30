const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { optionalAuth, requireAuth } = require('../middleware/auth');
const { getEmployeeServiceSelection, calculateAvailability } = require('../services/availability');
const { summarizeSelectedServices } = require('../services/service-summary');
const { HttpError } = require('../utils/httpError');
const { DateTime } = require('luxon');
const { getAppointmentPaymentSummary } = require('../services/appointment-payment-summary');
const { appOrigin } = require('../config/env');
const { isConfigured: zarinpalConfigured, requestPayment: requestZarinpalPayment, verifyPayment: verifyZarinpalPayment, startPayUrl: zarinpalStartPayUrl, callbackUrl: zarinpalCallbackUrl } = require('../services/zarinpal');

const router = express.Router();
const createSchema = z.object({
  salonId: z.string().uuid(),
  branchId: z.string().uuid(),
  employeeId: z.string().uuid(),
  serviceIds: z.array(z.string().uuid()).min(1).max(10),
  startsAt: z.string().datetime({ offset: true }),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().regex(/^\+?[0-9۰-۹٠-٩]{10,15}$/),
  finalPriceToman: z.number().int().positive().max(1000000000),
  note: z.string().trim().max(1000).optional().default(''),
  bookForOther: z.boolean().optional().default(false)
});

router.post('/', optionalAuth, async (req, res) => {
  const data = createSchema.parse(req.body);
  const serviceIds = [...new Set(data.serviceIds)];
  if (serviceIds.length !== data.serviceIds.length) throw new HttpError(400, 'خدمت تکراری در درخواست وجود دارد.', 'DUPLICATE_SERVICE');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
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

    const finalPriceToman = data.finalPriceToman;
    const actorUserId = req.user?.role === 'customer' ? req.user.id : null;
    let customerUserId = null;
    let bookingCustomerName = data.customerName;
    let bookingCustomerPhone = data.customerPhone;
    if (req.user?.role === 'customer' && !data.bookForOther) {
      const account = await client.query(
        `SELECT id, full_name, phone
           FROM users
          WHERE id = $1 AND role = 'customer' AND is_active = TRUE
          FOR SHARE`,
        [req.user.id]
      );
      if (!account.rowCount) throw new HttpError(401, 'حساب مشتری فعال نیست. دوباره وارد حساب شو.', 'CUSTOMER_ACCOUNT_INACTIVE');
      customerUserId = account.rows[0].id;
      bookingCustomerName = account.rows[0].full_name;
      bookingCustomerPhone = account.rows[0].phone;
    }
    const appointmentResult = await client.query(
      `INSERT INTO appointments
         (customer_user_id, salon_id, branch_id, employee_id, status,
          starts_at, ends_at, customer_name, customer_phone, customer_note,
          subtotal_toman, discount_toman, total_toman)
       VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7, $8, $9, $10, 0, $10)
       RETURNING id, status, starts_at, ends_at, total_toman`,
      [customerUserId, data.salonId, data.branchId, data.employeeId, startUtc.toISO(), endUtc.toISO(), bookingCustomerName, bookingCustomerPhone, data.note, finalPriceToman]
    );
    const appointment = appointmentResult.rows[0];
    for (let index = 0; index < selected.length; index += 1) {
      const item = selected[index];
      await client.query(
        `INSERT INTO appointment_services
           (appointment_id, service_id, service_name_snapshot, price_toman_snapshot, duration_minutes_snapshot, position)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [appointment.id, item.service_id, item.name, item.price_toman, item.duration_minutes, index]
      );
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, 'appointment.created', 'appointment', $2, $3::jsonb)`,
      [actorUserId, appointment.id, JSON.stringify({ status: 'pending', totalToman: finalPriceToman, bookForOther: data.bookForOther })]
    );
    const salonInfo = await client.query('SELECT name FROM salons WHERE id=$1', [data.salonId]);
    const { templates, renderTemplate, normalizePhone } = require('../services/notifications');
    const setting = await client.query("SELECT message_template,is_enabled FROM salon_notification_settings WHERE salon_id=$1 AND event_type='booking_received'", [data.salonId]);
    if (!setting.rowCount || setting.rows[0].is_enabled) {
      const message = renderTemplate(setting.rows[0]?.message_template || templates.booking_received, { salon: salonInfo.rows[0]?.name || 'نوبتینو', date: start.setZone(process.env.TIME_ZONE || 'Asia/Tehran').toFormat('yyyy/LL/dd'), time: start.setZone(process.env.TIME_ZONE || 'Asia/Tehran').toFormat('HH:mm') });
      await client.query(`INSERT INTO notification_outbox(salon_id,appointment_id,event_type,recipient,message) VALUES($1,$2,'booking_received',$3,$4)`, [data.salonId, appointment.id, normalizePhone(bookingCustomerPhone), message]);
    }
    await client.query('COMMIT');
    res.status(201).json({
      appointment: {
        id: appointment.id, status: appointment.status,
        startsAt: appointment.starts_at, endsAt: appointment.ends_at,
        totalToman: Number(appointment.total_toman), durationMinutes,
        customerAccountLinked: Boolean(customerUserId),
        message: 'درخواست نوبت ارسال شد و تا تأیید آرایشگر قطعی نیست.'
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



// Customer-initiated online payment for an appointment. The amount is stored in Toman
// and converted to Rial only at the gateway boundary. Every callback is verified server-side.
function appointmentPaymentResultPage(success, message, reference = '', appointmentId = '') {
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ref = reference ? `<div class="ref-box"><small>شماره پیگیری زرین‌پال</small><strong>${esc(String(reference).replace(/[^0-9]/g, ''))}</strong></div>` : '';
  const profilePath = `${appOrigin.replace(/\/$/, '')}/customer.html${appointmentId ? `?appointment=${encodeURIComponent(appointmentId)}` : ''}`;
  const safeProfilePath = esc(profilePath);
  const heading = success ? 'پرداخت با موفقیت تأیید شد' : 'پرداخت تکمیل نشد';
  const symbol = success ? '✓' : '!' ;
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#071c35"><title>${heading} | نوبتینو</title><style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(circle at 12% 10%,rgba(35,145,220,.28),transparent 30%),radial-gradient(circle at 90% 90%,rgba(16,190,145,.22),transparent 32%),linear-gradient(145deg,#041321,#082b43 58%,#064b45);font-family:Tahoma,Arial,sans-serif;color:#effcff}
    main{width:min(100%,560px);position:relative;overflow:hidden;padding:clamp(24px,5vw,42px);border:1px solid rgba(161,240,235,.28);border-radius:30px;background:linear-gradient(145deg,rgba(17,70,99,.82),rgba(7,50,59,.76));box-shadow:0 32px 90px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.2);backdrop-filter:blur(26px)}
    .brand{display:flex;align-items:center;gap:10px;color:#c5f8ee;font-weight:900}.brand-mark{display:grid;place-items:center;width:42px;height:42px;overflow:hidden;border-radius:14px;background:linear-gradient(135deg,#2798df,#13b88e);box-shadow:0 8px 24px rgba(26,186,169,.25)}.brand-mark img{width:100%;height:100%;object-fit:cover}
    .result-icon{display:grid;place-items:center;width:78px;height:78px;margin:30px auto 18px;border:1px solid ${success?'rgba(122,250,203,.42)':'rgba(255,189,132,.35)'};border-radius:26px;color:${success?'#b4ffe1':'#ffd4ad'};background:${success?'linear-gradient(145deg,rgba(24,184,137,.32),rgba(35,126,180,.28))':'linear-gradient(145deg,rgba(161,89,61,.28),rgba(87,58,77,.35))'};font-size:38px;box-shadow:0 16px 38px rgba(0,0,0,.2),inset 0 1px 0 rgba(255,255,255,.2)}
    h1{margin:0;text-align:center;font-size:clamp(21px,4vw,27px);line-height:1.7}p{margin:12px 0 0;text-align:center;color:#c0dce2;font-size:14px;line-height:2.1}.ref-box{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:24px 0;padding:15px 17px;border:1px solid rgba(121,225,209,.25);border-radius:17px;background:rgba(1,28,44,.37)}.ref-box small{color:#a7d2d7}.ref-box strong{color:#a2ffdc;font-size:19px;letter-spacing:1px}.actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:27px}.actions a{display:flex;justify-content:center;align-items:center;min-height:50px;padding:11px 15px;border:1px solid rgba(153,232,225,.2);border-radius:15px;color:#dffbf5;text-decoration:none;font-size:13px;font-weight:900;background:rgba(8,41,59,.56)}.actions a.primary{color:#032f3a;border-color:transparent;background:linear-gradient(115deg,#69d8ff,#63edbd);box-shadow:0 12px 25px rgba(26,194,163,.22)}.footer{margin-top:22px;text-align:center;color:#87b6c1;font-size:11px}
    @media(max-width:480px){main{border-radius:23px}.actions{grid-template-columns:1fr}.ref-box{align-items:flex-start;flex-direction:column}}
  </style></head><body><main><div class="brand"><span class="brand-mark"><img src="${esc(appOrigin.replace(/\/$/, '') + '/assets/logo.svg')}" alt="لوگوی نوبتینو"></span><span>نوبتینو</span></div><div class="result-icon">${symbol}</div><h1>${heading}</h1><p>${esc(message)}</p>${ref}<div class="actions"><a class="primary" href="${safeProfilePath}">مشاهده نوبت و وضعیت پرداخت</a><a href="${esc(appOrigin.replace(/\/$/, '') + '/')}">بازگشت به صفحه اصلی</a></div><div class="footer">پرداخت آنلاین از طریق درگاه زرین‌پال · نوبتینو</div></main></body></html>`;
}

function toAsciiDigits(value) {
  return String(value || '').replace(/[۰-۹٠-٩]/g, digit => {
    const fa = '۰۱۲۳۴۵۶۷۸۹'; const ar = '٠١٢٣٤٥٦٧٨٩';
    return String(fa.indexOf(digit) >= 0 ? fa.indexOf(digit) : ar.indexOf(digit));
  });
}

router.post('/:appointmentId/payments/zarinpal/request', requireAuth, async (req, res) => {
  if (req.user.role !== 'customer') throw new HttpError(403, 'این عملیات مخصوص مشتریان است.', 'FORBIDDEN');
  if (!zarinpalConfigured()) throw new HttpError(503, 'کد پذیرنده زرین‌پال در فایل تنظیمات سرور وارد نشده است.', 'GATEWAY_NOT_CONFIGURED');
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  const body = z.object({ amountToman: z.number().int().positive().max(1000000000) }).parse(req.body);
  const client = await pool.connect();
  let payment;
  let customerMeta;
  try {
    await client.query('BEGIN');
    const ap = await client.query(`SELECT a.id,a.total_toman,a.status,a.customer_phone,u.email
      FROM appointments a LEFT JOIN users u ON u.id=a.customer_user_id
      WHERE a.id=$1 AND a.customer_user_id=$2 FOR UPDATE OF a`, [appointmentId, req.user.id]);
    if (!ap.rowCount) throw new HttpError(404, 'نوبت پیدا نشد یا متعلق به این حساب نیست.', 'APPOINTMENT_NOT_FOUND');
    if (['cancelled','rejected'].includes(ap.rows[0].status)) throw new HttpError(409, 'برای نوبت لغوشده یا ردشده امکان پرداخت وجود ندارد.', 'APPOINTMENT_NOT_PAYABLE');
    customerMeta = { mobile: toAsciiDigits(ap.rows[0].customer_phone).replace(/[^0-9+]/g, ''), email: ap.rows[0].email || undefined };

    // Expire abandoned attempts; a still-valid authority can be safely reused after a lost redirect.
    await client.query(`UPDATE appointment_payments SET status='failed'
      WHERE appointment_id=$1 AND status='pending' AND created_at < NOW() - INTERVAL '30 minutes'`, [appointmentId]);
    const reusable = await client.query(`SELECT id,amount_toman,gateway_authority FROM appointment_payments
      WHERE appointment_id=$1 AND status='pending' AND created_at >= NOW() - INTERVAL '30 minutes'
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [appointmentId]);
    if (reusable.rowCount && Number(reusable.rows[0].amount_toman) === body.amountToman) {
      if (!reusable.rows[0].gateway_authority) throw new HttpError(409, 'درخواست پرداخت در حال آماده‌سازی است؛ چند لحظه دیگر دوباره تلاش کنید.', 'PAYMENT_REQUEST_IN_PROGRESS');
      payment = { id: reusable.rows[0].id, amount_toman: reusable.rows[0].amount_toman, authority: reusable.rows[0].gateway_authority, reused: true };
      await client.query('COMMIT');
    } else {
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
    }
  } catch (error) {
    await client.query('ROLLBACK'); throw error;
  } finally { client.release(); }

  if (payment.reused && payment.authority) {
    return res.status(200).json({ paymentId: payment.id, authority: payment.authority, paymentUrl: zarinpalStartPayUrl(payment.authority), reused: true });
  }
  const callbackUrl = zarinpalCallbackUrl('/api/appointments/zarinpal/callback');
  let gateway;
  try {
    gateway = await requestZarinpalPayment({
      amountRial: Number(payment.amount_toman) * 10,
      description: 'پرداخت هزینه نوبت در نوبتینو',
      callbackUrl,
      metadata: { payment_id: payment.id, appointment_id: appointmentId, ...customerMeta }
    });
  } catch (error) {
    await pool.query(`UPDATE appointment_payments SET status='failed',gateway_request_payload=$2::jsonb
      WHERE id=$1 AND status='pending'`, [payment.id, JSON.stringify({ errorCode: error.code || 'GATEWAY_ERROR', message: error.message })]);
    throw error;
  }
  const data = gateway.data || {};
  if (Number(data.code) !== 100 || !data.authority) {
    await pool.query(`UPDATE appointment_payments SET status='failed',gateway_request_payload=$2::jsonb
      WHERE id=$1 AND status='pending'`, [payment.id, JSON.stringify(gateway)]);
    throw new HttpError(502, gateway.errors?.message ? `زرین‌پال: ${String(gateway.errors.message).slice(0,160)}` : 'زرین‌پال درخواست پرداخت نوبت را نپذیرفت.', 'GATEWAY_REQUEST_FAILED');
  }
  const saved = await pool.query(`UPDATE appointment_payments SET gateway_authority=$2,gateway_request_payload=$3::jsonb
    WHERE id=$1 AND status='pending' RETURNING id`, [payment.id, data.authority, JSON.stringify(gateway)]);
  if (!saved.rowCount) throw new HttpError(409, 'وضعیت پرداخت تغییر کرده است؛ فهرست پرداخت‌ها را بررسی کنید.', 'PAYMENT_STATE_CHANGED');
  res.status(200).json({ paymentId: payment.id, authority: data.authority, paymentUrl: zarinpalStartPayUrl(data.authority), reused: false });
});

router.get('/zarinpal/callback', async (req, res) => {
  const authority = String(req.query.Authority || '');
  if (!authority || authority.length > 80) return res.status(400).send(appointmentPaymentResultPage(false, 'اطلاعات بازگشت از درگاه معتبر نیست.'));
  const found = await pool.query(`SELECT id,appointment_id,amount_toman,status,provider_reference FROM appointment_payments
    WHERE gateway_authority=$1 LIMIT 1`, [authority]);
  if (!found.rowCount) return res.status(404).send(appointmentPaymentResultPage(false, 'پرداخت پیدا نشد.'));
  const payment = found.rows[0];
  if (payment.status === 'paid') return res.send(appointmentPaymentResultPage(true, 'این پرداخت قبلاً تأیید شده است.', payment.provider_reference || '', payment.appointment_id));
  if (String(req.query.Status || '').toUpperCase() !== 'OK') {
    await pool.query("UPDATE appointment_payments SET status='failed' WHERE id=$1 AND status='pending'", [payment.id]);
    return res.send(appointmentPaymentResultPage(false, 'پرداخت انجام نشد یا توسط شما لغو شد. در صورت کسر وجه، وضعیت را از پروفایل بررسی کنید.', '', payment.appointment_id));
  }
  if (!zarinpalConfigured()) return res.status(503).send(appointmentPaymentResultPage(false, 'کد پذیرنده زرین‌پال روی سرور تنظیم نشده است.', '', payment.appointment_id));
  let verification;
  try {
    verification = await verifyZarinpalPayment({ amountRial: Number(payment.amount_toman) * 10, authority });
  } catch (error) {
    // Keep the order pending on network/timeouts. A retry of the callback can verify it without creating a second charge.
    return res.status(error.status || 502).send(appointmentPaymentResultPage(false, 'ارتباط برای تأیید نهایی با زرین‌پال موقتاً برقرار نشد. وضعیت پرداخت را از پروفایل بررسی کنید و از پرداخت دوباره خودداری کنید.', '', payment.appointment_id));
  }
  const data = verification.data || {};
  if (![100, 101].includes(Number(data.code))) {
    await pool.query("UPDATE appointment_payments SET status='failed',gateway_verify_payload=$2::jsonb WHERE id=$1 AND status='pending'", [payment.id, JSON.stringify(verification)]);
    return res.status(402).send(appointmentPaymentResultPage(false, 'زرین‌پال پرداخت را تأیید نکرد. در صورت مشاهده کسر وجه، کد پیگیری و وضعیت حساب را بررسی کنید.', '', payment.appointment_id));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query('SELECT * FROM appointment_payments WHERE id=$1 FOR UPDATE', [payment.id]);
    if (!locked.rowCount) throw new Error('Appointment payment not found');
    if (locked.rows[0].status !== 'paid') {
      if (locked.rows[0].status !== 'pending') throw new HttpError(409, 'وضعیت پرداخت قبلاً تغییر کرده است؛ با پشتیبانی تماس بگیرید.', 'PAYMENT_STATE_CHANGED');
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
    res.send(appointmentPaymentResultPage(true, 'پرداخت نوبت با موفقیت از زرین‌پال تأیید شد.', data.ref_id || '', payment.appointment_id));
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
});

router.get('/mine', requireAuth, async (req, res) => {
  if (req.user.role !== 'customer') throw new HttpError(403, 'این بخش مخصوص مشتریان است.', 'FORBIDDEN');
  await pool.query(`UPDATE appointment_payments ap SET status='failed'
    FROM appointments a WHERE ap.appointment_id=a.id AND a.customer_user_id=$1
      AND ap.status='pending' AND ap.created_at < NOW() - INTERVAL '30 minutes'`, [req.user.id]);
  const result = await pool.query(
    `SELECT a.id, a.status, a.starts_at, a.ends_at, a.total_toman,
            a.customer_name, a.customer_phone, a.customer_note,
            s.name AS salon_name, b.name AS branch_name, e.display_name AS employee_name,
            COALESCE(json_agg(json_build_object('name', aps.service_name_snapshot, 'priceToman', aps.price_toman_snapshot))
              FILTER (WHERE aps.id IS NOT NULL), '[]'::json) AS services
       FROM appointments a
       JOIN salons s ON s.id = a.salon_id
       JOIN branches b ON b.id = a.branch_id
       JOIN employees e ON e.id = a.employee_id
       LEFT JOIN appointment_services aps ON aps.appointment_id = a.id
      WHERE a.customer_user_id = $1
      GROUP BY a.id, s.name, b.name, e.display_name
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
    const paymentSummary = getAppointmentPaymentSummary({ totalToman, paidToman, pendingToman });
    return {
      id: row.id, status: row.status, startsAt: row.starts_at, endsAt: row.ends_at,
      customerName: row.customer_name, customerPhone: row.customer_phone, customerNote: row.customer_note,
      totalToman, paidToman, pendingToman,
      ...paymentSummary,
      salonName: row.salon_name, branchName: row.branch_name, employeeName: row.employee_name,
      services: row.services, payments: payment?.payments || []
    };
  }) });
});

module.exports = router;
