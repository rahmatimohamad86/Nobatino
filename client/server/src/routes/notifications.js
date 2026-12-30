const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');
const { templates } = require('../services/notifications');
const router = express.Router();
router.use(allowRoles('owner', 'salon_manager'));
const uuid = z.string().uuid();
async function ownedSalon(id, userId) {
  const r = await pool.query('SELECT id FROM salons WHERE id=$1 AND owner_user_id=$2', [id,userId]);
  if (!r.rowCount) throw new HttpError(404,'سالن پیدا نشد یا دسترسی ندارید.','SALON_NOT_FOUND');
}
router.get('/salons/:salonId/outbox', async (req,res) => {
  const salonId=uuid.parse(req.params.salonId); await ownedSalon(salonId,req.user.id);
  const result=await pool.query(`SELECT id,channel,event_type,recipient,message,status,attempts,scheduled_at,sent_at,last_error,created_at FROM notification_outbox WHERE salon_id=$1 ORDER BY created_at DESC LIMIT 200`,[salonId]);
  res.json({notifications:result.rows,deliveryConfigured:Boolean(process.env.SMS_PROVIDER_URL && process.env.SMS_PROVIDER_TOKEN),providerNote:'ارسال واقعی تا زمان اتصال و آزمون ارائه‌دهنده پیامک غیرفعال است.'});
});
router.get('/templates', (_req,res)=>res.json({templates}));
router.put('/salons/:salonId/templates/:eventType', async (req,res)=>{
  const salonId=uuid.parse(req.params.salonId); await ownedSalon(salonId,req.user.id);
  const eventType=z.enum(['booking_received','booking_confirmed','booking_rejected','booking_cancelled','booking_reminder','payment_received']).parse(req.params.eventType);
  const body=z.object({message:z.string().trim().min(5).max(500),enabled:z.boolean().default(true)}).parse(req.body);
  await pool.query(`INSERT INTO salon_notification_settings(salon_id,event_type,message_template,is_enabled,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(salon_id,event_type) DO UPDATE SET message_template=EXCLUDED.message_template,is_enabled=EXCLUDED.is_enabled,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,[salonId,eventType,body.message,body.enabled,req.user.id]);
  await pool.query(`INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES($1,'notification.template_updated','salon',$2,$3::jsonb)`,[req.user.id,salonId,JSON.stringify({eventType,enabled:body.enabled})]);
  res.json({ok:true,eventType});
});
module.exports=router;
