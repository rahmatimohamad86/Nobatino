const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');
const { ensureSalonServiceCatalog, assignCatalogToSoleActiveEmployee } = require('../services/salon-catalog');

const router = express.Router();
router.use(allowRoles('owner', 'salon_manager'));

function normalizePhone(value) {
  return String(value || '')
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[\s()-]/g, '');
}

const salonSchema = z.object({
  name: z.string().trim().min(2).max(160),
  gender: z.enum(['male', 'female']),
  description: z.string().trim().max(4000).optional().default(''),
  phone: z.string().trim().max(20).optional().nullable(),
  logoUrl: z.string().url().max(2000).optional().nullable(),
  coverUrl: z.string().url().max(2000).optional().nullable(),
  isPublished: z.boolean().optional().default(false)
});
const branchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().min(5).max(2000),
  province: z.string().trim().min(2).max(100).optional().default(''),
  city: z.string().trim().min(2).max(100),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional()
});

async function ownedSalon(salonId, userId) {
  const result = await pool.query(
    `SELECT s.id, s.name, s.gender, s.description, s.phone, s.logo_url, s.cover_url, s.is_active, s.is_published
       FROM salons s
      WHERE s.id = $1 AND (s.owner_user_id = $2 OR EXISTS (
        SELECT 1 FROM salon_manager_memberships sm
         WHERE sm.salon_id = s.id AND sm.manager_user_id = $2
      ))`,
    [salonId, userId]
  );
  if (!result.rowCount) throw new HttpError(404, 'سالن پیدا نشد یا دسترسی مدیریت آن را ندارید.', 'SALON_NOT_FOUND');
  return result.rows[0];
}

async function requireSalonOwner(salonId, userId) {
  const result = await pool.query(
    `SELECT id FROM salons s WHERE s.id = $1 AND (s.owner_user_id = $2 OR EXISTS (
       SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id = s.id AND sm.manager_user_id = $2
     ))`, [salonId, userId]
  );
  if (!result.rowCount) throw new HttpError(403, 'این عملیات فقط برای مدیران مجاز همین سالن امکان‌پذیر است.', 'SALON_OWNER_REQUIRED');
}

async function audit(userId, action, entityType, entityId, metadata = {}) {
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [userId, action, entityType, entityId, JSON.stringify(metadata)]
  );
}

