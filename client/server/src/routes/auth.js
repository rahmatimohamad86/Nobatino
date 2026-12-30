const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { issueSession, clearSession, requireAuth } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');

const router = express.Router();
const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(10).max(20),
  gender: z.enum(['male', 'female']),
  email: z.string().trim().email().max(254).optional().or(z.literal('')),
  password: z.string().min(10).max(128)
});
const loginSchema = z.object({ identifier: z.string().trim().min(3).max(254), password: z.string().min(1).max(128) });

function normalizePhone(value) {
  return String(value || '')
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[\s()-]/g, '');
}

router.post('/register', async (req, res) => {
  const data = registerSchema.parse(req.body);
  const phone = normalizePhone(data.phone);
  if (!/^\+?[0-9]{10,15}$/.test(phone)) {
    throw new HttpError(400, 'شماره تماس معتبر نیست.', 'INVALID_PHONE');
  }
  const email = data.email || null;
  const passwordHash = await bcrypt.hash(data.password, 12);
  const result = await pool.query(
    `INSERT INTO users (full_name, phone, email, password_hash, role, gender)
     VALUES ($1, $2, $3, $4, 'customer', $5)
     RETURNING id, full_name, phone, email, role, gender`,
    [data.fullName, phone, email, passwordHash, data.gender]
  );
  const user = result.rows[0];
  issueSession(res, { id: user.id, role: user.role, email: user.email });
  res.status(201).json({ user: { id: user.id, fullName: user.full_name, phone: user.phone, email: user.email, gender: user.gender, role: user.role } });
});

router.post('/login', async (req, res) => {
  const data = loginSchema.parse(req.body);
  const identifier = data.identifier.includes('@') ? data.identifier : normalizePhone(data.identifier);
  const result = await pool.query(
    `SELECT id, full_name, phone, email, role, gender, password_hash, is_active
       FROM users WHERE lower(email) = lower($1) OR phone = $2 LIMIT 1`,
    [data.identifier, identifier]
  );
  const user = result.rows[0];
  const valid = user && user.is_active && await bcrypt.compare(data.password, user.password_hash);
  if (!valid) throw new HttpError(401, 'شماره تماس یا رمز عبور صحیح نیست.', 'INVALID_CREDENTIALS');
  issueSession(res, user);
  res.json({ user: { id: user.id, fullName: user.full_name, phone: user.phone, email: user.email, gender: user.gender, role: user.role } });
});

router.post('/logout', (_req, res) => {
  clearSession(res);
  res.status(204).end();
});

router.get('/me', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT id, full_name, phone, email, role, gender FROM users WHERE id = $1 AND is_active = TRUE`,
    [req.user.id]
  );
  if (!result.rowCount) throw new HttpError(401, 'حساب کاربری فعال نیست.', 'USER_INACTIVE');
  const user = result.rows[0];
  res.json({ user: { id: user.id, fullName: user.full_name, phone: user.phone, email: user.email, gender: user.gender, role: user.role } });
});

const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(10).max(20),
  gender: z.enum(['male', 'female']),
  email: z.string().trim().email().max(254).optional().or(z.literal(''))
});

router.patch('/me', requireAuth, async (req, res) => {
  if (req.user.role !== 'customer') throw new HttpError(403, 'این بخش مخصوص مشتریان است.', 'FORBIDDEN');
  const data = profileSchema.parse(req.body);
  const phone = normalizePhone(data.phone);
  if (!/^\+?[0-9]{10,15}$/.test(phone)) throw new HttpError(400, 'شماره تماس معتبر نیست.', 'INVALID_PHONE');
  const result = await pool.query(
    `UPDATE users SET full_name=$1, phone=$2, email=$3, gender=$4, updated_at=NOW()
      WHERE id=$5 AND role='customer' AND is_active=TRUE
      RETURNING id, full_name, phone, email, gender, role`,
    [data.fullName, phone, data.email || null, data.gender, req.user.id]
  );
  if (!result.rowCount) throw new HttpError(404, 'حساب مشتری پیدا نشد.', 'CUSTOMER_NOT_FOUND');
  const user = result.rows[0];
  await pool.query(
    `INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
     VALUES($1,'customer.profile_updated','user',$1,$2::jsonb)`,
    [req.user.id, JSON.stringify({ fields: Object.keys(data) })]
  );
  res.json({ user: { id: user.id, fullName: user.full_name, phone: user.phone, email: user.email, gender: user.gender, role: user.role } });
});

module.exports = router;
