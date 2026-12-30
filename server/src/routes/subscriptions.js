const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');
const { getSalonForBilling } = require('../services/salon-billing-access');
const { TERM_MONTHS, calculateSubscriptionPrice } = require('../services/subscriptionPricing');
const { appOrigin, nodeEnv } = require('../config/env');
const { isConfigured: zarinpalConfigured, requestPayment: requestZarinpalPayment, verifyPayment: verifyZarinpalPayment, startPayUrl: zarinpalStartPayUrl, callbackUrl: zarinpalCallbackUrl } = require('../services/zarinpal');

const router = express.Router();
const uuid = z.string().uuid();
const terms = z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12)]);
const asPlan = (p) => ({ id:p.id, name:p.name, maxEmployees:p.max_employees, maxBranches:p.max_branches, features:p.features, isActive:p.is_active });
async function setting(key, fallback) {
  const r = await pool.query('SELECT value FROM system_settings WHERE key=$1', [key]);
  return r.rowCount ? Number(r.rows[0].value) : fallback;
}
async function salonForUser(salonId, userId, role, db = pool, options = {}) {
  return getSalonForBilling(db, salonId, userId, role, options);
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
  const salonId=uuid.parse(req.params.salonId); await salonForUser(salonId,req.user.id,req.user.role);
  const [sub,payments] = await Promise.all([
    pool.query(`SELECT s.id,s.starts_at,s.ends_at,s.status,s.is_trial,s.billing_cycle_months,p.name AS plan_name
      FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.salon_id=$1
      ORDER BY s.created_at DESC LIMIT 1`,[salonId]),
    pool.query(`SELECT id,amount_toman,term_months,status,authority,ref_id,created_at,paid_at
      FROM subscription_payments WHERE salon_id=$1 ORDER BY created_at DESC LIMIT 30`,[salonId])
  ]);
  res.json({subscription:sub.rows[0]||null,payments:payments.rows.map(p=>({...p,amount_toman:Number(p.amount_toman)}))});
});

router.post('/salons/:salonId/trial', allowRoles('salon_manager','owner'), async (req,res) => {
  const salonId=uuid.parse(req.params.salonId); const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const salon=await salonForUser(salonId,req.user.id,req.user.role,client,{forUpdate:true});
    if(salon.trial_started_at) throw new HttpError(409,'دوره آزمایشی این سالن قبلاً استفاده شده است.','TRIAL_ALREADY_USED');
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
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await salonForUser(salonId,req.user.id,req.user.role,client,{forUpdate:true});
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
    res.status(201).json({subscriptionId:sub.rows[0].id,payment:{...payment.rows[0],amount_toman:Number(payment.rows[0].amount_toman),amount_rial:Number(payment.rows[0].amount_rial)},pricing,gatewayReady:zarinpalConfigured(),message:zarinpalConfigured()?'سفارش آماده پرداخت از طریق زرین‌پال است.':'برای پرداخت آنلاین، کد پذیرنده زرین‌پال را در فایل تنظیمات سرور وارد کنید.'});
  } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
});



