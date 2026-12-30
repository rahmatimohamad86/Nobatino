const { pool } = require('../db/pool');

const { MAX_ATTEMPTS, REMINDER_HOURS, providerConfig } = require('./sms-provider-config');

async function enqueueUpcomingReminders(db = pool) {
  const result = await db.query(`
    WITH due AS (
      SELECT a.id, a.salon_id, a.customer_phone, a.starts_at, s.name AS salon_name
        FROM appointments a JOIN salons s ON s.id=a.salon_id
       WHERE a.status='confirmed' AND a.reminder_sent_at IS NULL
         AND a.starts_at > NOW()
         AND a.starts_at <= NOW() + ($1::text || ' hours')::interval
       ORDER BY a.starts_at ASC LIMIT 500
       FOR UPDATE OF a SKIP LOCKED
    ), inserted AS (
      INSERT INTO notification_outbox(salon_id,appointment_id,event_type,recipient,message,scheduled_at)
      SELECT d.salon_id,d.id,'booking_reminder',d.customer_phone,
        'یادآوری نوبت شما در ' || d.salon_name || ': ' ||
        to_char(d.starts_at AT TIME ZONE $2,'YYYY/MM/DD') ||
        ' ساعت ' || to_char(d.starts_at AT TIME ZONE $2,'HH24:MI'), NOW()
      FROM due d RETURNING appointment_id
    )
    UPDATE appointments a SET reminder_sent_at=NOW()
     WHERE a.id IN (SELECT appointment_id FROM inserted)
    RETURNING a.id`, [REMINDER_HOURS, process.env.TIME_ZONE || 'Asia/Tehran']);
  return result.rowCount;
}

async function claimNext(db = pool) {
  const result = await db.query(`
    WITH candidate AS (
      SELECT id FROM notification_outbox
       WHERE status='queued' AND scheduled_at <= NOW()
       ORDER BY scheduled_at,created_at FOR UPDATE SKIP LOCKED LIMIT 1
    )
    UPDATE notification_outbox n SET status='processing',attempts=attempts+1
      FROM candidate c WHERE n.id=c.id
      RETURNING n.id,n.recipient,n.message,n.attempts`);
  return result.rows[0] || null;
}

async function deliverOne(db = pool) {
  const config = providerConfig();
  if (!config) return { delivered: false, skipped: true, reason: 'SMS provider is not configured' };
  const item = await claimNext(db);
  if (!item) return { delivered: false, empty: true };
  try {
    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token}`, accept: 'application/json' },
      body: JSON.stringify({ to: item.recipient, message: item.message }),
      signal: AbortSignal.timeout(15000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`SMS provider HTTP ${response.status}`);
    const reference = String(payload.messageId || payload.id || payload.reference || '').slice(0,120);
    await db.query(`UPDATE notification_outbox SET status='sent',sent_at=NOW(),provider_reference=$2,last_error='' WHERE id=$1`, [item.id, reference]);
    return { delivered: true, id: item.id };
  } catch (error) {
    const failed = item.attempts >= MAX_ATTEMPTS;
    const delayMinutes = Math.min(360, 2 ** Math.min(item.attempts, 8));
    await db.query(`UPDATE notification_outbox SET status=$2,scheduled_at=CASE WHEN $2='queued' THEN NOW()+($3::text || ' minutes')::interval ELSE scheduled_at END,last_error=$4 WHERE id=$1`,
      [item.id, failed ? 'failed' : 'queued', delayMinutes, String(error.message || 'Delivery failed').slice(0,1000)]);
    return { delivered: false, id: item.id, retrying: !failed };
  }
}

async function queueAppointmentEvent(db, appointmentId, eventType, extra = {}) {
  const allowed = new Set(['booking_confirmed','booking_rejected','booking_cancelled','payment_received']);
  if (!allowed.has(eventType)) throw new Error('Unsupported appointment notification event');
  const result = await db.query(`
    SELECT a.id,a.salon_id,a.customer_phone,a.starts_at,a.total_toman,s.name AS salon_name,
           COALESCE(ns.message_template,'') AS custom_template, COALESCE(ns.is_enabled,TRUE) AS enabled
      FROM appointments a JOIN salons s ON s.id=a.salon_id
      LEFT JOIN salon_notification_settings ns ON ns.salon_id=a.salon_id AND ns.event_type=$2
     WHERE a.id=$1`, [appointmentId,eventType]);
  if (!result.rowCount || !result.rows[0].enabled) return false;
  const row = result.rows[0];
  const { templates, renderTemplate, normalizePhone } = require('./notifications');
  const { DateTime } = require('luxon');
  const time = DateTime.fromJSDate(new Date(row.starts_at), { zone: 'utc' }).setZone(process.env.TIME_ZONE || 'Asia/Tehran');
  const message = renderTemplate(row.custom_template || templates[eventType], {
    salon: row.salon_name, date: time.toFormat('yyyy/LL/dd'), time: time.toFormat('HH:mm'),
    amount: String(extra.amountToman ?? row.total_toman ?? '')
  });
  await db.query(`INSERT INTO notification_outbox(salon_id,appointment_id,event_type,recipient,message)
    VALUES($1,$2,$3,$4,$5)`, [row.salon_id,row.id,eventType,normalizePhone(row.customer_phone),message]);
  return true;
}

async function runDeliveryCycle(db = pool) {
  await db.query("UPDATE notification_outbox SET status='queued',scheduled_at=NOW() WHERE status='processing' AND created_at < NOW() - INTERVAL '10 minutes'");
  const remindersQueued = await enqueueUpcomingReminders(db);
  const config = providerConfig();
  if (!config) return { remindersQueued, sent: 0, providerConfigured: false };
  let sent = 0;
  for (let i=0; i<50; i+=1) {
    const result = await deliverOne(db);
    if (result.empty) break;
    if (result.delivered) sent += 1;
  }
  return { remindersQueued, sent, providerConfigured: true };
}

module.exports = { MAX_ATTEMPTS, REMINDER_HOURS, providerConfig, enqueueUpcomingReminders, claimNext, deliverOne, queueAppointmentEvent, runDeliveryCycle };