router.get('/salons/:salonId/readiness', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const salon = await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM branches b
         WHERE b.salon_id = s.id AND b.is_active = TRUE) AS active_branches,
       (SELECT COUNT(*)::int FROM services sv
         WHERE sv.salon_id = s.id AND sv.is_active = TRUE) AS active_services,
       (SELECT COUNT(*)::int FROM employees e
          JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id AND b.is_active = TRUE
         WHERE e.salon_id = s.id AND e.is_active = TRUE) AS active_employees,
       (SELECT COUNT(DISTINCT es.service_id)::int
          FROM employee_services es
          JOIN employees e ON e.id = es.employee_id AND e.salon_id = s.id AND e.is_active = TRUE
          JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id AND b.is_active = TRUE
          JOIN services sv ON sv.id = es.service_id AND sv.salon_id = s.id AND sv.is_active = TRUE
          JOIN working_hours wh ON wh.employee_id = e.id AND wh.is_working = TRUE
         WHERE es.is_active = TRUE
           AND ((es.price_mode = 'fixed' AND es.price_toman > 0 AND es.price_max_toman = es.price_toman)
             OR (es.price_mode = 'approximate' AND es.price_toman > 0 AND es.price_max_toman >= es.price_toman)
             OR (es.price_mode = 'consultation' AND es.price_toman = 0 AND es.price_max_toman IS NULL))) AS bookable_services,
       (SELECT COUNT(DISTINCT e.id)::int
          FROM employees e
          JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id AND b.is_active = TRUE
          JOIN working_hours wh ON wh.employee_id = e.id AND wh.is_working = TRUE
         WHERE e.salon_id = s.id AND e.is_active = TRUE) AS scheduled_employees
       FROM salons s WHERE s.id = $1`,
    [salonId]
  );
  const row = result.rows[0] || {};
  const counts = {
    activeBranches: Number(row.active_branches || 0),
    activeServices: Number(row.active_services || 0),
    activeEmployees: Number(row.active_employees || 0),
    scheduledEmployees: Number(row.scheduled_employees || 0),
    bookableServices: Number(row.bookable_services || 0)
  };
  const checks = [
    { key: 'salon', label: 'سالن فعال است', done: Boolean(salon.is_active) },
    { key: 'branch', label: 'حداقل یک شعبه فعال ثبت شده', done: counts.activeBranches > 0 },
    { key: 'services', label: 'خدمات فعال ثبت شده', done: counts.activeServices > 0 },
    { key: 'employee', label: 'حداقل یک آرایشگر فعال متصل است', done: counts.activeEmployees > 0 },
    { key: 'schedule', label: 'برای آرایشگر برنامه کاری ثبت شده', done: counts.scheduledEmployees > 0 },
    { key: 'pricing', label: 'حداقل یک خدمت با تعرفه معتبر آماده رزرو است', done: counts.bookableServices > 0 }
  ];
  const blockers = checks.filter(check => !check.done).map(check => check.label);
  const canPublish = blockers.length === 0;
  res.json({
    salon: { id: salonId, name: salon.name, isActive: salon.is_active, isPublished: salon.is_published },
    counts, checks, blockers, canPublish,
    isPublic: Boolean(salon.is_active && salon.is_published && counts.activeBranches > 0),
    message: canPublish ? 'سالن آماده نمایش و دریافت درخواست رزرو است.' : 'برای انتشار عمومی، مراحل تکمیل سالن را انجام بده.'
  });
});

router.get('/salons', async (req, res) => {
  const result = await pool.query(
    `SELECT s.id, s.name, s.gender, s.description, s.phone, s.logo_url, s.cover_url, s.is_active, s.is_published,
            COUNT(b.id)::int AS branch_count
       FROM salons s LEFT JOIN branches b ON b.salon_id = s.id
      WHERE s.owner_user_id = $1 OR EXISTS (
        SELECT 1 FROM salon_manager_memberships sm
         WHERE sm.salon_id = s.id AND sm.manager_user_id = $1
      )
      GROUP BY s.id ORDER BY s.created_at DESC`,
    [req.user.id]
  );
  res.json({ salons: result.rows.map((s) => ({
    id: s.id, name: s.name, gender: s.gender, description: s.description, phone: s.phone,
    logoUrl: s.logo_url, coverUrl: s.cover_url, isActive: s.is_active, isPublished: s.is_published, branchCount: s.branch_count
  })) });
});

const salonRegistrationSchema = salonSchema.extend({
  province: z.string().trim().min(2).max(100),
  branchName: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(100),
  address: z.string().trim().min(5).max(2000)
});

router.post('/salons', async (req, res) => {
  if (!['owner', 'salon_manager'].includes(req.user.role)) {
    throw new HttpError(403, 'فقط مالک سامانه یا مدیر سالن می‌تواند سالن ثبت کند.', 'SALON_REGISTRATION_FORBIDDEN');
  }
  const data = salonRegistrationSchema.parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Make registration safe to retry: a repeated submission for the same
    // manager/name/gender reuses the salon instead of failing with a duplicate.
    const result = await client.query(
      `INSERT INTO salons (owner_user_id, name, gender, description, phone, logo_url, cover_url, is_published)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (owner_user_id, name, gender) DO UPDATE SET
         description = EXCLUDED.description,
         phone = EXCLUDED.phone,
         logo_url = EXCLUDED.logo_url,
         cover_url = EXCLUDED.cover_url,
         is_published = salons.is_published,
         updated_at = NOW()
       RETURNING id, name, gender, description, phone, logo_url, cover_url, is_active, is_published`,
      [req.user.id, data.name, data.gender, data.description, data.phone || null, data.logoUrl || null, data.coverUrl || null, data.isPublished]
    );
    const salon = result.rows[0];

    // Keep an explicit manager-to-salon relationship as well as the owner id.
    // Other management and access-control flows rely on this membership.
    if (req.user.role === 'salon_manager') {
      await client.query(
        `INSERT INTO salon_manager_memberships (salon_id, manager_user_id, created_by)
         VALUES ($1, $2, $2)
         ON CONFLICT (salon_id, manager_user_id) DO NOTHING`,
        [salon.id, req.user.id]
      );
    }

    const branchResult = await client.query(
      `INSERT INTO branches (salon_id, name, address, province, city)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (salon_id, name) DO UPDATE SET
         address = EXCLUDED.address,
         province = EXCLUDED.province,
         city = EXCLUDED.city
       RETURNING id, name, address, province, city, is_active`,
      [salon.id, data.branchName, data.address, data.province, data.city]
    );
    const branch = branchResult.rows[0];
    // A newly registered salon receives its complete gender-specific starter catalogue.
    // Services are visible in the salon manager workspace immediately; they become
    // bookable after the first active barber is connected and receives the suggested prices.
    const catalogSummary = await ensureSalonServiceCatalog(client, salon.id, salon.gender);
    const autoAssignment = await assignCatalogToSoleActiveEmployee(client, salon.id);
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, 'salon.created', 'salon', $2, $3::jsonb)`,
      [req.user.id, salon.id, JSON.stringify({ name: salon.name, gender: salon.gender, branchId: branch.id, registeredByRole: req.user.role })]
    );
    await client.query('COMMIT');
    res.status(201).json({
      salon: { id: salon.id, name: salon.name, gender: salon.gender, description: salon.description, phone: salon.phone, logoUrl: salon.logo_url, coverUrl: salon.cover_url, isActive: salon.is_active },
      branch: { id: branch.id, name: branch.name, address: branch.address, province: branch.province, city: branch.city, isActive: branch.is_active },
      visibility: {
        isPublic: Boolean(salon.is_active && salon.is_published && branch.is_active),
        reason: !salon.is_active ? 'SALON_INACTIVE' : (!salon.is_published ? 'SALON_UNPUBLISHED' : (!branch.is_active ? 'BRANCH_INACTIVE' : null))
      },
      catalog: {
        categoriesAdded: catalogSummary.createdCategories,
        servicesAdded: catalogSummary.createdServices,
        servicesAssignedToSoleBarber: autoAssignment.assignedServices,
        requiresBarberAssignment: autoAssignment.requiresManualAssignment || !autoAssignment.employeeId
      }
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});

router.patch('/salons/:salonId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await requireSalonOwner(salonId, req.user.id);
  const data = salonSchema.partial().refine((value) => Object.keys(value).length > 0, 'حداقل یک فیلد برای ویرایش لازم است.').parse(req.body);
  const map = { name: 'name', gender: 'gender', description: 'description', phone: 'phone', logoUrl: 'logo_url', coverUrl: 'cover_url', isPublished: 'is_published' };
  const values = [salonId, req.user.id];
  const sets = [];
  for (const [key, column] of Object.entries(map)) {
    if (Object.hasOwn(data, key)) { values.push(data[key] ?? null); sets.push(`${column} = $${values.length}`); }
  }
  sets.push('updated_at = NOW()');
  const result = await pool.query(
    `UPDATE salons SET ${sets.join(', ')} WHERE id = $1 AND (owner_user_id = $2 OR EXISTS (
       SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id = salons.id AND sm.manager_user_id = $2
     )) RETURNING id, name, gender, description, phone, logo_url, cover_url, is_active, is_published`, values
  );
  await audit(req.user.id, 'salon.updated', 'salon', salonId, { fields: Object.keys(data) });
  const s = result.rows[0];
  res.json({ salon: { id: s.id, name: s.name, gender: s.gender, description: s.description, phone: s.phone, logoUrl: s.logo_url, coverUrl: s.cover_url, isActive: s.is_active, isPublished: s.is_published } });
});

router.patch('/salons/:salonId/status', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
  await requireSalonOwner(salonId, req.user.id);
  const updated = await pool.query(`UPDATE salons SET is_active = $1, updated_at = NOW()
    WHERE id = $2 AND (owner_user_id = $3 OR EXISTS (
      SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id = salons.id AND sm.manager_user_id = $3
    )) RETURNING id`, [isActive, salonId, req.user.id]);
  if (!updated.rowCount) throw new HttpError(404, 'سالن پیدا نشد یا دسترسی مدیریت آن را ندارید.', 'SALON_NOT_FOUND');
  await audit(req.user.id, isActive ? 'salon.activated' : 'salon.deactivated', 'salon', salonId);
  res.json({ id: salonId, isActive });
});

