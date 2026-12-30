const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');
const { TERM_MONTHS, calculateSubscriptionPrice } = require('../services/subscriptionPricing');
const { appOrigin, nodeEnv } = require('../config/env');
const { customerQuotaSnapshot } = require('../services/customerLimit');

const router = express.Router();
const uuid = z.string().uuid();
const terms = z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12)]);
const asPlan = (p) => ({ id:p.id, name:p.name, maxEmployees:p.max_employees, maxBranches:p.max_branches, maxCustomers:p.max_customers == null ? null : Number(p.max_customers), features:p.features, isActive:p.is_active });
async function setting(key, fallback) {
  const r = await pool.query('SELECT value FROM system_settings WHERE key=$1', [key]);
  return r.rowCount ? Number(r.rows[0].value) : fallback;
}
async function salonForUser(salonId, userId) {
  const r = await pool.query(`SELECT s.id,s.name,s.trial_started_at FROM salons s WHERE s.id=$1 AND (s.owner_user_id=$2 OR EXISTS (SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id=s.id AND sm.manager_user_id=$2))`, [salonId,userId]);
  if (!r.rowCount) throw new HttpError(404,'سالن پیدا نشد یا دسترسی ندارید.','SALON_NOT_FOUND');
  return r.rows[0];
}

// Public price catalogue; only active plans and terms are exposed.
router.get('/plans', async (_req,res) => {
  const increasePercent = await setting('subscription_price_increase_percent',0);
  const r = await pool.query(`SELECT p.*, pr.term_months, pr.price_toman
    FROM subscription_plans p JOIN subscription_plan_prices pr ON pr.plan_id=p.id
    WHERE p.is_active=TRUE AND pr.is_active=TRUE ORDER BY p.id, pr.term_months`);
  const plans = new Map();
  for (const row of r.rows) {
    if (!plans.has(row.id)) plans.set(row.id,{...asPlan(row), prices:[]});
    const price = calculateSubscriptionPrice(Number(row.price_toman),increasePercent);
    plans.get(row.id).prices.push({termMonths:row.term_months,...price});
  }
  res.json({plans:[...plans.values()],increasePercent,availableTerms:TERM_MONTHS});
});

// Salon owner: current subscription and payment history.
router.get('/salons/:salonId', allowRoles('salon_manager','owner'), async (req,res) => {
  const salonId=uuid.parse(req.params.salonId); await salonForUser(salonId,req.user.id);
  const [sub,payments,customerCount,activePlan] = await Promise.all([
    pool.query(`SELECT s.id,s.starts_at,s.ends_at,s.status,s.is_trial,s.billing_cycle_months,p.name AS plan_name,
                       p.max_customers
      FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.salon_id=$1
      ORDER BY s.created_at DESC LIMIT 1`,[salonId]),
    pool.query(`SELECT id,amount_toman,term_months,status,authority,ref_id,created_at,paid_at
      FROM subscription_payments WHERE salon_id=$1 ORDER BY created_at DESC LIMIT 30`,[salonId]),
    pool.query('SELECT COUNT(*)::int AS total FROM salon_customers WHERE salon_id=$1',[salonId]),
    pool.query(`SELECT p.max_customers,p.name FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id
      WHERE s.salon_id=$1 AND s.status='active' AND s.starts_at<=NOW() AND s.ends_at>NOW()
      ORDER BY s.created_at DESC LIMIT 1`,[salonId])
  ]);
  let maxCustomers = activePlan.rowCount ? activePlan.rows[0].max_customers : null;
  let effectivePlanName = activePlan.rows[0]?.name || null;
  if (!activePlan.rowCount) {
    const base = await pool.query("SELECT max_customers,name FROM subscription_plans WHERE name IN ('پایه','پایه‌ای','Basic') AND is_active=TRUE ORDER BY CASE WHEN name='پایه' THEN 0 ELSE 1 END LIMIT 1");
    maxCustomers = base.rows[0]?.max_customers ?? 20;
    effectivePlanName = base.rows[0]?.name || 'پایه';
  }
  const usage = customerQuotaSnapshot(Number(customerCount.rows[0]?.total || 0), maxCustomers);
  res.json({
    subscription:sub.rows[0]||null,
    payments:payments.rows.map(p=>({...p,amount_toman:Number(p.amount_toman)})),
    customerUsage:{...usage,planName:effectivePlanName}
  });
});

