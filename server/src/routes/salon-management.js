const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');
const { parseEmployeeRegistration } = require('../utils/employee-registration');

const router = express.Router();
router.use(allowRoles('owner', 'salon_manager'));

const MANAGER_PERMISSION_KEYS = [
  'appointments.view', 'appointments.manage', 'customers.view', 'customers.manage',
  'services.manage', 'employees.manage', 'branches.view', 'finance.view',
  'finance.manage', 'reports.view'
];

const salonSchema = z.object({
  name: z.string().trim().min(2).max(160),
  gender: z.enum(['male', 'female']),
  description: z.string().trim().max(4000).optional().default(''),
  phone: z.string().trim().max(20).optional().nullable(),
  logoUrl: z.string().url().max(2000).optional().nullable(),
  coverUrl: z.string().url().max(2000).optional().nullable()
});
const branchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().min(5).max(2000),
  city: z.string().trim().min(2).max(100),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional()
});

async function ownedSalon(salonId, userId) {
  const result = await pool.query(
    `SELECT s.id, s.name, s.gender, s.description, s.phone, s.logo_url, s.cover_url, s.is_active
       FROM salons s
      WHERE s.id = $1
        AND (s.owner_user_id = $2 OR (
          SELECT COUNT(*)
            FROM salon_user_permissions p
           WHERE p.salon_id = s.id AND p.user_id = $2 AND p.allowed = TRUE
             AND p.permission_key = ANY($3::varchar[])
        ) = cardinality($3::varchar[]))`,
    [salonId, userId, MANAGER_PERMISSION_KEYS]
  );
  if (!result.rowCount) throw new HttpError(404, 'سالن پیدا نشد یا دسترسی مدیریت آن را ندارید.', 'SALON_NOT_FOUND');
  return result.rows[0];
}

async function audit(userId, action, entityType, entityId, metadata = {}) {
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [userId, action, entityType, entityId, JSON.stringify(metadata)]
  );
}

router.get('/salons', async (req, res) => {
  const result = await pool.query(
    `SELECT s.id, s.name, s.gender, s.description, s.phone, s.logo_url, s.cover_url, s.is_active,
            COUNT(b.id)::int AS branch_count
       FROM salons s LEFT JOIN branches b ON b.salon_id = s.id
      WHERE s.owner_user_id = $1 OR (
        SELECT COUNT(*)
          FROM salon_user_permissions p
         WHERE p.salon_id = s.id AND p.user_id = $1 AND p.allowed = TRUE
           AND p.permission_key = ANY($2::varchar[])
      ) = cardinality($2::varchar[])
      GROUP BY s.id ORDER BY s.created_at DESC`,
    [req.user.id, MANAGER_PERMISSION_KEYS]
  );
  res.json({ salons: result.rows.map((s) => ({
    id: s.id, name: s.name, gender: s.gender, description: s.description, phone: s.phone,
    logoUrl: s.logo_url, coverUrl: s.cover_url, isActive: s.is_active, branchCount: s.branch_count
  })) });
});