// Archive instead of physically deleting a salon so invoices, appointments and audit history remain intact.
router.delete('/salons/:salonId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await requireSalonOwner(salonId, req.user.id);
  const result = await pool.query(
    `UPDATE salons SET is_active = FALSE, is_published = FALSE, updated_at = NOW()
      WHERE id = $1 AND (owner_user_id = $2 OR EXISTS (
        SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id = salons.id AND sm.manager_user_id = $2
      )) RETURNING id`,
    [salonId, req.user.id]
  );
  if (!result.rowCount) throw new HttpError(404, 'سالن پیدا نشد.', 'SALON_NOT_FOUND');
  await audit(req.user.id, 'salon.archived', 'salon', salonId, { reason: 'manager_requested_delete' });
  res.json({ id: salonId, archived: true, isActive: false, isPublished: false, message: 'سالن از فهرست عمومی خارج و بایگانی شد؛ سوابق رزرو و پرداخت حفظ شده‌اند.' });
});

router.patch('/salons/:salonId/publication', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const { isPublished } = z.object({ isPublished: z.boolean() }).parse(req.body);
  const salon = await ownedSalon(salonId, req.user.id);
  if (isPublished) {
    const readiness = await pool.query(
      `SELECT
         EXISTS(SELECT 1 FROM branches b WHERE b.salon_id=$1 AND b.is_active=TRUE) AS has_branch,
         EXISTS(SELECT 1 FROM services sv WHERE sv.salon_id=$1 AND sv.is_active=TRUE) AS has_service,
         EXISTS(
           SELECT 1 FROM employee_services es
           JOIN employees e ON e.id=es.employee_id AND e.salon_id=$1 AND e.is_active=TRUE
           JOIN branches b ON b.id=e.branch_id AND b.salon_id=e.salon_id AND b.is_active=TRUE
           JOIN services sv ON sv.id=es.service_id AND sv.salon_id=$1 AND sv.is_active=TRUE
           JOIN working_hours wh ON wh.employee_id=e.id AND wh.is_working=TRUE
           WHERE es.is_active=TRUE AND (
             (es.price_mode='fixed' AND es.price_toman>0 AND es.price_max_toman=es.price_toman)
             OR (es.price_mode='approximate' AND es.price_toman>0 AND es.price_max_toman>=es.price_toman)
             OR (es.price_mode='consultation' AND es.price_toman=0 AND es.price_max_toman IS NULL)
           )
         ) AS has_bookable_service`,
      [salonId]
    );
    const row = readiness.rows[0];
    const blockers = [];
    if (!salon.is_active) blockers.push('ابتدا سالن را فعال کن.');
    if (!row.has_branch) blockers.push('حداقل یک شعبه فعال ثبت کن.');
    if (!row.has_service) blockers.push('خدمات سالن را از کاتالوگ اضافه کن.');
    if (!row.has_bookable_service) blockers.push('حداقل یک آرایشگر با برنامه کاری و تعرفه معتبر به خدمت فعال متصل کن.');
    if (blockers.length) {
      throw new HttpError(409, `سالن هنوز آماده انتشار نیست: ${blockers.join(' ')}`, 'SALON_NOT_READY');
    }
  }
  const result = await pool.query(
    'UPDATE salons SET is_published = $1, updated_at = NOW() WHERE id = $2 RETURNING id, is_published',
    [isPublished, salonId]
  );
  await audit(req.user.id, isPublished ? 'salon.published' : 'salon.unpublished', 'salon', salonId);
  res.json({ id: result.rows[0].id, isPublished: result.rows[0].is_published });
});

router.get('/salons/:salonId/branches', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    `SELECT id, name, address, province, city, latitude, longitude, is_active
       FROM branches WHERE salon_id = $1 ORDER BY created_at`, [salonId]
  );
  res.json({ branches: result.rows.map((b) => ({ id: b.id, name: b.name, address: b.address, province: b.province, city: b.city, latitude: b.latitude === null ? null : Number(b.latitude), longitude: b.longitude === null ? null : Number(b.longitude), isActive: b.is_active })) });
});

router.post('/salons/:salonId/branches', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const data = branchSchema.parse(req.body);
  const result = await pool.query(
    `INSERT INTO branches (salon_id, name, address, province, city, latitude, longitude)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id, name, address, province, city, latitude, longitude, is_active`,
    [salonId, data.name, data.address, data.province, data.city, data.latitude ?? null, data.longitude ?? null]
  );
  const b = result.rows[0];
  await audit(req.user.id, 'branch.created', 'branch', b.id, { salonId, name: b.name });
  res.status(201).json({ branch: { id: b.id, name: b.name, address: b.address, province: b.province, city: b.city, latitude: b.latitude === null ? null : Number(b.latitude), longitude: b.longitude === null ? null : Number(b.longitude), isActive: b.is_active } });
});

