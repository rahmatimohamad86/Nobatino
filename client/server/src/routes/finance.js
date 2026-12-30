const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');

const router = express.Router();
router.use(allowRoles('owner', 'salon_manager'));
const uuid = z.string().uuid();

async function ownedSalon(salonId, userId) {
  const result = await pool.query(`SELECT s.id, s.name FROM salons s WHERE s.id=$1 AND (s.owner_user_id=$2 OR EXISTS (SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id=s.id AND sm.manager_user_id=$2))`, [salonId, userId]);
  if (!result.rowCount) throw new HttpError(404, 'سالن پیدا نشد یا دسترسی مالی آن را ندارید.', 'SALON_NOT_FOUND');
  return result.rows[0];
}

router.get('/salons/:salonId/summary', async (req, res) => {
  const salonId = uuid.parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    `SELECT
       COALESCE((SELECT SUM(p.amount_toman) FROM appointment_payments p JOIN appointments a ON a.id=p.appointment_id WHERE a.salon_id=$1 AND p.status='paid'),0)::bigint AS paid_toman,
       COALESCE((SELECT SUM(a.total_toman) FROM appointments a WHERE a.salon_id=$1 AND a.status IN ('confirmed','completed')),0)::bigint AS booked_toman,
       COALESCE((SELECT SUM(a.total_toman) FROM appointments a WHERE a.salon_id=$1 AND a.status IN ('confirmed','completed')) - (SELECT COALESCE(SUM(p.amount_toman),0) FROM appointment_payments p JOIN appointments a ON a.id=p.appointment_id WHERE a.salon_id=$1 AND p.status='paid'),0)::bigint AS outstanding_toman,
       COALESCE((SELECT SUM(amount_toman) FROM expenses WHERE salon_id=$1),0)::bigint AS expenses_toman`, [salonId]
  );
  const row = result.rows[0];
  res.json({ summary: { paidToman: Number(row.paid_toman), bookedToman: Number(row.booked_toman), outstandingToman: Number(row.outstanding_toman), expensesToman: Number(row.expenses_toman), netCashToman: Number(row.paid_toman) - Number(row.expenses_toman) } });
});

router.get('/salons/:salonId/appointments/:appointmentId/payments', async (req, res) => {
  const salonId = uuid.parse(req.params.salonId); const appointmentId = uuid.parse(req.params.appointmentId);
  await ownedSalon(salonId, req.user.id);
  const appointment = await pool.query('SELECT id,total_toman FROM appointments WHERE id=$1 AND salon_id=$2', [appointmentId, salonId]);
  if (!appointment.rowCount) throw new HttpError(404, 'نوبت پیدا نشد.', 'APPOINTMENT_NOT_FOUND');
  const payments = await pool.query('SELECT id,amount_toman,method,status,provider_reference,created_at FROM appointment_payments WHERE appointment_id=$1 ORDER BY created_at DESC', [appointmentId]);
  const paid = payments.rows.filter(p => p.status === 'paid').reduce((s,p) => s + Number(p.amount_toman), 0);
  res.json({ totalToman: Number(appointment.rows[0].total_toman), paidToman: paid, remainingToman: Math.max(0, Number(appointment.rows[0].total_toman)-paid), payments: payments.rows.map(p => ({id:p.id,amountToman:Number(p.amount_toman),method:p.method,status:p.status,reference:p.provider_reference,createdAt:p.created_at})) });
});