router.get('/salons/:salonId/overview', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const salon = await ownedSalon(salonId, req.user.id);
  const [statsResult, todayResult] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*) FILTER (
           WHERE (a.starts_at AT TIME ZONE 'Asia/Tehran')::date = (NOW() AT TIME ZONE 'Asia/Tehran')::date
             AND a.status NOT IN ('cancelled','rejected')
         )::int AS today_appointments,
         COUNT(*) FILTER (
           WHERE a.status = 'pending' AND a.starts_at >= NOW()
         )::int AS pending_appointments,
         COUNT(*) FILTER (
           WHERE a.status IN ('pending','confirmed')
             AND a.starts_at >= NOW() AND a.starts_at < NOW() + INTERVAL '7 days'
         )::int AS next_week_appointments,
         COUNT(*) FILTER (
           WHERE a.status = 'completed'
             AND a.starts_at >= (DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran')
             AND a.starts_at < ((DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Tehran') + INTERVAL '1 month') AT TIME ZONE 'Asia/Tehran')
         )::int AS completed_this_month,
         COALESCE((
           SELECT SUM(p.amount_toman)
             FROM appointment_payments p
             JOIN appointments ap ON ap.id = p.appointment_id
            WHERE ap.salon_id = $1 AND p.status = 'paid'
              AND COALESCE(p.paid_at, p.created_at) >= (DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran')
              AND COALESCE(p.paid_at, p.created_at) < ((DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Tehran') + INTERVAL '1 month') AT TIME ZONE 'Asia/Tehran')
         ), 0)::bigint AS paid_this_month_toman,
         COALESCE((
           SELECT SUM(ap.total_toman)
             FROM appointments ap
            WHERE ap.salon_id = $1 AND ap.status IN ('confirmed','completed')
              AND ap.starts_at >= (DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran')
              AND ap.starts_at < ((DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Tehran') + INTERVAL '1 month') AT TIME ZONE 'Asia/Tehran')
         ), 0)::bigint AS booked_this_month_toman
       FROM appointments a
      WHERE a.salon_id = $1`, [salonId]
    ),
    pool.query(
      `SELECT a.id, a.customer_name, a.customer_phone, a.starts_at, a.ends_at, a.status,
              a.total_toman, b.name AS branch_name, e.display_name AS employee_name,
              COALESCE(pay.paid_toman, 0)::bigint AS paid_toman,
              COALESCE(svc.service_names, '') AS service_names
         FROM appointments a
         JOIN branches b ON b.id = a.branch_id
         JOIN employees e ON e.id = a.employee_id
         LEFT JOIN LATERAL (
           SELECT SUM(p.amount_toman) FILTER (WHERE p.status = 'paid') AS paid_toman
             FROM appointment_payments p WHERE p.appointment_id = a.id
         ) pay ON TRUE
         LEFT JOIN LATERAL (
           SELECT STRING_AGG(aps.service_name_snapshot, '، ' ORDER BY aps.position) AS service_names
             FROM appointment_services aps WHERE aps.appointment_id = a.id
         ) svc ON TRUE
        WHERE a.salon_id = $1
          AND (a.starts_at AT TIME ZONE 'Asia/Tehran')::date = (NOW() AT TIME ZONE 'Asia/Tehran')::date
          AND a.status NOT IN ('cancelled','rejected')
        ORDER BY a.starts_at ASC LIMIT 8`, [salonId]
    )
  ]);
  const s = statsResult.rows[0];
  res.json({
    salon: { id: salon.id, name: salon.name, gender: salon.gender, isActive: salon.is_active },
    stats: {
      todayAppointments: Number(s.today_appointments || 0),
      pendingAppointments: Number(s.pending_appointments || 0),
      nextWeekAppointments: Number(s.next_week_appointments || 0),
      completedThisMonth: Number(s.completed_this_month || 0),
      paidThisMonthToman: Number(s.paid_this_month_toman || 0),
      bookedThisMonthToman: Number(s.booked_this_month_toman || 0)
    },
    todayAppointments: todayResult.rows.map(row => ({
      id: row.id, customerName: row.customer_name, customerPhone: row.customer_phone,
      startsAt: row.starts_at, endsAt: row.ends_at, status: row.status,
      totalToman: Number(row.total_toman || 0), paidToman: Number(row.paid_toman || 0),
      branchName: row.branch_name, employeeName: row.employee_name,
      serviceNames: row.service_names || ''
    }))
  });
});

router.post('/salons', async (req, res) => {
  const data = salonSchema.parse(req.body);
  const result = await pool.query(
    `INSERT INTO salons (owner_user_id, name, gender, description, phone, logo_url, cover_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id, name, gender, description, phone, logo_url, cover_url, is_active`,
    [req.user.id, data.name, data.gender, data.description, data.phone || null, data.logoUrl || null, data.coverUrl || null]
  );
  const salon = result.rows[0];
  await audit(req.user.id, 'salon.created', 'salon', salon.id, { name: salon.name, gender: salon.gender });
  res.status(201).json({ salon: { id: salon.id, name: salon.name, gender: salon.gender, description: salon.description, phone: salon.phone, logoUrl: salon.logo_url, coverUrl: salon.cover_url, isActive: salon.is_active } });
});

router.patch('/salons/:salonId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const data = salonSchema.partial().refine((value) => Object.keys(value).length > 0, 'حداقل یک فیلد برای ویرایش لازم است.').parse(req.body);
  const map = { name: 'name', gender: 'gender', description: 'description', phone: 'phone', logoUrl: 'logo_url', coverUrl: 'cover_url' };
  const values = [salonId, req.user.id];
  const sets = [];
  for (const [key, column] of Object.entries(map)) {
    if (Object.hasOwn(data, key)) { values.push(data[key] ?? null); sets.push(`${column} = $${values.length}`); }
  }
  sets.push('updated_at = NOW()');
  const result = await pool.query(
    `UPDATE salons SET ${sets.join(', ')} WHERE id = $1 AND owner_user_id = $2
     RETURNING id, name, gender, description, phone, logo_url, cover_url, is_active`, values
  );
  await audit(req.user.id, 'salon.updated', 'salon', salonId, { fields: Object.keys(data) });
  const s = result.rows[0];
  res.json({ salon: { id: s.id, name: s.name, gender: s.gender, description: s.description, phone: s.phone, logoUrl: s.logo_url, coverUrl: s.cover_url, isActive: s.is_active } });
});

router.patch('/salons/:salonId/status', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
  await ownedSalon(salonId, req.user.id);
  await pool.query('UPDATE salons SET is_active = $1, updated_at = NOW() WHERE id = $2 AND owner_user_id = $3', [isActive, salonId, req.user.id]);
  await audit(req.user.id, isActive ? 'salon.activated' : 'salon.deactivated', 'salon', salonId);
  res.json({ id: salonId, isActive });
});

router.get('/salons/:salonId/branches', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    `SELECT id, name, address, city, latitude, longitude, is_active
       FROM branches WHERE salon_id = $1 ORDER BY created_at`, [salonId]
  );
  res.json({ branches: result.rows.map((b) => ({ id: b.id, name: b.name, address: b.address, city: b.city, latitude: b.latitude === null ? null : Number(b.latitude), longitude: b.longitude === null ? null : Number(b.longitude), isActive: b.is_active })) });
});

router.post('/salons/:salonId/branches', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const data = branchSchema.parse(req.body);
  const result = await pool.query(
    `INSERT INTO branches (salon_id, name, address, city, latitude, longitude)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING id, name, address, city, latitude, longitude, is_active`,
    [salonId, data.name, data.address, data.city, data.latitude ?? null, data.longitude ?? null]
  );
  const b = result.rows[0];
  await audit(req.user.id, 'branch.created', 'branch', b.id, { salonId, name: b.name });
  res.status(201).json({ branch: { id: b.id, name: b.name, address: b.address, city: b.city, latitude: b.latitude === null ? null : Number(b.latitude), longitude: b.longitude === null ? null : Number(b.longitude), isActive: b.is_active } });
});

router.patch('/salons/:salonId/branches/:branchId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const branchId = z.string().uuid().parse(req.params.branchId);
  await ownedSalon(salonId, req.user.id);
  const data = branchSchema.partial().refine((value) => Object.keys(value).length > 0, 'حداقل یک فیلد برای ویرایش لازم است.').parse(req.body);
  const map = { name: 'name', address: 'address', city: 'city', latitude: 'latitude', longitude: 'longitude' };
  const values = [branchId, salonId];
  const sets = [];
  for (const [key, column] of Object.entries(map)) {
    if (Object.hasOwn(data, key)) { values.push(data[key] ?? null); sets.push(`${column} = $${values.length}`); }
  }
  const result = await pool.query(
    `UPDATE branches SET ${sets.join(', ')} WHERE id = $1 AND salon_id = $2
     RETURNING id, name, address, city, latitude, longitude, is_active`, values
  );
  if (!result.rowCount) throw new HttpError(404, 'شعبه پیدا نشد.', 'BRANCH_NOT_FOUND');
  await audit(req.user.id, 'branch.updated', 'branch', branchId, { fields: Object.keys(data) });
  const b = result.rows[0];
  res.json({ branch: { id: b.id, name: b.name, address: b.address, city: b.city, latitude: b.latitude === null ? null : Number(b.latitude), longitude: b.longitude === null ? null : Number(b.longitude), isActive: b.is_active } });
});

router.patch('/salons/:salonId/branches/:branchId/status', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const branchId = z.string().uuid().parse(req.params.branchId);
  const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query('UPDATE branches SET is_active = $1 WHERE id = $2 AND salon_id = $3 RETURNING id', [isActive, branchId, salonId]);
  if (!result.rowCount) throw new HttpError(404, 'شعبه پیدا نشد.', 'BRANCH_NOT_FOUND');
  await audit(req.user.id, isActive ? 'branch.activated' : 'branch.deactivated', 'branch', branchId, { salonId });
  res.json({ id: branchId, isActive });
});


const employeeSchema = z.object({
  userId: z.string().uuid(),
  branchId: z.string().uuid(),
  displayName: z.string().trim().min(2).max(120),
  bio: z.string().trim().max(3000).optional().default(''),
  avatarUrl: z.string().url().max(2000).nullable().optional()
});
const employeeServiceSchema = z.object({
  serviceId: z.string().uuid(),
  priceToman: z.number().int().min(0).max(1000000000),
  durationMinutes: z.number().int().min(5).max(720)
});
const workingHoursSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  isWorking: z.boolean().default(true)
}).refine((v) => !v.isWorking || v.startTime < v.endTime, { message: 'ساعت پایان باید بعد از ساعت شروع باشد.' });

async function ownedEmployee(salonId, employeeId, userId) {
  const result = await pool.query(
    `SELECT e.id, e.user_id, e.branch_id, e.display_name, e.bio, e.avatar_url, e.is_active,
            u.full_name, u.username, u.phone, u.email, b.name AS branch_name
       FROM employees e
       JOIN salons s ON s.id = e.salon_id
       JOIN users u ON u.id = e.user_id
       JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id
      WHERE e.id = $1 AND e.salon_id = $2
        AND (s.owner_user_id = $3 OR (
          SELECT COUNT(*) FROM salon_user_permissions p
           WHERE p.salon_id = s.id AND p.user_id = $3 AND p.allowed = TRUE
             AND p.permission_key = ANY($4::varchar[])
        ) = cardinality($4::varchar[]))`,
    [employeeId, salonId, userId, MANAGER_PERMISSION_KEYS]
  );
  if (!result.rowCount) throw new HttpError(404, 'آرایشگر پیدا نشد یا دسترسی ندارید.', 'EMPLOYEE_NOT_FOUND');
  return result.rows[0];
}

router.get('/salons/:salonId/employees', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    `SELECT e.id, e.user_id, e.branch_id, e.display_name, e.bio, e.avatar_url, e.is_active,
            u.full_name, u.username, u.phone, u.email, b.name AS branch_name
       FROM employees e JOIN users u ON u.id = e.user_id
       JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id
      WHERE e.salon_id = $1 ORDER BY e.created_at DESC`, [salonId]
  );
  res.json({ employees: result.rows.map(e => ({ id: e.id, userId: e.user_id, displayName: e.display_name,
    fullName: e.full_name, username: e.username, phone: e.phone, email: e.email, branchId: e.branch_id,
    branchName: e.branch_name, bio: e.bio, avatarUrl: e.avatar_url, isActive: e.is_active })) });
});

router.post('/salons/:salonId/employees', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);

  // Backward-compatible path: attach an already-created barber account by UUID.
  if (req.body?.userId) {
    const data = employeeSchema.parse(req.body);
    const branch = await pool.query('SELECT id FROM branches WHERE id = $1 AND salon_id = $2 AND is_active = TRUE', [data.branchId, salonId]);
    if (!branch.rowCount) throw new HttpError(400, 'شعبه فعال متعلق به این سالن انتخاب نشده است.', 'INVALID_BRANCH');
    const user = await pool.query('SELECT id FROM users WHERE id = $1 AND role = \'barber\' AND is_active = TRUE', [data.userId]);
    if (!user.rowCount) throw new HttpError(400, 'حساب کاربری فعال با نقش آرایشگر پیدا نشد.', 'BARBER_USER_REQUIRED');
    const result = await pool.query(
      `INSERT INTO employees (user_id, salon_id, branch_id, display_name, bio, avatar_url)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, user_id, branch_id, display_name, bio, avatar_url, is_active`,
      [data.userId, salonId, data.branchId, data.displayName, data.bio, data.avatarUrl || null]
    );
    const e = result.rows[0];
    await audit(req.user.id, 'employee.created', 'employee', e.id, { salonId, branchId: e.branch_id, linkedExistingAccount: true });
    return res.status(201).json({ employee: { id: e.id, userId: e.user_id, branchId: e.branch_id,
      displayName: e.display_name, bio: e.bio, avatarUrl: e.avatar_url, isActive: e.is_active } });
  }

  // Main path: create the barber login and employee profile atomically.
  const data = parseEmployeeRegistration(req.body);
  const email = data.email || null;
  const passwordHash = await bcrypt.hash(data.password, 12);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const branch = await client.query(
      'SELECT id FROM branches WHERE id = $1 AND salon_id = $2 AND is_active = TRUE FOR SHARE',
      [data.branchId, salonId]
    );
    if (!branch.rowCount) throw new HttpError(400, 'شعبه فعال متعلق به این سالن انتخاب نشده است.', 'INVALID_BRANCH');

    const userResult = await client.query(
      `INSERT INTO users (full_name, username, phone, email, password_hash, role)
       VALUES ($1,$2,$3,$4,$5,'barber')
       RETURNING id, full_name, username, phone, email, role`,
      [data.fullName, data.username, data.phone, email, passwordHash]
    );
    const user = userResult.rows[0];
    const employeeResult = await client.query(
      `INSERT INTO employees (user_id, salon_id, branch_id, display_name, bio)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, user_id, branch_id, display_name, bio, avatar_url, is_active`,
      [user.id, salonId, data.branchId, data.displayName, data.bio]
    );
    const employee = employeeResult.rows[0];
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, 'employee.created', 'employee', $2, $3::jsonb)`,
      [req.user.id, employee.id, JSON.stringify({ salonId, branchId: employee.branch_id, createdLogin: true, username: user.username })]
    );
    await client.query('COMMIT');
    return res.status(201).json({
      employee: { id: employee.id, userId: employee.user_id, branchId: employee.branch_id,
        displayName: employee.display_name, bio: employee.bio, avatarUrl: employee.avatar_url, isActive: employee.is_active },
      account: { id: user.id, fullName: user.full_name, username: user.username, phone: user.phone, email: user.email, role: user.role }
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    if (error.code === '23505') {
      const constraint = String(error.constraint || '');
      if (constraint.includes('username')) throw new HttpError(409, 'این نام کاربری قبلاً ثبت شده است.', 'USERNAME_ALREADY_EXISTS');
      if (constraint.includes('email')) throw new HttpError(409, 'این ایمیل قبلاً ثبت شده است.', 'EMAIL_ALREADY_EXISTS');
      if (constraint.includes('phone')) throw new HttpError(409, 'این شماره تماس قبلاً حساب کاربری دارد.', 'PHONE_ALREADY_EXISTS');
      if (constraint.includes('employees_user_id')) throw new HttpError(409, 'این حساب قبلاً به‌عنوان آرایشگر ثبت شده است.', 'EMPLOYEE_ALREADY_EXISTS');
    }
    throw error;
  } finally {
    client.release();
  }
});

router.patch('/salons/:salonId/employees/:employeeId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const employeeId = z.string().uuid().parse(req.params.employeeId);
  await ownedEmployee(salonId, employeeId, req.user.id);
  const data = employeeSchema.omit({ userId: true }).partial().refine(v => Object.keys(v).length > 0, 'حداقل یک فیلد لازم است.').parse(req.body);
  if (data.branchId) {
    const branch = await pool.query('SELECT id FROM branches WHERE id = $1 AND salon_id = $2 AND is_active = TRUE', [data.branchId, salonId]);
    if (!branch.rowCount) throw new HttpError(400, 'شعبه فعال متعلق به این سالن انتخاب نشده است.', 'INVALID_BRANCH');
  }
  const map = { branchId: 'branch_id', displayName: 'display_name', bio: 'bio', avatarUrl: 'avatar_url' };
  const values = [employeeId, salonId]; const sets = [];
  for (const [key, column] of Object.entries(map)) if (Object.hasOwn(data, key)) { values.push(data[key] ?? null); sets.push(`${column} = $${values.length}`); }
  sets.push('updated_at = NOW()');
  const result = await pool.query(`UPDATE employees SET ${sets.join(', ')} WHERE id = $1 AND salon_id = $2 RETURNING id, branch_id, display_name, bio, avatar_url, is_active`, values);
  await audit(req.user.id, 'employee.updated', 'employee', employeeId, { fields: Object.keys(data) });
  const e = result.rows[0];
  res.json({ employee: { id: e.id, branchId: e.branch_id, displayName: e.display_name, bio: e.bio, avatarUrl: e.avatar_url, isActive: e.is_active } });
});

router.patch('/salons/:salonId/employees/:employeeId/status', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const employeeId = z.string().uuid().parse(req.params.employeeId);
  const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
  await ownedEmployee(salonId, employeeId, req.user.id);
  await pool.query('UPDATE employees SET is_active = $1, updated_at = NOW() WHERE id = $2 AND salon_id = $3', [isActive, employeeId, salonId]);
  await audit(req.user.id, isActive ? 'employee.activated' : 'employee.deactivated', 'employee', employeeId, { salonId });
  res.json({ id: employeeId, isActive });
});

router.get('/salons/:salonId/employees/:employeeId/services', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const employeeId = z.string().uuid().parse(req.params.employeeId);
  await ownedEmployee(salonId, employeeId, req.user.id);
  const result = await pool.query(
    `SELECT es.service_id, s.name, es.price_toman, es.duration_minutes, es.is_active
       FROM employee_services es JOIN services s ON s.id = es.service_id
      WHERE es.employee_id = $1 AND s.salon_id = $2 ORDER BY s.name`, [employeeId, salonId]
  );
  res.json({ services: result.rows.map(x => ({ serviceId: x.service_id, name: x.name, priceToman: Number(x.price_toman), durationMinutes: x.duration_minutes, isActive: x.is_active })) });
});

router.put('/salons/:salonId/employees/:employeeId/services', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const employeeId = z.string().uuid().parse(req.params.employeeId);
  await ownedEmployee(salonId, employeeId, req.user.id);
  const data = z.array(employeeServiceSchema).max(200).parse(req.body.services);
  const ids = data.map(x => x.serviceId);
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'خدمت تکراری است.', 'DUPLICATE_SERVICE');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const item of data) {
      const valid = await client.query('SELECT id FROM services WHERE id = $1 AND salon_id = $2 AND is_active = TRUE', [item.serviceId, salonId]);
      if (!valid.rowCount) throw new HttpError(400, 'یکی از خدمات متعلق به این سالن نیست یا غیرفعال است.', 'INVALID_SERVICE');
      await client.query(
        `INSERT INTO employee_services (employee_id, service_id, price_toman, duration_minutes, is_active)
         VALUES ($1,$2,$3,$4,TRUE) ON CONFLICT (employee_id, service_id)
         DO UPDATE SET price_toman = EXCLUDED.price_toman, duration_minutes = EXCLUDED.duration_minutes, is_active = TRUE, updated_at = NOW()`,
        [employeeId, item.serviceId, item.priceToman, item.durationMinutes]
      );
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  await audit(req.user.id, 'employee.services_updated', 'employee', employeeId, { serviceIds: ids });
  res.json({ saved: data.length });
});

router.get('/salons/:salonId/employees/:employeeId/working-hours', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const employeeId = z.string().uuid().parse(req.params.employeeId);
  await ownedEmployee(salonId, employeeId, req.user.id);
  const result = await pool.query('SELECT day_of_week, start_time, end_time, is_working FROM working_hours WHERE employee_id = $1 ORDER BY day_of_week', [employeeId]);
  res.json({ workingHours: result.rows.map(x => ({ dayOfWeek: x.day_of_week, startTime: String(x.start_time).slice(0,5), endTime: String(x.end_time).slice(0,5), isWorking: x.is_working })) });
});

router.put('/salons/:salonId/employees/:employeeId/working-hours', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const employeeId = z.string().uuid().parse(req.params.employeeId);
  await ownedEmployee(salonId, employeeId, req.user.id);
  const data = z.array(workingHoursSchema).length(7).parse(req.body.workingHours);
  if (new Set(data.map(x => x.dayOfWeek)).size !== 7) throw new HttpError(400, 'برای هر هفت روز هفته دقیقاً یک برنامه لازم است.', 'INVALID_WEEKLY_SCHEDULE');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const day of data) await client.query(
      `INSERT INTO working_hours (employee_id, day_of_week, start_time, end_time, is_working)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (employee_id, day_of_week)
       DO UPDATE SET start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time, is_working = EXCLUDED.is_working`,
      [employeeId, day.dayOfWeek, day.startTime, day.endTime, day.isWorking]
    );
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  await audit(req.user.id, 'employee.working_hours_updated', 'employee', employeeId);
  res.json({ saved: 7 });
});