router.patch('/salons/:salonId/branches/:branchId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const branchId = z.string().uuid().parse(req.params.branchId);
  await ownedSalon(salonId, req.user.id);
  const data = branchSchema.partial().refine((value) => Object.keys(value).length > 0, 'حداقل یک فیلد برای ویرایش لازم است.').parse(req.body);
  const map = { name: 'name', address: 'address', province: 'province', city: 'city', latitude: 'latitude', longitude: 'longitude' };
  const values = [branchId, salonId];
  const sets = [];
  for (const [key, column] of Object.entries(map)) {
    if (Object.hasOwn(data, key)) { values.push(data[key] ?? null); sets.push(`${column} = $${values.length}`); }
  }
  const result = await pool.query(
    `UPDATE branches SET ${sets.join(', ')} WHERE id = $1 AND salon_id = $2
     RETURNING id, name, address, province, city, latitude, longitude, is_active`, values
  );
  if (!result.rowCount) throw new HttpError(404, 'شعبه پیدا نشد.', 'BRANCH_NOT_FOUND');
  await audit(req.user.id, 'branch.updated', 'branch', branchId, { fields: Object.keys(data) });
  const b = result.rows[0];
  res.json({ branch: { id: b.id, name: b.name, address: b.address, province: b.province, city: b.city, latitude: b.latitude === null ? null : Number(b.latitude), longitude: b.longitude === null ? null : Number(b.longitude), isActive: b.is_active } });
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

// Branch removal is a soft delete: existing appointments still reference the branch.
router.delete('/salons/:salonId/branches/:branchId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const branchId = z.string().uuid().parse(req.params.branchId);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    'UPDATE branches SET is_active = FALSE WHERE id = $1 AND salon_id = $2 RETURNING id',
    [branchId, salonId]
  );
  if (!result.rowCount) throw new HttpError(404, 'شعبه پیدا نشد.', 'BRANCH_NOT_FOUND');
  await audit(req.user.id, 'branch.archived', 'branch', branchId, { salonId });
  res.json({ id: branchId, archived: true, isActive: false, message: 'شعبه بایگانی شد؛ سوابق قبلی حفظ شده‌اند.' });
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
  durationMinutes: z.number().int().min(5).max(720),
  priceMode: z.enum(['fixed', 'approximate', 'consultation']).optional(),
  priceMinToman: z.number().int().min(0).max(1000000000).optional(),
  priceMaxToman: z.number().int().min(0).max(1000000000).nullable().optional()
}).superRefine((value, context) => {
  if (value.priceMode === 'fixed' && (!Number.isInteger(value.priceMinToman) || value.priceMinToman < 1 || (value.priceMaxToman ?? value.priceMinToman) !== value.priceMinToman)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'برای قیمت ثابت، یک مبلغ معتبر وارد کن.' });
  }
  if (value.priceMode === 'approximate' && (!Number.isInteger(value.priceMinToman) || value.priceMinToman < 1 || !Number.isInteger(value.priceMaxToman) || value.priceMaxToman < value.priceMinToman)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'بازه قیمت تقریبی معتبر نیست.' });
  }
  if (value.priceMode === 'consultation' && (value.priceMinToman !== 0 || value.priceMaxToman != null)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'برای قیمت پس از مشاوره مبلغ وارد نکن.' });
  }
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
            u.full_name, u.phone, u.email, b.name AS branch_name
       FROM employees e
       JOIN salons s ON s.id = e.salon_id
       JOIN users u ON u.id = e.user_id
       JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id
      WHERE e.id = $1 AND e.salon_id = $2 AND (s.owner_user_id = $3 OR EXISTS (SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id=s.id AND sm.manager_user_id=$3))`,
    [employeeId, salonId, userId]
  );
  if (!result.rowCount) throw new HttpError(404, 'آرایشگر پیدا نشد یا دسترسی ندارید.', 'EMPLOYEE_NOT_FOUND');
  return result.rows[0];
}

// Salon managers can create a barber login and attach the employee profile in one transaction.
// This keeps new accounts immediately usable from the barber dashboard without owner-side manual linking.
router.post('/salons/:salonId/barber-accounts', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const body = z.object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(10).max(20),
    email: z.string().trim().email().max(254).optional().or(z.literal('')),
    password: z.string().min(10).max(128),
    branchId: z.string().uuid(),
    displayName: z.string().trim().min(2).max(120).optional().or(z.literal('')),
    bio: z.string().trim().max(3000).optional().default('')
  }).parse(req.body);
  const phone = normalizePhone(body.phone);
  if (!/^\+?[0-9]{10,15}$/.test(phone)) {
    throw new HttpError(400, 'شماره موبایل آرایشگر معتبر نیست.', 'INVALID_PHONE');
  }
  const email = body.email || null;
  const passwordHash = await bcrypt.hash(body.password, 12);
  const client = await pool.connect();
  let user, employee;
  try {
    await client.query('BEGIN');
    const branch = await client.query(
      'SELECT id FROM branches WHERE id=$1 AND salon_id=$2 AND is_active=TRUE FOR UPDATE',
      [body.branchId, salonId]
    );
    if (!branch.rowCount) throw new HttpError(400, 'شعبه فعال متعلق به این سالن انتخاب نشده است.', 'INVALID_BRANCH');
    const duplicate = await client.query(
      `SELECT id FROM users WHERE phone=$1 OR ($2::text IS NOT NULL AND lower(email)=lower($2)) LIMIT 1`,
      [phone, email]
    );
    if (duplicate.rowCount) throw new HttpError(409, 'این شماره موبایل یا ایمیل قبلاً حساب کاربری دارد.', 'BARBER_ACCOUNT_EXISTS');
    const createdUser = await client.query(
      `INSERT INTO users (full_name, phone, email, password_hash, role, is_active)
       VALUES ($1,$2,$3,$4,'barber',TRUE)
       RETURNING id, full_name, phone, email, role`,
      [body.fullName, phone, email, passwordHash]
    );
    user = createdUser.rows[0];
    const createdEmployee = await client.query(
      `INSERT INTO employees (user_id, salon_id, branch_id, display_name, bio)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, user_id, salon_id, branch_id, display_name, bio, is_active`,
      [user.id, salonId, body.branchId, body.displayName || body.fullName, body.bio]
    );
    employee = createdEmployee.rows[0];
    await client.query(
      `INSERT INTO salon_user_branch_access (salon_id,user_id,branch_id,updated_by)
       VALUES ($1,$2,$3,$4) ON CONFLICT (salon_id,user_id,branch_id)
       DO UPDATE SET updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
      [salonId, user.id, body.branchId, req.user.id]
    );
    for (let day = 0; day <= 6; day += 1) {
      await client.query(
        `INSERT INTO working_hours (employee_id,day_of_week,start_time,end_time,is_working)
         VALUES ($1,$2,'09:00','19:00',$3) ON CONFLICT (employee_id,day_of_week) DO NOTHING`,
        [employee.id, day, day !== 5]
      );
    }
    // If this is the salon's first and only active barber, attach the starter
    // catalogue with approximate suggested ranges. For multi-barber salons,
    // the manager explicitly chooses each specialist's services.
    const autoAssignment = await assignCatalogToSoleActiveEmployee(client, salonId);
    await client.query(
      `INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
       VALUES($1,'salon.barber_account_created','employee',$2,$3::jsonb)`,
      [req.user.id, employee.id, JSON.stringify({ salonId, branchId: body.branchId, barberUserId: user.id, phone })]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      throw new HttpError(409, 'این شماره موبایل یا ایمیل قبلاً برای یک حساب استفاده شده است.', 'BARBER_ACCOUNT_EXISTS');
    }
    throw error;
  } finally {
    client.release();
  }
  res.status(201).json({
    account: { id: user.id, fullName: user.full_name, phone: user.phone, email: user.email, role: user.role },
    employee: { id: employee.id, userId: employee.user_id, branchId: employee.branch_id, displayName: employee.display_name, bio: employee.bio, isActive: employee.is_active },
    login: { identifier: user.phone, dashboard: '/barber.html' },
    catalog: { servicesAssigned: autoAssignment.assignedServices, requiresManualAssignment: autoAssignment.requiresManualAssignment }
  });
});