router.post('/salons/:salonId/appointments/:appointmentId/payments', async (req, res) => {
  const salonId = uuid.parse(req.params.salonId); const appointmentId = uuid.parse(req.params.appointmentId);
  const body = z.object({ amountToman:z.number().int().positive().max(1000000000), method:z.enum(['cash','deposit','on_site','online']), status:z.enum(['paid','pending']).default('paid'), reference:z.string().trim().max(180).optional() }).parse(req.body);
  await ownedSalon(salonId, req.user.id);
  if (body.method === 'online' && body.status === 'paid') throw new HttpError(400, 'پرداخت آنلاین فقط پس از تأیید درگاه باید ثبت شود؛ فعلاً وضعیت را در انتظار بگذارید.', 'ONLINE_PAYMENT_REQUIRES_GATEWAY');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ap = await client.query('SELECT id,total_toman FROM appointments WHERE id=$1 AND salon_id=$2 FOR UPDATE', [appointmentId,salonId]);
    if (!ap.rowCount) throw new HttpError(404,'نوبت پیدا نشد.','APPOINTMENT_NOT_FOUND');
    const sums = await client.query("SELECT COALESCE(SUM(amount_toman),0)::bigint AS paid FROM appointment_payments WHERE appointment_id=$1 AND status='paid'",[appointmentId]);
    const remaining = Number(ap.rows[0].total_toman)-Number(sums.rows[0].paid);
    if (body.amountToman > remaining) throw new HttpError(409, 'مبلغ پرداختی از مانده فاکتور بیشتر است.', 'PAYMENT_EXCEEDS_BALANCE');
    const result = await client.query('INSERT INTO appointment_payments (appointment_id,amount_toman,method,status,provider_reference) VALUES ($1,$2,$3,$4,$5) RETURNING id,amount_toman,method,status,created_at',[appointmentId,body.amountToman,body.method,body.status,body.reference || null]);
    await client.query('INSERT INTO audit_logs (actor_user_id,action,entity_type,entity_id,metadata) VALUES ($1,$2,\'appointment_payment\',$3,$4::jsonb)',[req.user.id,'payment.recorded',result.rows[0].id,JSON.stringify({appointmentId,amountToman:body.amountToman,method:body.method,status:body.status})]);
    await client.query('COMMIT');
    const p=result.rows[0]; res.status(201).json({payment:{id:p.id,amountToman:Number(p.amount_toman),method:p.method,status:p.status,createdAt:p.created_at},remainingToman:remaining-(body.status==='paid'?body.amountToman:0)});
  } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
});

router.post('/salons/:salonId/appointments/:appointmentId/invoice', async (req,res) => {
  const salonId=uuid.parse(req.params.salonId); const appointmentId=uuid.parse(req.params.appointmentId);
  await ownedSalon(salonId,req.user.id);
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const ap=await client.query('SELECT id,subtotal_toman,discount_toman,total_toman,pricing_requires_confirmation,price_confirmation_status FROM appointments WHERE id=$1 AND salon_id=$2 FOR UPDATE',[appointmentId,salonId]);
    if(!ap.rowCount) throw new HttpError(404,'نوبت پیدا نشد.','APPOINTMENT_NOT_FOUND');
    if(ap.rows[0].pricing_requires_confirmation && ap.rows[0].price_confirmation_status !== 'confirmed') throw new HttpError(409,'ابتدا باید مبلغ نهایی توسط مشتری تأیید شود.','PRICE_CONFIRMATION_REQUIRED');
    let invoice=await client.query('SELECT id,invoice_number,subtotal_toman,discount_toman,total_toman,issued_at FROM invoices WHERE appointment_id=$1',[appointmentId]);
    if(!invoice.rowCount){
      const number=`NB-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${appointmentId.slice(0,8).toUpperCase()}`;
      invoice=await client.query('INSERT INTO invoices (appointment_id,invoice_number,subtotal_toman,discount_toman,total_toman) VALUES ($1,$2,$3,$4,$5) RETURNING id,invoice_number,subtotal_toman,discount_toman,total_toman,issued_at',[appointmentId,number,ap.rows[0].subtotal_toman,ap.rows[0].discount_toman,ap.rows[0].total_toman]);
      await client.query('INSERT INTO audit_logs (actor_user_id,action,entity_type,entity_id,metadata) VALUES ($1,\'invoice.issued\',\'invoice\',$2,$3::jsonb)',[req.user.id,invoice.rows[0].id,JSON.stringify({appointmentId,invoiceNumber:number})]);
    }
    await client.query('COMMIT'); const i=invoice.rows[0];
    res.status(201).json({invoice:{id:i.id,number:i.invoice_number,subtotalToman:Number(i.subtotal_toman),discountToman:Number(i.discount_toman),totalToman:Number(i.total_toman),issuedAt:i.issued_at}});
  } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
});

module.exports=router;