const serviceSchema = z.object({
  name: z.string().trim().min(2).max(140),
  gender: z.enum(['male', 'female']),
  categoryId: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(2000).optional().default('')
});
router.get('/salons/:salonId/services', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    `SELECT s.id, s.name, s.gender, s.description, s.is_active, s.category_id,
            c.name AS category_name,
            COUNT(DISTINCT es.employee_id)::int AS assigned_employees
       FROM services s LEFT JOIN service_categories c ON c.id = s.category_id
       LEFT JOIN employee_services es ON es.service_id = s.id AND es.is_active = TRUE
      WHERE s.salon_id = $1 GROUP BY s.id, c.name ORDER BY s.gender, c.name NULLS LAST, s.name`, [salonId]);
  res.json({ services: result.rows.map(s => ({ id:s.id, name:s.name, gender:s.gender, description:s.description,
    isActive:s.is_active, categoryId:s.category_id, categoryName:s.category_name, assignedEmployees:s.assigned_employees })) });
});
router.post('/salons/:salonId/services', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const data = serviceSchema.parse(req.body);
  if (data.categoryId) {
    const category = await pool.query('SELECT id FROM service_categories WHERE id=$1 AND salon_id=$2', [data.categoryId, salonId]);
    if (!category.rowCount) throw new HttpError(400, 'دسته‌بندی متعلق به این سالن نیست.', 'INVALID_CATEGORY');
  }
  const result = await pool.query(
    `INSERT INTO services (salon_id, category_id, gender, name, description)
     VALUES ($1,$2,$3,$4,$5) RETURNING id,name,gender,description,is_active,category_id`,
    [salonId, data.categoryId || null, data.gender, data.name, data.description]);
  const service = result.rows[0];
  await audit(req.user.id, 'service.created', 'service', service.id, { salonId });
  res.status(201).json({ service: { id:service.id, name:service.name, gender:service.gender, description:service.description, isActive:service.is_active, categoryId:service.category_id } });
});
router.patch('/salons/:salonId/services/:serviceId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const serviceId = z.string().uuid().parse(req.params.serviceId);
  await ownedSalon(salonId, req.user.id);
  const data = serviceSchema.partial().refine(v => Object.keys(v).length > 0, 'حداقل یک فیلد لازم است.').parse(req.body);
  if (data.categoryId) {
    const category = await pool.query('SELECT id FROM service_categories WHERE id=$1 AND salon_id=$2', [data.categoryId, salonId]);
    if (!category.rowCount) throw new HttpError(400, 'دسته‌بندی متعلق به این سالن نیست.', 'INVALID_CATEGORY');
  }
  const cols = { name:'name', gender:'gender', description:'description', categoryId:'category_id' };
  const values = [serviceId, salonId], sets=[];
  for (const [key,col] of Object.entries(cols)) if (Object.hasOwn(data,key)) { values.push(data[key] ?? null); sets.push(`${col}=$${values.length}`); }
  const result = await pool.query(`UPDATE services SET ${sets.join(', ')} WHERE id=$1 AND salon_id=$2 RETURNING id`, values);
  if (!result.rowCount) throw new HttpError(404, 'خدمت پیدا نشد.', 'SERVICE_NOT_FOUND');
  await audit(req.user.id, 'service.updated', 'service', serviceId, { fields:Object.keys(data) });
  res.json({ id:serviceId, updated:true });
});
router.patch('/salons/:salonId/services/:serviceId/status', async (req,res) => {
  const salonId=z.string().uuid().parse(req.params.salonId), serviceId=z.string().uuid().parse(req.params.serviceId);
  const {isActive}=z.object({isActive:z.boolean()}).parse(req.body); await ownedSalon(salonId,req.user.id);
  const result=await pool.query('UPDATE services SET is_active=$1 WHERE id=$2 AND salon_id=$3 RETURNING id',[isActive,serviceId,salonId]);
  if(!result.rowCount) throw new HttpError(404,'خدمت پیدا نشد.','SERVICE_NOT_FOUND');
  await audit(req.user.id,isActive?'service.activated':'service.deactivated','service',serviceId);
  res.json({id:serviceId,isActive});
});

module.exports = router;