router.get('/salons/:salonId/employees', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    `SELECT e.id, e.user_id, e.branch_id, e.display_name, e.bio, e.avatar_url, e.is_active,
            u.full_name, u.phone, u.email, b.name AS branch_name
       FROM employees e JOIN users u ON u.id = e.user_id
       JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id
      WHERE e.salon_id = $1 ORDER BY e.created_at DESC`, [salonId]
  );
  res.json({ employees: result.rows.map(e => ({ id: e.id, userId: e.user_id, displayName: e.display_name,
    fullName: e.full_name, phone: e.phone, email: e.email, branchId: e.branch_id,
    branchName: e.branch_name, bio: e.bio, avatarUrl: e.avatar_url, isActive: e.is_active })) });
});

router.get('/salons/:salonId/available-barbers', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    `SELECT u.id,u.full_name,u.email,u.phone FROM users u
      WHERE u.role='barber' AND u.is_active=TRUE
        AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.user_id=u.id)
      ORDER BY u.full_name LIMIT 200`
  );
  res.json({ accounts: result.rows.map(u => ({ userId:u.id, fullName:u.full_name, email:u.email, phone:u.phone })) });
});

router.post('/salons/:salonId/employees', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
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
  // Existing barber accounts need a usable starter schedule too; otherwise
  // assigned and priced services still produce no customer booking slots.
  for (let day = 0; day <= 6; day += 1) {
    await pool.query(
      `INSERT INTO working_hours (employee_id, day_of_week, start_time, end_time, is_working)
       VALUES ($1, $2, '09:00', '19:00', $3)
       ON CONFLICT (employee_id, day_of_week) DO NOTHING`,
      [e.id, day, day !== 5]
    );
  }
  const autoAssignment = await assignCatalogToSoleActiveEmployee(pool, salonId);
  await audit(req.user.id, 'employee.created', 'employee', e.id, { salonId, branchId: e.branch_id, defaultScheduleCreated: true, suggestedServicesAssigned: autoAssignment.assignedServices });
  res.status(201).json({ employee: { id: e.id, userId: e.user_id, branchId: e.branch_id,
    displayName: e.display_name, bio: e.bio, avatarUrl: e.avatar_url, isActive: e.is_active },
    catalog: { servicesAssigned: autoAssignment.assignedServices, requiresManualAssignment: autoAssignment.requiresManualAssignment } });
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

// Removing a numeric price keeps the service assignment, but switches it to consultation pricing.
// This makes the service available to customers with a clear 'price after consultation' notice.
router.delete('/salons/:salonId/employees/:employeeId/services/:serviceId/price', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const employeeId = z.string().uuid().parse(req.params.employeeId);
  const serviceId = z.string().uuid().parse(req.params.serviceId);
  await ownedEmployee(salonId, employeeId, req.user.id);
  const result = await pool.query(
    `UPDATE employee_services es SET price_toman = 0, price_max_toman = NULL,
            price_mode = 'consultation', updated_at = NOW()
      FROM services s
     WHERE es.employee_id = $1 AND es.service_id = $2 AND s.id = es.service_id
       AND s.salon_id = $3 AND es.is_active = TRUE
     RETURNING es.service_id, es.price_mode`,
    [employeeId, serviceId, salonId]
  );
  if (!result.rowCount) throw new HttpError(404, 'تعرفه فعال این خدمت برای آرایشگر پیدا نشد.', 'EMPLOYEE_SERVICE_NOT_FOUND');
  await audit(req.user.id, 'employee_service.price_removed', 'service', serviceId, { employeeId, salonId });
  res.json({ serviceId, priceMode: 'consultation', message: 'مبلغ عددی حذف شد؛ خدمت با وضعیت «پس از مشاوره» باقی ماند.' });
});

router.get('/salons/:salonId/employees/:employeeId/services', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const employeeId = z.string().uuid().parse(req.params.employeeId);
  await ownedEmployee(salonId, employeeId, req.user.id);
  const result = await pool.query(
    `SELECT es.service_id, s.name, es.price_toman, es.price_max_toman, es.price_mode, es.duration_minutes, es.is_active
       FROM employee_services es JOIN services s ON s.id = es.service_id
      WHERE es.employee_id = $1 AND s.salon_id = $2 ORDER BY s.name`, [employeeId, salonId]
  );
  res.json({ services: result.rows.map(x => ({ serviceId: x.service_id, name: x.name, priceToman: Number(x.price_toman), priceMinToman: Number(x.price_toman), priceMaxToman: x.price_max_toman == null ? null : Number(x.price_max_toman), priceMode: x.price_mode, durationMinutes: x.duration_minutes, isActive: x.is_active })) });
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
    await client.query(
      `UPDATE employee_services es SET is_active=FALSE, updated_at=NOW()
        FROM services s WHERE es.service_id=s.id AND es.employee_id=$1 AND s.salon_id=$2`,
      [employeeId, salonId]
    );
    for (const item of data) {
      const valid = await client.query('SELECT id FROM services WHERE id = $1 AND salon_id = $2 AND is_active = TRUE', [item.serviceId, salonId]);
      if (!valid.rowCount) throw new HttpError(400, 'یکی از خدمات متعلق به این سالن نیست یا غیرفعال است.', 'INVALID_SERVICE');
      if (item.priceMode) {
        const min = item.priceMode === 'consultation' ? 0 : item.priceMinToman;
        const max = item.priceMode === 'consultation' ? null : (item.priceMode === 'fixed' ? min : item.priceMaxToman);
        await client.query(
          `INSERT INTO employee_services
             (employee_id,service_id,price_toman,price_max_toman,price_mode,duration_minutes,is_active)
           VALUES ($1,$2,$3,$4,$5,$6,TRUE)
           ON CONFLICT (employee_id,service_id) DO UPDATE SET
             price_toman=EXCLUDED.price_toman, price_max_toman=EXCLUDED.price_max_toman,
             price_mode=EXCLUDED.price_mode, duration_minutes=EXCLUDED.duration_minutes,
             is_active=TRUE, updated_at=NOW()`,
          [employeeId, item.serviceId, min, max, item.priceMode, item.durationMinutes]
        );
      } else {
        await client.query(
          `INSERT INTO employee_services
             (employee_id, service_id, price_toman, price_max_toman, price_mode, duration_minutes, is_active)
           SELECT $1, s.id,
                  CASE WHEN s.suggested_price_min_toman > 0 THEN s.suggested_price_min_toman ELSE 0 END,
                  CASE WHEN s.suggested_price_min_toman > 0 THEN s.suggested_price_max_toman ELSE NULL END,
                  CASE WHEN s.suggested_price_min_toman > 0 THEN 'approximate' ELSE 'consultation' END,
                  $3, TRUE
             FROM services s WHERE s.id = $2 AND s.salon_id = $4
           ON CONFLICT (employee_id, service_id)
           DO UPDATE SET duration_minutes = EXCLUDED.duration_minutes,
                         is_active = TRUE, updated_at = NOW()`,
          [employeeId, item.serviceId, item.durationMinutes, salonId]
        );
      }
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
  description: z.string().trim().max(2000).optional().default(''),
  defaultDurationMinutes: z.number().int().min(5).max(720).default(30),
  suggestedPriceMinToman: z.number().int().min(0).max(1000000000).optional().default(0),
  suggestedPriceMaxToman: z.number().int().min(0).max(1000000000).optional().default(0)
});
router.get('/salons/:salonId/services', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const result = await pool.query(
    `SELECT s.id, s.name, s.gender, s.description, s.is_active, s.category_id,
            s.suggested_price_min_toman, s.suggested_price_max_toman, s.default_duration_minutes,
            c.name AS category_name,
            COUNT(DISTINCT es.employee_id)::int AS assigned_employees
       FROM services s LEFT JOIN service_categories c ON c.id = s.category_id
       LEFT JOIN employee_services es ON es.service_id = s.id AND es.is_active = TRUE
      WHERE s.salon_id = $1 GROUP BY s.id, c.name ORDER BY s.gender, c.name NULLS LAST, s.name`, [salonId]);
  res.json({ services: result.rows.map(s => ({ id:s.id, name:s.name, gender:s.gender, description:s.description,
    isActive:s.is_active, categoryId:s.category_id, categoryName:s.category_name,
    suggestedPriceMinToman:Number(s.suggested_price_min_toman), suggestedPriceMaxToman:Number(s.suggested_price_max_toman),
    defaultDurationMinutes:s.default_duration_minutes, assignedEmployees:s.assigned_employees })) });
});