router.post('/salons/:salonId/trial', allowRoles('salon_manager','owner'), async (req,res) => {
  const salonId=uuid.parse(req.params.salonId); const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const salon=await client.query(`SELECT s.id,s.trial_started_at FROM salons s WHERE s.id=$1 AND (s.owner_user_id=$2 OR EXISTS (SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id=s.id AND sm.manager_user_id=$2)) FOR UPDATE OF s`,[salonId,req.user.id]);
    if(!salon.rowCount) throw new HttpError(404,'سالن پیدا نشد یا دسترسی ندارید.','SALON_NOT_FOUND');
    if(salon.rows[0].trial_started_at) throw new HttpError(409,'دوره آزمایشی این سالن قبلاً استفاده شده است.','TRIAL_ALREADY_USED');
    const plan=await client.query("SELECT id FROM subscription_plans WHERE name='پایه' AND is_active=TRUE LIMIT 1");
    if(!plan.rowCount) throw new HttpError(409,'پلن پایه هنوز تعریف نشده است.','BASE_PLAN_MISSING');
    const days=await client.query("SELECT value FROM system_settings WHERE key='subscription_trial_days'");
    const trialDays=Math.max(1,Math.min(90,Number(days.rows[0]?.value??7)));
    const sub=await client.query(`INSERT INTO subscriptions (salon_id,plan_id,starts_at,ends_at,status,is_trial,billing_cycle_months)
      VALUES ($1,$2,NOW(),NOW()+($3::text||' days')::interval,'active',TRUE,0) RETURNING id,starts_at,ends_at,status,is_trial`,[salonId,plan.rows[0].id,trialDays]);
    await client.query('UPDATE salons SET trial_started_at=NOW() WHERE id=$1',[salonId]);
    await client.query("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES($1,'subscription.trial_started','subscription',$2,$3::jsonb)",[req.user.id,sub.rows[0].id,JSON.stringify({salonId,trialDays})]);
    await client.query('COMMIT'); res.status(201).json({subscription:sub.rows[0],trialDays});
  } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
});

// Creates a pending order only. It never marks an online payment as paid.
router.post('/salons/:salonId/checkout', allowRoles('salon_manager','owner'), async (req,res) => {
  const salonId=uuid.parse(req.params.salonId);
  const body=z.object({planId:uuid,termMonths:terms}).parse(req.body);
  await salonForUser(salonId,req.user.id);
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const plan=await client.query('SELECT id,name FROM subscription_plans WHERE id=$1 AND is_active=TRUE',[body.planId]);
    if(!plan.rowCount) throw new HttpError(404,'پلن انتخاب‌شده فعال نیست.','PLAN_NOT_FOUND');
    const priceRow=await client.query('SELECT price_toman FROM subscription_plan_prices WHERE plan_id=$1 AND term_months=$2 AND is_active=TRUE',[body.planId,body.termMonths]);
    if(!priceRow.rowCount) throw new HttpError(409,'قیمت این دوره برای پلن فعال نیست.','TERM_UNAVAILABLE');
    const increase=await client.query("SELECT value FROM system_settings WHERE key='subscription_price_increase_percent'");
    const pricing=calculateSubscriptionPrice(Number(priceRow.rows[0].price_toman),Number(increase.rows[0]?.value??0));
    if(pricing.payableToman<=0) throw new HttpError(409,'مبلغ این پلن برای خرید آنلاین معتبر نیست.','INVALID_PLAN_PRICE');
    const sub=await client.query(`INSERT INTO subscriptions(salon_id,plan_id,starts_at,ends_at,status,is_trial,billing_cycle_months)
      VALUES($1,$2,NOW(),NOW()+($3::text||' months')::interval,'pending',FALSE,$3) RETURNING id`,[salonId,body.planId,body.termMonths]);
    const payment=await client.query(`INSERT INTO subscription_payments(subscription_id,salon_id,plan_id,amount_toman,amount_rial,term_months,base_amount_toman,increase_percent,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'pending') RETURNING id,subscription_id,amount_toman,amount_rial,term_months,status,created_at`,
      [sub.rows[0].id,salonId,body.planId,pricing.payableToman,pricing.payableToman*10,body.termMonths,pricing.baseAmountToman,pricing.increasePercent]);
    await client.query("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES($1,'subscription.checkout_created','subscription',$2,$3::jsonb)",[req.user.id,sub.rows[0].id,JSON.stringify({salonId,planId:body.planId,termMonths:body.termMonths,paymentId:payment.rows[0].id})]);
    await client.query('COMMIT');
    res.status(201).json({subscriptionId:sub.rows[0].id,payment:{...payment.rows[0],amount_toman:Number(payment.rows[0].amount_toman),amount_rial:Number(payment.rows[0].amount_rial)},pricing,gatewayReady:false,message:'سفارش ثبت شد؛ برای پرداخت آنلاین باید اتصال و تأیید درگاه فعال شود.'});
  } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
});