function callbackPage(success, message, refId='') {
  const safe = String(message).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ref = refId ? `<div class="ref"><small>شماره پیگیری زرین‌پال</small><strong>${String(refId).replace(/[^0-9]/g,'')}</strong></div>` : '';
  const origin = appOrigin.replace(/\/$/, '');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#071c35"><title>نتیجه پرداخت اشتراک | نوبتینو</title><style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(circle at 12% 10%,rgba(35,145,220,.25),transparent 30%),radial-gradient(circle at 90% 90%,rgba(16,190,145,.2),transparent 32%),linear-gradient(145deg,#041321,#082b43 58%,#064b45);font-family:Tahoma,Arial,sans-serif;color:#effcff}
    main{width:min(100%,560px);padding:clamp(24px,5vw,42px);border:1px solid rgba(161,240,235,.28);border-radius:28px;background:linear-gradient(145deg,rgba(17,70,99,.9),rgba(7,50,59,.86));box-shadow:0 32px 90px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.2);text-align:center}
    .brand{display:flex;align-items:center;justify-content:center;gap:10px;color:#d4fff4;font-weight:950;font-size:18px}.brand img{width:48px;height:48px;border-radius:15px;box-shadow:0 8px 22px rgba(0,0,0,.22)}
    .result{display:grid;place-items:center;width:70px;height:70px;margin:25px auto 16px;border:1px solid ${success?'rgba(122,250,203,.42)':'rgba(255,189,132,.35)'};border-radius:23px;color:${success?'#b4ffe1':'#ffd4ad'};background:${success?'linear-gradient(145deg,rgba(24,184,137,.32),rgba(35,126,180,.28))':'linear-gradient(145deg,rgba(161,89,61,.28),rgba(87,58,77,.35))'};font-size:34px}
    h1{margin:0;font-size:clamp(21px,4vw,27px);line-height:1.7}p{color:#c0dce2;font-size:14px;line-height:2}.ref{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:20px 0;padding:14px;border:1px solid rgba(121,225,209,.25);border-radius:15px;background:rgba(1,28,44,.37)}.ref small{color:#a7d2d7}.ref strong{color:#a2ffdc;font-size:19px;letter-spacing:1px}
    .actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:24px}.actions a{display:flex;align-items:center;justify-content:center;min-height:48px;padding:10px;border:1px solid rgba(153,232,225,.2);border-radius:14px;color:#dffbf5;text-decoration:none;font-size:12px;font-weight:900;background:rgba(8,41,59,.56)}.actions .primary{color:#032f3a;border-color:transparent;background:linear-gradient(115deg,#69d8ff,#63edbd);box-shadow:0 12px 25px rgba(26,194,163,.22)}.foot{margin-top:20px;color:#87b6c1;font-size:10px}
    @media(max-width:480px){.actions{grid-template-columns:1fr}.ref{align-items:flex-start;flex-direction:column}}
  </style></head><body><main><div class="brand"><img src="${origin}/assets/logo.svg" alt="لوگوی نوبتینو"><span>نوبتینو</span></div><div class="result">${success?'✓':'!'}</div><h1>${success?'اشتراک با موفقیت فعال شد':'پرداخت اشتراک تکمیل نشد'}</h1><p>${safe}</p>${ref}<div class="actions"><a class="primary" href="${origin}/manager.html">بازگشت به داشبورد سالن</a><a href="${origin}/">صفحه اصلی نوبتینو</a></div><div class="foot">پرداخت اشتراک از طریق درگاه زرین‌پال · نوبتینو</div></main></body></html>`;
}

// Initiate a gateway request for an existing pending subscription payment.
router.post('/payments/:paymentId/request', allowRoles('salon_manager','owner'), async (req,res) => {
  const paymentId=uuid.parse(req.params.paymentId);
  if (!zarinpalConfigured()) throw new HttpError(503,'کد پذیرنده زرین‌پال در فایل تنظیمات سرور وارد نشده است.','GATEWAY_NOT_CONFIGURED');
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const owned=await client.query(`SELECT sp.id,sp.amount_rial,sp.status,sp.authority,sp.salon_id,sp.subscription_id
      FROM subscription_payments sp WHERE sp.id=$1 FOR UPDATE`,[paymentId]);
    if(!owned.rowCount) throw new HttpError(404,'پرداخت پیدا نشد یا دسترسی ندارید.','PAYMENT_NOT_FOUND');
    const p=owned.rows[0];
    await salonForUser(p.salon_id,req.user.id,req.user.role,client,{forUpdate:true});
    if(p.status!=='pending') throw new HttpError(409,'این پرداخت در وضعیت انتظار نیست.','PAYMENT_NOT_PENDING');
    if(p.authority) {
      await client.query('COMMIT');
      return res.json({paymentUrl:zarinpalStartPayUrl(p.authority),authority:p.authority,reused:true});
    }
    const callback=zarinpalCallbackUrl('/api/subscriptions/zarinpal/callback');
    // Keep the row lock until the gateway authority is stored, preventing double-click duplicate orders.
    const result=await requestZarinpalPayment({amountRial:Number(p.amount_rial),description:'خرید اشتراک سامانه نوبتینو',callbackUrl:callback,metadata:{order_id:p.id,salon_id:p.salon_id}});
    const data=result.data||{};
    if(Number(data.code)!==100 || !data.authority) {
      await client.query("UPDATE subscription_payments SET status='failed',failure_code=$2,failure_message=$3,request_payload=$4::jsonb,updated_at=NOW() WHERE id=$1 AND status='pending'",[paymentId,String(data.code??'REQUEST_FAILED'),JSON.stringify(result.errors||{}),JSON.stringify(result)]);
      await client.query('COMMIT');
      const gatewayMessage = result.errors?.message || data.message || `کد پاسخ ${data.code ?? 'نامشخص'}`;
      throw new HttpError(502,`زرین‌پال درخواست پرداخت اشتراک را نپذیرفت: ${String(gatewayMessage).slice(0,160)}`,'GATEWAY_REQUEST_FAILED');
    }
    await client.query("UPDATE subscription_payments SET authority=$2,request_payload=$3::jsonb,updated_at=NOW() WHERE id=$1 AND status='pending' AND authority IS NULL",[paymentId,data.authority,JSON.stringify(result)]);
    await client.query('COMMIT');
    res.status(200).json({paymentUrl:zarinpalStartPayUrl(data.authority),authority:data.authority,reused:false});
  } catch(e) { try { await client.query('ROLLBACK'); } catch {} throw e; }
  finally { client.release(); }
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
  if(!zarinpalConfigured()) return res.status(503).send(callbackPage(false,'کد پذیرنده زرین‌پال روی سرور تنظیم نشده است.'));
  let verified;
  try { verified=await verifyZarinpalPayment({amountRial:Number(payment.amount_rial),authority}); }
  catch (error) { return res.status(error.status||502).send(callbackPage(false,'ارتباط برای تأیید پرداخت موقتاً برقرار نشد؛ وضعیت سفارش را از پنل سالن بررسی کنید.')); }
  const data=verified.data||{};
  if(![100,101].includes(Number(data.code))) {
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
    pool.query('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE is_active=TRUE)::int AS active FROM salons'),
    pool.query(`SELECT COUNT(*) FILTER (WHERE status='active' AND ends_at>NOW())::int AS active,
      COUNT(*) FILTER (WHERE status='pending')::int AS pending,
      COUNT(*) FILTER (WHERE status='expired' OR (status='active' AND ends_at<=NOW()))::int AS expired,
      COUNT(*) FILTER (WHERE is_trial=TRUE AND status='active' AND ends_at>NOW())::int AS trial FROM subscriptions`),
    pool.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='paid')::int AS paid,
      COUNT(*) FILTER (WHERE status='pending')::int AS pending,
      COUNT(*) FILTER (WHERE status='failed')::int AS failed FROM subscription_payments`),
    pool.query(`SELECT COALESCE(SUM(amount_toman),0)::bigint AS total_toman,
      COALESCE(SUM(amount_toman) FILTER (WHERE paid_at>=date_trunc('month',NOW())),0)::bigint AS month_toman
      FROM subscription_payments WHERE status='paid'`)
  ]);
  res.json({salons:salons.rows[0],subscriptions:subs.rows[0],payments:payments.rows[0],revenue:{totalToman:Number(revenue.rows[0].total_toman),monthToman:Number(revenue.rows[0].month_toman)}});
});
router.get('/owner/salons', allowRoles('owner'), async (req,res) => {
  const q=String(req.query.q||'').trim().slice(0,100);
  const status=String(req.query.status||'all');
  const limit=Math.max(1,Math.min(100,Number(req.query.limit)||50));
  const r=await pool.query(`SELECT s.id,s.name,s.gender,s.phone,s.is_active,s.created_at,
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
  const r=await pool.query(`SELECT p.id,p.name,p.max_employees,p.max_branches,p.features,p.is_active,pr.term_months,pr.price_toman,pr.is_active AS price_active
    FROM subscription_plans p LEFT JOIN subscription_plan_prices pr ON pr.plan_id=p.id ORDER BY p.id,pr.term_months`);
  const inc=await setting('subscription_price_increase_percent',0); const grouped=new Map();
  for(const x of r.rows){if(!grouped.has(x.id))grouped.set(x.id,{...asPlan(x),prices:[]});if(x.term_months)grouped.get(x.id).prices.push({termMonths:x.term_months,priceToman:Number(x.price_toman),isActive:x.price_active});}
  res.json({plans:[...grouped.values()],increasePercent:inc});
});
router.patch('/owner/config', allowRoles('owner'), async (req,res) => {
  const body=z.object({increasePercent:z.number().min(0).max(1000).optional(),prices:z.array(z.object({planId:uuid,termMonths:terms,priceToman:z.number().int().min(0).max(100000000000),isActive:z.boolean()})).max(100).optional(),plans:z.array(z.object({planId:uuid,isActive:z.boolean()})).max(30).optional()}).refine(v=>v.increasePercent!==undefined||v.prices!==undefined||v.plans!==undefined).parse(req.body);
  const client=await pool.connect();
  try{await client.query('BEGIN');
    if(body.increasePercent!==undefined) await client.query("INSERT INTO system_settings(key,value) VALUES('subscription_price_increase_percent',$1::jsonb) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()",[JSON.stringify(body.increasePercent)]);
    for(const p of body.plans||[]){const updated=await client.query('UPDATE subscription_plans SET is_active=$2 WHERE id=$1 RETURNING id',[p.planId,p.isActive]);if(!updated.rowCount)throw new HttpError(404,'پلن پیدا نشد.','PLAN_NOT_FOUND');}
    for(const p of body.prices||[]){const exists=await client.query('SELECT id FROM subscription_plans WHERE id=$1',[p.planId]);if(!exists.rowCount)throw new HttpError(404,'پلن پیدا نشد.','PLAN_NOT_FOUND');
      await client.query(`INSERT INTO subscription_plan_prices(plan_id,term_months,price_toman,is_active) VALUES($1,$2,$3,$4)
        ON CONFLICT(plan_id,term_months) DO UPDATE SET price_toman=EXCLUDED.price_toman,is_active=EXCLUDED.is_active,updated_at=NOW()`,[p.planId,p.termMonths,p.priceToman,p.isActive]);}
    await client.query("INSERT INTO audit_logs(actor_user_id,action,entity_type,metadata) VALUES($1,'subscription.pricing_updated','system_setting',$2::jsonb)",[req.user.id,JSON.stringify({increasePercent:body.increasePercent,priceCount:body.prices?.length||0,planCount:body.plans?.length||0})]);
    await client.query('COMMIT');res.json({ok:true});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
});


// Platform owner: user directory, account status controls and salon dossier.
router.get('/owner/users', allowRoles('owner'), async (req,res) => {
  const q=String(req.query.q||'').trim().slice(0,100);
  const role=['all','salon_manager','barber','customer'].includes(String(req.query.role))?String(req.query.role):'all';
  const status=['all','active','inactive'].includes(String(req.query.status))?String(req.query.status):'all';
  const limit=Math.max(1,Math.min(100,Number(req.query.limit)||50));
  const r=await pool.query(`SELECT u.id,u.full_name,u.phone,u.email,u.role,u.is_active,u.created_at,
      COUNT(DISTINCT s.id)::int AS salon_count,COUNT(DISTINCT e.id)::int AS employee_count
    FROM users u LEFT JOIN salons s ON s.owner_user_id=u.id LEFT JOIN employees e ON e.user_id=u.id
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