router.post('/salons/:salonId/service-catalog/import', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const { gender } = z.object({ gender: z.enum(['male', 'female']) }).parse(req.body);
  const salon = await ownedSalon(salonId, req.user.id);
  if (salon.gender !== gender) throw new HttpError(400, 'نوع کاتالوگ باید با نوع سالن یکسان باشد.', 'CATALOG_GENDER_MISMATCH');
  const client = await pool.connect();
  let imported, autoAssignment;
  try {
    await client.query('BEGIN');
    imported = await ensureSalonServiceCatalog(client, salonId, gender);
    autoAssignment = await assignCatalogToSoleActiveEmployee(client, salonId);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
  await audit(req.user.id, 'service.catalog_imported', 'salon', salonId, {
    gender, createdCategories: imported.createdCategories, createdServices: imported.createdServices,
    assignedServices: autoAssignment.assignedServices
  });
  res.status(201).json({
    gender,
    createdCategories: imported.createdCategories,
    createdServices: imported.createdServices,
    totalCatalogServices: imported.serviceIds.length,
    assignedServices: autoAssignment.assignedServices,
    requiresManualAssignment: autoAssignment.requiresManualAssignment || !autoAssignment.employeeId,
    message: autoAssignment.employeeId
      ? 'کاتالوگ اضافه شد و بازه‌های تقریبی برای تنها آرایشگر فعال ثبت شد؛ قیمت‌ها قابل ویرایش‌اند.'
      : 'کاتالوگ اضافه شد؛ خدمات را از بخش کارکنان به آرایشگرهای ارائه‌دهنده اختصاص بده.'
  });
});