const merchantId = () => process.env.ZARINPAL_MERCHANT_ID || '';
const gatewayBase = () => process.env.ZARINPAL_SANDBOX === 'true'
  ? 'https://sandbox.zarinpal.com/pg/v4/payment'
  : 'https://api.zarinpal.com/pg/v4/payment';
const paymentPage = () => process.env.ZARINPAL_SANDBOX === 'true'
  ? 'https://sandbox.zarinpal.com/pg/StartPay/'
  : 'https://www.zarinpal.com/pg/StartPay/';
async function zarinpal(path, payload) {
  const response = await fetch(`${gatewayBase()}${path}`, {
    method: 'POST', headers: {'Content-Type':'application/json','Accept':'application/json'},
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new HttpError(502, 'ارتباط با زرین‌پال برقرار نشد؛ دوباره تلاش کنید.', 'GATEWAY_HTTP_ERROR');
  return data;
}
function callbackPage(success, message, refId='') {
  const safe = String(message).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ref = refId ? `<p>شماره پیگیری: <b>${String(refId).replace(/[^0-9]/g,'')}</b></p>` : '';
  return `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>نتیجه پرداخت نوبتینو</title><body style="font-family:tahoma;background:#eef2f7;padding:32px;text-align:center"><main style="max-width:520px;margin:8vh auto;background:white;padding:32px;border-radius:20px"><h2>${success?'پرداخت موفق':'پرداخت ناموفق'}</h2><p>${safe}</p>${ref}<a href="${appOrigin}/manager.html">بازگشت به نوبتینو</a></main></body></html>`;
}

// Initiate a gateway request for an existing pending subscription payment.
router.post('/payments/:paymentId/request', allowRoles('salon_manager','owner'), async (req,res) => {
  const paymentId=uuid.parse(req.params.paymentId);
  if (!merchantId()) throw new HttpError(503,'تنظیمات زرین‌پال انجام نشده است.','GATEWAY_NOT_CONFIGURED');
  const owned=await pool.query(`SELECT sp.id,sp.amount_rial,sp.status,sp.authority,sp.salon_id,sp.subscription_id,s.owner_user_id
    FROM subscription_payments sp JOIN salons s ON s.id=sp.salon_id WHERE sp.id=$1`,[paymentId]);
  if(!owned.rowCount || owned.rows[0].owner_user_id!==req.user.id) throw new HttpError(404,'پرداخت پیدا نشد یا دسترسی ندارید.','PAYMENT_NOT_FOUND');
  const p=owned.rows[0];
  if(p.status!=='pending') throw new HttpError(409,'این پرداخت در وضعیت انتظار نیست.','PAYMENT_NOT_PENDING');
  if(p.authority) return res.json({paymentUrl:paymentPage()+encodeURIComponent(p.authority),authority:p.authority,reused:true});
  const callbackUrl=`${appOrigin.replace(/\/$/,'')}/api/subscriptions/zarinpal/callback`;
  const result=await zarinpal('/request.json',{merchant_id:merchantId(),amount:Number(p.amount_rial),currency:'IRR',description:'خرید اشتراک سامانه نوبتینو',callback_url:callbackUrl,metadata:{order_id:p.id,salon_id:p.salon_id}});
  const data=result.data||{};
  if(data.code!==100 || !data.authority) {
    await pool.query("UPDATE subscription_payments SET status='failed',failure_code=$2,failure_message=$3,request_payload=$4::jsonb,updated_at=NOW() WHERE id=$1 AND status='pending'",[paymentId,String(data.code??'REQUEST_FAILED'),JSON.stringify(result.errors||{}),JSON.stringify(result)]);
    throw new HttpError(502,'زرین‌پال درخواست پرداخت را نپذیرفت.','GATEWAY_REQUEST_FAILED');
  }
  const saved=await pool.query("UPDATE subscription_payments SET authority=$2,request_payload=$3::jsonb,updated_at=NOW() WHERE id=$1 AND status='pending' AND authority IS NULL RETURNING id",[paymentId,data.authority,JSON.stringify(result)]);
  if(!saved.rowCount) throw new HttpError(409,'وضعیت سفارش هم‌زمان تغییر کرده است؛ سوابق پرداخت را بررسی کنید.','PAYMENT_STATE_CHANGED');
  res.status(200).json({paymentUrl:paymentPage()+encodeURIComponent(data.authority),authority:data.authority,reused:false});
});

// Public callback: verifies the authority and exact amount before activating the subscription.
router.get('/zarinpal/callback', async (req,res) => {
  const authority=String(req.query.Authority||'');
  const status=String(req.query.Status||'');
  if(!authority || authority.length>80) return res.status(400).send(callbackPage(false,'اطلاعات بازگشت از درگاه معتبر نیست.'));
  const found=await pool.query(`SELECT id,subscription_id,salon_id,amount_rial,status FROM subscription_payments WHERE authority=$1 LIMIT 1`,[authority]);
  if(!found.rowCount) return res.status(404).send(callbackPage(false,'سفارش پرداخت پیدا نشد.'));
  const payment=found.rows[0];
  if(payment.status==='paid') {
    const ref=await pool.query('SELECT ref_id FROM subscription_payments WHERE id=$1',[payment.id]);
    return res.send(callbackPage(true,'این پرداخت قبلاً تأیید شده است.',ref.rows[0]?.ref_id||''));
  }
  if(status!=='OK') {
    await pool.query("UPDATE subscription_payments SET status='failed',failure_code='CANCELLED',failure_message='پرداخت توسط کاربر لغو شد یا ناموفق بود.',updated_at=NOW() WHERE id=$1 AND status='pending'",[payment.id]);
    await pool.query("UPDATE subscriptions SET status='cancelled' WHERE id=$1 AND status='pending'",[payment.subscription_id]);
    return res.send(callbackPage(false,'پرداخت انجام نشد یا توسط کاربر لغو شد.'));
  }
  if(!merchantId()) return res.status(503).send(callbackPage(false,'تنظیمات درگاه روی سرور کامل نیست.'));
  const verified=await zarinpal('/verify.json',{merchant_id:merchantId(),amount:Number(payment.amount_rial),authority});
  const data=verified.data||{};
  if(![100,101].includes(data.code)) {
    await pool.query("UPDATE subscription_payments SET status='failed',failure_code=$2,failure_message='تأیید پرداخت از سوی درگاه ناموفق بود.',verification_payload=$3::jsonb,updated_at=NOW() WHERE id=$1 AND status='pending'",[payment.id,String(data.code??'VERIFY_FAILED'),JSON.stringify(verified)]);
    await pool.query("UPDATE subscriptions SET status='cancelled' WHERE id=$1 AND status='pending'",[payment.subscription_id]);
    return res.status(402).send(callbackPage(false,'تأیید پرداخت از سوی زرین‌پال انجام نشد.'));
  }
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const locked=await client.query('SELECT * FROM subscription_payments WHERE id=$1 FOR UPDATE',[payment.id]);
    if(!locked.rowCount) throw new Error('Payment disappeared');
    if(locked.rows[0].status!=='paid') {
      if(locked.rows[0].status!=='pending') throw new HttpError(409,'وضعیت پرداخت قبلاً تغییر کرده است.','PAYMENT_STATE_CHANGED');
      await client.query("UPDATE subscription_payments SET status='paid',ref_id=$2,verification_payload=$3::jsonb,paid_at=NOW(),updated_at=NOW(),failure_code=NULL,failure_message='' WHERE id=$1",[payment.id,String(data.ref_id||''),JSON.stringify(verified)]);
      const sub=await client.query('SELECT salon_id,plan_id,billing_cycle_months FROM subscriptions WHERE id=$1 FOR UPDATE',[payment.subscription_id]);
      if(!sub.rowCount) throw new Error('Subscription disappeared');
      const start=await client.query("SELECT GREATEST(NOW(),COALESCE(MAX(ends_at),NOW())) AS starts_at FROM subscriptions WHERE salon_id=$1 AND status='active' AND ends_at>NOW()",[sub.rows[0].salon_id]);
      await client.query("UPDATE subscriptions SET starts_at=$2,ends_at=$2+($3::text||' months')::interval,status='active',is_trial=FALSE WHERE id=$1",[payment.subscription_id,start.rows[0].starts_at,sub.rows[0].billing_cycle_months]);
      await client.query("INSERT INTO audit_logs(action,entity_type,entity_id,metadata) VALUES('subscription.payment_verified','subscription_payment',$1,$2::jsonb)",[payment.id,JSON.stringify({salonId:sub.rows[0].salon_id,refId:data.ref_id||null})]);
    }
    await client.query('COMMIT');
    res.send(callbackPage(true,'پرداخت با موفقیت تأیید و اشتراک فعال شد.',data.ref_id||''));
  } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
});

// Platform owner: subscription operations dashboard and salon/payment ledgers.
router.get('/owner/overview', allowRoles('owner'), async (_req,res) => {
  const [salons,subs,payments,revenue] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE is_active=TRUE)::int AS active,
      COUNT(*) FILTER (WHERE is_active=TRUE AND is_published=TRUE)::int AS published,
      COUNT(*) FILTER (WHERE is_active=FALSE)::int AS inactive FROM salons`),
    pool.query(`SELECT COUNT(*) FILTER (WHERE status='active' AND ends_at>NOW())::int AS active,
      COUNT(*) FILTER (WHERE status='pending')::int AS pending,
      COUNT(*) FILTER (WHERE status='expired' OR (status='active' AND ends_at<=NOW()))::int AS expired,
      COUNT(*) FILTER (WHERE is_trial=TRUE AND status='active' AND ends_at>NOW())::int AS trial FROM subscriptions`),
    pool.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='paid')::int AS paid,
      COUNT(*) FILTER (WHERE status='pending')::int AS pending,
      COUNT(*) FILTER (WHERE status='failed')::int AS failed FROM subscription_payments`),
    pool.query(`SELECT COALESCE(SUM(amount_toman),0)::bigint AS total_toman,
      COALESCE(SUM(amount_toman) FILTER (WHERE paid_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran'),0)::bigint AS month_toman
      FROM subscription_payments WHERE status='paid'`)
  ]);
  res.json({salons:salons.rows[0],subscriptions:subs.rows[0],payments:payments.rows[0],revenue:{totalToman:Number(revenue.rows[0].total_toman),monthToman:Number(revenue.rows[0].month_toman)}});
});

