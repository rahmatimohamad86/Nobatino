const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { issueSession, clearSession, requireAuth } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');
const { normalizePhone, normalizeLoginIdentifier } = require('../utils/identity');

const router = express.Router();
const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  username: z.string().trim().min(3).max(32).regex(/^[\p{L}\p{N}._-]+$/u).transform((value) => value.toLocaleLowerCase()),
  phone: z.string().trim().transform(normalizePhone).pipe(z.string().regex(/^\+?[0-9]{10,15}$/)),
  email: z.string().trim().email().max(254).transform((value) => value.toLocaleLowerCase()).optional().or(z.literal('')),
  password: z.string().min(10).max(128)
});
const loginSchema = z.object({ identifier: z.string().trim().min(3).max(254), password: z.string().min(1).max(128) });

router.post('/register', async (req, res) => {
  const data = registerSchema.parse(req.body);
  const email = data.email || null;
  const passwordHash = await bcrypt.hash(data.password, 12);
  const result = await pool.query(
    `INSERT INTO users (full_name, username, phone, email, password_hash, role)
     VALUES ($1, $2, $3, $4, $5, 'customer')
     RETURNING id, full_name, username, phone, email, role`,
    [data.fullName, data.username, data.phone, email, passwordHash]
  );
  const user = result.rows[0];
  issueSession(res, { id: user.id, role: user.role, email: user.email });
  res.status(201).json({ user: { id: user.id, fullName: user.full_name, username: user.username, phone: user.phone, email: user.email, role: user.role } });
});

router.post('/login', async (req, res) => {
  const data = loginSchema.parse(req.body);
  const identity = normalizeLoginIdentifier(data.identifier);
  const result = await pool.query(
    `SELECT id, full_name, username, phone, email, role, password_hash, is_active
       FROM users
      WHERE (username IS NOT NULL AND lower(username) = $1)
         OR (email IS NOT NULL AND lower(email) = $1)
         OR ($2::text IS NOT NULL AND regexp_replace(
              translate(phone, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'),
              '[^0-9+]', '', 'g'
            ) = $2)
      ORDER BY CASE WHEN username IS NOT NULL AND lower(username) = $1 THEN 0
                    WHEN email IS NOT NULL AND lower(email) = $1 THEN 1 ELSE 2 END
      LIMIT 1`,
    [identity.identifier, identity.phone]
  );
  const user = result.rows[0];
  const valid = user && user.is_active && await bcrypt.compare(data.password, user.password_hash);
  if (!valid) throw new HttpError(401, 'نام کاربری، شماره تماس، ایمیل یا رمز عبور صحیح نیست.', 'INVALID_CREDENTIALS');
  issueSession(res, user);
  res.json({ user: { id: user.id, fullName: user.full_name, username: user.username, phone: user.phone, email: user.email, role: user.role } });
});

router.post('/logout', (_req, res) => {
  clearSession(res);
  res.status(204).end();
});

router.get('/me', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT id, full_name, username, phone, email, role FROM users WHERE id = $1 AND is_active = TRUE`,
    [req.user.id]
  );
  if (!result.rowCount) throw new HttpError(401, 'حساب کاربری فعال نیست.', 'USER_INACTIVE');
  const user = result.rows[0];
  res.json({ user: { id: user.id, fullName: user.full_name, username: user.username, phone: user.phone, email: user.email, role: user.role } });
});

module.exports = router;