router.post('/salons/:salonId/services', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const salon = await ownedSalon(salonId, req.user.id);
  const data = serviceSchema.parse(req.body);
  if (data.gender !== salon.gender) throw new HttpError(400, 'جنسیت خدمت باید با نوع سالن یکسان باشد.', 'SERVICE_GENDER_MISMATCH');
  if (data.categoryId) {
    const category = await pool.query('SELECT id FROM service_categories WHERE id=$1 AND salon_id=$2 AND gender=$3', [data.categoryId, salonId, data.gender]);
    if (!category.rowCount) throw new HttpError(400, 'دسته‌بندی متعلق به این سالن یا نوع سالن نیست.', 'INVALID_CATEGORY');
  }
  if ((data.suggestedPriceMinToman === 0 && data.suggestedPriceMaxToman !== 0)
      || (data.suggestedPriceMinToman > 0 && data.suggestedPriceMaxToman < data.suggestedPriceMinToman)) {
    throw new HttpError(400, 'بازه قیمت پیشنهادی باید معتبر باشد؛ مبلغ «تا» باید بیشتر یا مساوی «از» باشد.', 'INVALID_SUGGESTED_PRICE_RANGE');
  }
  const result = await pool.query(
    `INSERT INTO services (salon_id, category_id, gender, name, description, base_price_toman,
       suggested_price_min_toman, suggested_price_max_toman, default_duration_minutes)
     VALUES ($1,$2,$3,$4,$5,0,$6,$7,$8)
     RETURNING id,name,gender,description,is_active,category_id,default_duration_minutes,
       suggested_price_min_toman,suggested_price_max_toman`,
    [salonId, data.categoryId || null, data.gender, data.name, data.description,
      data.suggestedPriceMinToman, data.suggestedPriceMaxToman, data.defaultDurationMinutes]);
  const service = result.rows[0];
  await audit(req.user.id, 'service.created', 'service', service.id, { salonId });
  res.status(201).json({ service: { id:service.id, name:service.name, gender:service.gender, description:service.description, isActive:service.is_active,
    categoryId:service.category_id, defaultDurationMinutes:service.default_duration_minutes } });
});
router.patch('/salons/:salonId/services/:serviceId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const serviceId = z.string().uuid().parse(req.params.serviceId);
  await ownedSalon(salonId, req.user.id);
  const data = serviceSchema.partial().refine(v => Object.keys(v).length > 0, 'حداقل یک فیلد لازم است.').parse(req.body);
  const currentService = await pool.query('SELECT suggested_price_min_toman,suggested_price_max_toman FROM services WHERE id=$1 AND salon_id=$2', [serviceId, salonId]);
  if (!currentService.rowCount) throw new HttpError(404, 'خدمت پیدا نشد.', 'SERVICE_NOT_FOUND');
  const nextMin = data.suggestedPriceMinToman ?? Number(currentService.rows[0].suggested_price_min_toman);
  const nextMax = data.suggestedPriceMaxToman ?? Number(currentService.rows[0].suggested_price_max_toman);
  if ((nextMin === 0 && nextMax !== 0) || (nextMin > 0 && nextMax < nextMin)) {
    throw new HttpError(400, 'بازه قیمت پیشنهادی معتبر نیست.', 'INVALID_SUGGESTED_PRICE_RANGE');
  }
  if (data.categoryId) {
    const category = await pool.query('SELECT id FROM service_categories WHERE id=$1 AND salon_id=$2', [data.categoryId, salonId]);
    if (!category.rowCount) throw new HttpError(400, 'دسته‌بندی متعلق به این سالن نیست.', 'INVALID_CATEGORY');
  }
  const cols = { name:'name', gender:'gender', description:'description', categoryId:'category_id', defaultDurationMinutes:'default_duration_minutes', suggestedPriceMinToman:'suggested_price_min_toman', suggestedPriceMaxToman:'suggested_price_max_toman' };
  const values = [serviceId, salonId], sets=[];
  for (const [key,col] of Object.entries(cols)) if (Object.hasOwn(data,key)) { values.push(data[key] ?? null); sets.push(`${col}=$${values.length}`); }
  sets.push('updated_at=NOW()');
  const result = await pool.query(`UPDATE services SET ${sets.join(', ')} WHERE id=$1 AND salon_id=$2 RETURNING id,default_duration_minutes`, values);
  if (!result.rowCount) throw new HttpError(404, 'خدمت پیدا نشد.', 'SERVICE_NOT_FOUND');
  await audit(req.user.id, 'service.updated', 'service', serviceId, { fields:Object.keys(data) });
  res.json({ id:serviceId, updated:true, defaultDurationMinutes:result.rows[0].default_duration_minutes });
});
router.patch('/salons/:salonId/services/:serviceId/status', async (req,res) => {
  const salonId=z.string().uuid().parse(req.params.salonId), serviceId=z.string().uuid().parse(req.params.serviceId);
  const {isActive}=z.object({isActive:z.boolean()}).parse(req.body); await ownedSalon(salonId,req.user.id);
  const result=await pool.query('UPDATE services SET is_active=$1 WHERE id=$2 AND salon_id=$3 RETURNING id',[isActive,serviceId,salonId]);
  if(!result.rowCount) throw new HttpError(404,'خدمت پیدا نشد.','SERVICE_NOT_FOUND');
  await audit(req.user.id,isActive?'service.activated':'service.deactivated','service',serviceId);
  res.json({id:serviceId,isActive});
});