// Data-backed platform analytics for the owner dashboard. No values are fabricated.
router.get('/owner/analytics', allowRoles('owner'), async (_req,res) => {
  const [users, branches, appointments, monthlyRevenue, activity, byProvince, planMix] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE role='salon_manager')::int AS salon_managers,
      COUNT(*) FILTER (WHERE role='barber')::int AS barbers,
      COUNT(*) FILTER (WHERE role='customer')::int AS customers
      FROM users WHERE is_active=TRUE`),
    pool.query(`SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE is_active=TRUE)::int AS active FROM branches`),
    pool.query(`SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status='pending')::int AS pending,
      COUNT(*) FILTER (WHERE status='confirmed')::int AS confirmed,
      COUNT(*) FILTER (WHERE status='completed')::int AS completed,
      COUNT(*) FILTER (WHERE status='cancelled' OR status='rejected')::int AS cancelled
      FROM appointments`),
    pool.query(`SELECT to_char(month_start,'YYYY-MM') AS month_key,
      COALESCE(SUM(amount_toman),0)::bigint AS amount_toman
      FROM (
        SELECT date_trunc('month', paid_at AT TIME ZONE 'Asia/Tehran') AS month_start, amount_toman
        FROM subscription_payments WHERE status='paid' AND paid_at >= NOW() - INTERVAL '6 months'
      ) paid GROUP BY month_start ORDER BY month_start`),
    pool.query(`SELECT a.action,a.entity_type,a.created_at,u.full_name AS actor_name
      FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id
      ORDER BY a.created_at DESC LIMIT 8`),
    pool.query(`SELECT COALESCE(NULLIF(BTRIM(b.province),''),'استان ثبت نشده') AS province,
      COUNT(DISTINCT b.salon_id)::int AS salons, COUNT(*)::int AS branches
      FROM branches b GROUP BY 1 ORDER BY salons DESC,branches DESC LIMIT 8`),
    pool.query(`SELECT p.name,COUNT(*)::int AS subscriptions
      FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id
      WHERE s.status='active' AND s.ends_at>NOW() GROUP BY p.name ORDER BY subscriptions DESC LIMIT 6`)
  ]);
  res.json({
    users: users.rows[0],
    branches: branches.rows[0],
    appointments: appointments.rows[0],
    monthlyRevenue: monthlyRevenue.rows.map(x=>({monthKey:x.month_key,amountToman:Number(x.amount_toman)})),
    activity: activity.rows,
    byProvince: byProvince.rows,
    planMix: planMix.rows
  });
});
router.get('/owner/salons', allowRoles('owner'), async (req,res) => {
  const q=String(req.query.q||'').trim().slice(0,100);
  const status=String(req.query.status||'all');
  const limit=Math.max(1,Math.min(100,Number(req.query.limit)||50));
  const r=await pool.query(`SELECT s.id,s.name,s.gender,s.phone,s.is_active,s.is_published,s.created_at,
      (SELECT COUNT(*)::int FROM branches b WHERE b.salon_id=s.id) AS branch_count,
      (SELECT MAX(b.province) FROM branches b WHERE b.salon_id=s.id) AS province,
      u.full_name AS owner_name,u.phone AS owner_phone,
      latest.plan_name,latest.subscription_status,latest.starts_at,latest.ends_at,latest.is_trial
    FROM salons s LEFT JOIN users u ON u.id=s.owner_user_id
    LEFT JOIN LATERAL (SELECT p.name AS plan_name,x.status AS subscription_status,x.starts_at,x.ends_at,x.is_trial
      FROM subscriptions x JOIN subscription_plans p ON p.id=x.plan_id WHERE x.salon_id=s.id
      ORDER BY x.created_at DESC LIMIT 1) latest ON TRUE
    WHERE ($1='' OR s.name ILIKE '%'||$1||'%' OR u.full_name ILIKE '%'||$1||'%' OR u.phone ILIKE '%'||$1||'%')
      AND ($2='all' OR ($2='active' AND latest.subscription_status='active' AND latest.ends_at>NOW())
        OR ($2='expired' AND (latest.subscription_status='expired' OR (latest.subscription_status='active' AND latest.ends_at<=NOW())))
        OR ($2='pending' AND latest.subscription_status='pending') OR ($2='none' AND latest.subscription_status IS NULL))
    ORDER BY s.created_at DESC LIMIT $3`,[q,status,limit]);
  res.json({salons:r.rows});
});
router.get('/owner/payments', allowRoles('owner'), async (req,res) => {
  const status=['all','paid','pending','failed'].includes(String(req.query.status))?String(req.query.status):'all';
  const limit=Math.max(1,Math.min(100,Number(req.query.limit)||50));
  const r=await pool.query(`SELECT sp.id,sp.amount_toman,sp.term_months,sp.status,sp.ref_id,sp.created_at,sp.paid_at,
      s.name AS salon_name,p.name AS plan_name,u.full_name AS owner_name
    FROM subscription_payments sp JOIN salons s ON s.id=sp.salon_id JOIN subscription_plans p ON p.id=sp.plan_id
    LEFT JOIN users u ON u.id=s.owner_user_id WHERE ($1='all' OR sp.status=$1)
    ORDER BY sp.created_at DESC LIMIT $2`,[status,limit]);
  res.json({payments:r.rows.map(x=>({...x,amount_toman:Number(x.amount_toman)}))});
});

// Platform owner: configure prices and global increase.
router.get('/owner/config', allowRoles('owner'), async (_req,res) => {
  const r=await pool.query(`SELECT p.id,p.name,p.max_employees,p.max_branches,p.max_customers,p.features,p.is_active,pr.term_months,pr.price_toman,pr.is_active AS price_active
    FROM subscription_plans p LEFT JOIN subscription_plan_prices pr ON pr.plan_id=p.id ORDER BY p.id,pr.term_months`);
  const inc=await setting('subscription_price_increase_percent',0); const grouped=new Map();
  for(const x of r.rows){if(!grouped.has(x.id))grouped.set(x.id,{...asPlan(x),prices:[]});if(x.term_months)grouped.get(x.id).prices.push({termMonths:x.term_months,priceToman:Number(x.price_toman),isActive:x.price_active});}
  res.json({plans:[...grouped.values()],increasePercent:inc});
});
router.patch('/owner/config', allowRoles('owner'), async (req,res) => {
  const body=z.object({increasePercent:z.number().min(0).max(1000).optional(),prices:z.array(z.object({planId:uuid,termMonths:terms,priceToman:z.number().int().min(0).max(100000000000),isActive:z.boolean()})).max(100).optional(),plans:z.array(z.object({planId:uuid,isActive:z.boolean(),maxCustomers:z.union([z.number().int().min(1).max(10000000),z.null()]).optional()})).max(30).optional()}).refine(v=>v.increasePercent!==undefined||v.prices!==undefined||v.plans!==undefined).parse(req.body);
  const client=await pool.connect();
  try{await client.query('BEGIN');
    if(body.increasePercent!==undefined) await client.query("INSERT INTO system_settings(key,value) VALUES('subscription_price_increase_percent',$1::jsonb) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()",[JSON.stringify(body.increasePercent)]);
    for(const p of body.plans||[]){
      const updated = p.maxCustomers === undefined
        ? await client.query('UPDATE subscription_plans SET is_active=$2 WHERE id=$1 RETURNING id',[p.planId,p.isActive])
        : await client.query('UPDATE subscription_plans SET is_active=$2,max_customers=$3 WHERE id=$1 RETURNING id',[p.planId,p.isActive,p.maxCustomers]);
      if(!updated.rowCount)throw new HttpError(404,'پلن پیدا نشد.','PLAN_NOT_FOUND');
    }
    for(const p of body.prices||[]){const exists=await client.query('SELECT id FROM subscription_plans WHERE id=$1',[p.planId]);if(!exists.rowCount)throw new HttpError(404,'پلن پیدا نشد.','PLAN_NOT_FOUND');
      await client.query(`INSERT INTO subscription_plan_prices(plan_id,term_months,price_toman,is_active) VALUES($1,$2,$3,$4)
        ON CONFLICT(plan_id,term_months) DO UPDATE SET price_toman=EXCLUDED.price_toman,is_active=EXCLUDED.is_active,updated_at=NOW()`,[p.planId,p.termMonths,p.priceToman,p.isActive]);}
    await client.query("INSERT INTO audit_logs(actor_user_id,action,entity_type,metadata) VALUES($1,'subscription.pricing_updated','system_setting',$2::jsonb)",[req.user.id,JSON.stringify({increasePercent:body.increasePercent,priceCount:body.prices?.length||0,planCount:body.plans?.length||0})]);
    await client.query('COMMIT');res.json({ok:true});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
});




// Platform owner provisions salon-manager accounts. The manager then registers
// their own salon and primary branch from /manager.html.
router.post('/owner/salon-managers', allowRoles('owner'), async (req, res) => {
  const body = z.object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(10).max(20),
    email: z.string().trim().email().max(254).optional().or(z.literal('')),
    password: z.string().min(10).max(128)
  }).parse(req.body);
  const phone = String(body.phone)
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s()-]/g, '');
  if (!/^\+?[0-9]{10,15}$/.test(phone)) throw new HttpError(400, 'شماره تماس مدیر معتبر نیست.', 'INVALID_PHONE');
  const email = body.email || null;
  const duplicate = await pool.query(
    `SELECT id FROM users WHERE phone = $1 OR ($2::text IS NOT NULL AND lower(email) = lower($2)) LIMIT 1`,
    [phone, email]
  );
  if (duplicate.rowCount) throw new HttpError(409, 'این شماره تماس یا ایمیل قبلاً حساب کاربری دارد.', 'MANAGER_ALREADY_EXISTS');
  const passwordHash = await bcrypt.hash(body.password, 12);
  const client = await pool.connect();
  let user;
  try {
    await client.query('BEGIN');
    const created = await client.query(
      `INSERT INTO users (full_name, phone, email, password_hash, role, is_active)
       VALUES ($1,$2,$3,$4,'salon_manager',TRUE)
       RETURNING id, full_name, phone, email, role, is_active, created_at`,
      [body.fullName, phone, email, passwordHash]
    );
    user = created.rows[0];
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1,'owner.salon_manager_created','user',$2,$3::jsonb)`,
      [req.user.id, user.id, JSON.stringify({ role: 'salon_manager', phone, email })]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  res.status(201).json({
    user: { id: user.id, fullName: user.full_name, phone: user.phone, email: user.email, role: user.role, isActive: user.is_active },
    nextStep: 'مدیر با این حساب وارد customer.html می‌شود و به پنل مدیر سالن هدایت خواهد شد؛ سپس سالن و شعبه اصلی خود را ثبت می‌کند.'
  });
});