// Archive a service and disable all barber assignments. Appointment snapshots are not changed.
router.delete('/salons/:salonId/services/:serviceId', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const serviceId = z.string().uuid().parse(req.params.serviceId);
  await ownedSalon(salonId, req.user.id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const service = await client.query(
      'UPDATE services SET is_active = FALSE, updated_at = NOW() WHERE id = $1 AND salon_id = $2 RETURNING id',
      [serviceId, salonId]
    );
    if (!service.rowCount) throw new HttpError(404, 'خدمت پیدا نشد.', 'SERVICE_NOT_FOUND');
    await client.query('UPDATE employee_services SET is_active = FALSE, updated_at = NOW() WHERE service_id = $1', [serviceId]);
    await client.query(
      `INSERT INTO audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
       VALUES($1, 'service.archived', 'service', $2, $3::jsonb)`,
      [req.user.id, serviceId, JSON.stringify({ salonId })]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
  res.json({ id: serviceId, archived: true, isActive: false, message: 'خدمت از فهرست مشتریان حذف شد؛ سوابق قبلی حفظ شده‌اند.' });
});


const appointmentStatuses = ['pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'no_show'];
router.get('/salons/:salonId/appointments', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const status = req.query.status ? z.enum(appointmentStatuses).parse(req.query.status) : null;
  const branchId = req.query.branchId ? z.string().uuid().parse(req.query.branchId) : null;
  if (branchId) {
    const branch = await pool.query('SELECT id FROM branches WHERE id=$1 AND salon_id=$2', [branchId, salonId]);
    if (!branch.rowCount) throw new HttpError(400, 'شعبه انتخاب‌شده متعلق به این سالن نیست.', 'INVALID_BRANCH');
  }
  const values = [salonId];
  let filter = '';
  if (status) filter += ` AND a.status = $${values.push(status)}`;
  if (branchId) filter += ` AND a.branch_id = $${values.push(branchId)}`;
  const result = await pool.query(
    `SELECT a.id, a.status, a.starts_at, a.ends_at, a.customer_name, a.customer_phone,
            a.customer_note, a.decision_note, a.total_toman,
            b.name AS branch_name, e.display_name AS employee_name,
            COALESCE((SELECT json_agg(json_build_object(
              'name', aps.service_name_snapshot,
              'priceToman', aps.price_toman_snapshot,
              'durationMinutes', aps.duration_minutes_snapshot
            ) ORDER BY aps.position) FROM appointment_services aps WHERE aps.appointment_id=a.id), '[]'::json) AS services,
            COALESCE((SELECT SUM(p.amount_toman) FROM appointment_payments p
                       WHERE p.appointment_id=a.id AND p.status='paid'), 0)::bigint AS paid_toman
       FROM appointments a
       JOIN branches b ON b.id=a.branch_id
       JOIN employees e ON e.id=a.employee_id
      WHERE a.salon_id=$1 ${filter}
      ORDER BY a.starts_at DESC LIMIT 300`, values
  );
  res.json({ appointments: result.rows.map(row => ({
    id: row.id, status: row.status, startsAt: row.starts_at, endsAt: row.ends_at,
    customerName: row.customer_name, customerPhone: row.customer_phone,
    note: row.customer_note, decisionNote: row.decision_note,
    totalToman: Number(row.total_toman), paidToman: Number(row.paid_toman),
    branchName: row.branch_name, employeeName: row.employee_name, services: row.services
  })) });
});

router.post('/salons/:salonId/appointments/:appointmentId/decision', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  const appointmentId = z.string().uuid().parse(req.params.appointmentId);
  await ownedSalon(salonId, req.user.id);
  const body = z.object({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().max(500).optional().default('')
  }).parse(req.body);
  const status = body.decision === 'approve' ? 'confirmed' : 'rejected';
  const eventType = status === 'confirmed' ? 'booking_confirmed' : 'booking_rejected';
  const client = await pool.connect();
  let appointment;
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE appointments SET status=$1, decision_note=$2, updated_at=NOW()
        WHERE id=$3 AND salon_id=$4 AND status='pending'
        RETURNING id,status,starts_at,ends_at,customer_user_id`,
      [status, body.reason, appointmentId, salonId]
    );
    if (!result.rowCount) throw new HttpError(409, 'درخواست پیدا نشد یا قبلاً تعیین تکلیف شده است.', 'APPOINTMENT_NOT_PENDING');
    appointment = result.rows[0];
    await client.query(
      `INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
       VALUES($1,$2,'appointment',$3,$4::jsonb)`,
      [req.user.id, `appointment.${status}`, appointmentId, JSON.stringify({ reason: body.reason, salonId, source: 'salon_manager' })]
    );
    const { queueAppointmentEvent } = require('../services/notification-delivery');
    await queueAppointmentEvent(client, appointmentId, eventType);
    if (appointment.customer_user_id) {
      const salonResult = await client.query('SELECT name FROM salons WHERE id=$1', [salonId]);
      const decisionTitle = status === 'confirmed' ? 'نوبت شما تأیید شد' : 'درخواست نوبت شما رد شد';
      const decisionBody = status === 'confirmed'
        ? `درخواست شما در ${salonResult.rows[0]?.name || 'سالن'} تأیید شد.`
        : `درخواست شما در ${salonResult.rows[0]?.name || 'سالن'} رد شد.${body.reason ? ` توضیح: ${body.reason}` : ''}`;
      await client.query(
        `INSERT INTO notifications(user_id,appointment_id,channel,title,body,status,sent_at)
         VALUES($1,$2,'in_app',$3,$4,'sent',NOW())`,
        [appointment.customer_user_id, appointmentId, decisionTitle, decisionBody]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  res.json({ appointment: { id: appointment.id, status: appointment.status, startsAt: appointment.starts_at, endsAt: appointment.ends_at } });
});

router.get('/salons/:salonId/customers', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const query = z.string().trim().max(80).optional().default('').parse(req.query.q || '');
  const phoneQuery = require('../services/barber-reporting').normalizePhoneDigits(query);
  const result = await pool.query(
    `WITH payment_totals AS (
       SELECT appointment_id,
              COALESCE(SUM(amount_toman) FILTER (WHERE status='paid'),0)::bigint AS paid_toman
         FROM appointment_payments GROUP BY appointment_id
     )
     SELECT a.customer_phone,
            (ARRAY_AGG(a.customer_name ORDER BY a.starts_at DESC))[1] AS customer_name,
            COUNT(*)::int AS appointments_count,
            COUNT(*) FILTER (WHERE a.status='completed')::int AS completed_count,
            COUNT(*) FILTER (WHERE a.status='pending')::int AS pending_count,
            COALESCE(SUM(a.total_toman) FILTER (WHERE a.status='completed'),0)::bigint AS completed_value_toman,
            COALESCE(SUM(COALESCE(pt.paid_toman,0)),0)::bigint AS paid_toman,
            MAX(a.starts_at) AS last_visit_at
       FROM appointments a LEFT JOIN payment_totals pt ON pt.appointment_id=a.id
      WHERE a.salon_id=$1
        AND ($2='' OR a.customer_name ILIKE '%' || $2 || '%'
          OR ($3<>'' AND regexp_replace(translate(a.customer_phone,'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'),'[^0-9]','','g') LIKE '%' || $3 || '%'))
      GROUP BY a.customer_phone ORDER BY MAX(a.starts_at) DESC LIMIT 200`,
    [salonId, query, phoneQuery]
  );
  res.json({ customers: result.rows.map(row => ({
    phone: row.customer_phone, name: row.customer_name,
    appointmentsCount: row.appointments_count, completedCount: row.completed_count,
    pendingCount: row.pending_count, completedValueToman: Number(row.completed_value_toman),
    paidToman: Number(row.paid_toman), lastVisitAt: row.last_visit_at
  })) });
});

router.get('/salons/:salonId/customers/:phone/history', async (req, res) => {
  const salonId = z.string().uuid().parse(req.params.salonId);
  await ownedSalon(salonId, req.user.id);
  const phone = z.string().trim().min(7).max(20).parse(decodeURIComponent(req.params.phone));
  const result = await pool.query(
    `SELECT a.id,a.status,a.starts_at,a.ends_at,a.total_toman,a.customer_note,
            b.name AS branch_name,e.display_name AS employee_name,
            COALESCE((SELECT json_agg(json_build_object('name',aps.service_name_snapshot,'priceToman',aps.price_toman_snapshot,'durationMinutes',aps.duration_minutes_snapshot) ORDER BY aps.position)
              FROM appointment_services aps WHERE aps.appointment_id=a.id),'[]'::json) AS services,
            COALESCE((SELECT json_agg(json_build_object('amountToman',p.amount_toman,'method',p.method,'status',p.status,'createdAt',p.created_at) ORDER BY p.created_at DESC)
              FROM appointment_payments p WHERE p.appointment_id=a.id),'[]'::json) AS payments
       FROM appointments a JOIN branches b ON b.id=a.branch_id JOIN employees e ON e.id=a.employee_id
      WHERE a.salon_id=$1 AND regexp_replace(translate(a.customer_phone,'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'),'[^0-9]','','g') =
            regexp_replace(translate($2,'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'),'[^0-9]','','g')
      ORDER BY a.starts_at DESC LIMIT 100`, [salonId, phone]
  );
  res.json({ appointments: result.rows.map(row => ({
    id: row.id, status: row.status, startsAt: row.starts_at, endsAt: row.ends_at,
    totalToman: Number(row.total_toman), note: row.customer_note,
    branchName: row.branch_name, employeeName: row.employee_name,
    services: row.services, payments: row.payments
  })) });
});

module.exports = router;