// Platform owner: user directory, account status controls and salon dossier.
router.get('/owner/users', allowRoles('owner'), async (req,res) => {
  const q=String(req.query.q||'').trim().slice(0,100);
  const role=['all','salon_manager','barber','customer'].includes(String(req.query.role))?String(req.query.role):'all';
  const status=['all','active','inactive'].includes(String(req.query.status))?String(req.query.status):'all';
  const limit=Math.max(1,Math.min(100,Number(req.query.limit)||50));
  const r=await pool.query(`SELECT u.id,u.full_name,u.phone,u.email,u.role,u.is_active,u.created_at,
      (SELECT COUNT(DISTINCT owned.id) FROM salons owned WHERE owned.owner_user_id=u.id OR EXISTS (SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id=owned.id AND sm.manager_user_id=u.id))::int AS salon_count,
      COUNT(DISTINCT e.id)::int AS employee_count
    FROM users u LEFT JOIN employees e ON e.user_id=u.id
    WHERE u.role<>'owner' AND ($1='' OR u.full_name ILIKE '%'||$1||'%' OR u.phone ILIKE '%'||$1||'%' OR COALESCE(u.email,'') ILIKE '%'||$1||'%')
      AND ($2='all' OR u.role=$2) AND ($3='all' OR ($3='active' AND u.is_active=TRUE) OR ($3='inactive' AND u.is_active=FALSE))
    GROUP BY u.id ORDER BY u.created_at DESC LIMIT $4`,[q,role,status,limit]);
  res.json({users:r.rows});
});
router.patch('/owner/users/:userId/status', allowRoles('owner'), async (req,res) => {
  const userId=uuid.parse(req.params.userId); const {isActive}=z.object({isActive:z.boolean()}).parse(req.body);
  if(userId===req.user.id) throw new HttpError(409,'امکان غیرفعال‌کردن حساب مالک واردشده وجود ندارد.','SELF_STATUS_CHANGE');
  const client=await pool.connect();
  try { await client.query('BEGIN');
    const u=await client.query("SELECT id,role,is_active FROM users WHERE id=$1 AND role<>'owner' FOR UPDATE",[userId]);
    if(!u.rowCount) throw new HttpError(404,'کاربر پیدا نشد یا قابل مدیریت نیست.','USER_NOT_FOUND');
    await client.query('UPDATE users SET is_active=$2,updated_at=NOW() WHERE id=$1',[userId,isActive]);
    await client.query("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'user',$3,$4::jsonb)",[req.user.id,isActive?'owner.user_activated':'owner.user_deactivated',userId,JSON.stringify({previous:u.rows[0].is_active,role:u.rows[0].role})]);
    await client.query('COMMIT'); res.json({id:userId,isActive});
  } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
});
router.get('/owner/salons/:salonId', allowRoles('owner'), async (req,res) => {
  const salonId=uuid.parse(req.params.salonId);
  const [salon,counts,subscription,payments,staff]=await Promise.all([
    pool.query(`SELECT s.id,s.name,s.gender,s.description,s.phone,s.is_active,s.created_at,u.id AS owner_id,u.full_name AS owner_name,u.phone AS owner_phone,u.email AS owner_email,u.is_active AS owner_active FROM salons s LEFT JOIN users u ON u.id=s.owner_user_id WHERE s.id=$1`,[salonId]),
    pool.query(`SELECT (SELECT COUNT(*) FROM branches WHERE salon_id=$1)::int AS branches,(SELECT COUNT(*) FROM employees WHERE salon_id=$1)::int AS employees,(SELECT COUNT(*) FROM appointments WHERE salon_id=$1)::int AS appointments,(SELECT COUNT(*) FROM appointments WHERE salon_id=$1 AND starts_at>=NOW())::int AS upcoming`,[salonId]),
    pool.query(`SELECT p.name AS plan_name,x.status,x.is_trial,x.starts_at,x.ends_at,x.billing_cycle_months FROM subscriptions x JOIN subscription_plans p ON p.id=x.plan_id WHERE x.salon_id=$1 ORDER BY x.created_at DESC LIMIT 1`,[salonId]),
    pool.query(`SELECT amount_toman,status,ref_id,created_at,paid_at FROM subscription_payments WHERE salon_id=$1 ORDER BY created_at DESC LIMIT 10`,[salonId]),
    pool.query(`SELECT e.id,e.display_name,e.is_active,u.full_name,u.phone,u.role FROM employees e JOIN users u ON u.id=e.user_id WHERE e.salon_id=$1 ORDER BY e.created_at DESC LIMIT 50`,[salonId])
  ]);
  if(!salon.rowCount) throw new HttpError(404,'سالن پیدا نشد.','SALON_NOT_FOUND');
  res.json({salon:salon.rows[0],counts:counts.rows[0],subscription:subscription.rows[0]||null,payments:payments.rows,staff:staff.rows});
});
router.patch('/owner/salons/:salonId/status', allowRoles('owner'), async (req,res) => {
  const salonId=uuid.parse(req.params.salonId); const {isActive}=z.object({isActive:z.boolean()}).parse(req.body);
  const r=await pool.query('UPDATE salons SET is_active=$2,updated_at=NOW() WHERE id=$1 RETURNING id,is_active',[salonId,isActive]);
  if(!r.rowCount) throw new HttpError(404,'سالن پیدا نشد.','SALON_NOT_FOUND');
  await pool.query("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'salon',$3,$4::jsonb)",[req.user.id,isActive?'owner.salon_activated':'owner.salon_deactivated',salonId,JSON.stringify({isActive})]);
  res.json({id:salonId,isActive});
});

module.exports=router;
