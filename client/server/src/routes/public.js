const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { calculateAvailability, getEmployeeServiceSelection } = require('../services/availability');
const { summarizeSelectedServices } = require('../services/service-summary');
const { HttpError } = require('../utils/httpError');

const router = express.Router();

router.get('/salons', async (req, res) => {
  const query = z.object({ type: z.enum(['male', 'female']) }).parse(req.query);
  const result = await pool.query(
    `SELECT s.id, s.name, s.gender, s.description, s.logo_url, s.cover_url,
            b.id AS branch_id, b.name AS branch_name, b.address, b.province, b.city,
            (SELECT COUNT(*)::int FROM services active_service
              WHERE active_service.salon_id = s.id AND active_service.is_active = TRUE) AS active_service_count,
            EXISTS (
              SELECT 1
                FROM employees ready_employee
                JOIN employee_services ready_assignment
                  ON ready_assignment.employee_id = ready_employee.id AND ready_assignment.is_active = TRUE
                JOIN services ready_service
                  ON ready_service.id = ready_assignment.service_id
                 AND ready_service.salon_id = s.id AND ready_service.is_active = TRUE
               WHERE ready_employee.salon_id = s.id
                 AND ready_employee.branch_id = b.id
                 AND ready_employee.is_active = TRUE
            ) AS booking_ready
       FROM salons s JOIN branches b ON b.salon_id = s.id
      WHERE s.gender = $1 AND s.is_active = TRUE AND s.is_published = TRUE AND b.is_active = TRUE
      ORDER BY s.created_at DESC, b.name`,
    [query.type]
  );
  // A published salon must appear in the directory as soon as its manager
  // activates it. Booking readiness is reported separately: customers can
  // inspect a salon while the manager is still assigning services/barbers.
  const salons = new Map();
  for (const row of result.rows) {
    if (!salons.has(row.id)) salons.set(row.id, {
      id: row.id, name: row.name, gender: row.gender, description: row.description,
      logoUrl: row.logo_url, coverUrl: row.cover_url,
      activeServiceCount: Number(row.active_service_count || 0), branches: []
    });
    salons.get(row.id).branches.push({
      id: row.branch_id, name: row.branch_name, address: row.address,
      province: row.province, city: row.city, isBookingReady: Boolean(row.booking_ready)
    });
  }
  res.json({ salons: [...salons.values()] });
});

router.get('/salons/:salonId', async (req, res) => {
  const result = await pool.query(
    `SELECT s.id, s.name, s.gender, s.description, s.phone, s.logo_url, s.cover_url,
            b.id AS branch_id, b.name AS branch_name, b.address, b.province, b.city
       FROM salons s JOIN branches b ON b.salon_id = s.id
      WHERE s.id = $1 AND s.is_active = TRUE AND s.is_published = TRUE AND b.is_active = TRUE
      ORDER BY b.name`,
    [req.params.salonId]
  );
  if (!result.rowCount) throw new HttpError(404, 'سالن موردنظر پیدا نشد.', 'SALON_NOT_FOUND');
  const first = result.rows[0];
  res.json({
    salon: { id: first.id, name: first.name, gender: first.gender, description: first.description, phone: first.phone, logoUrl: first.logo_url, coverUrl: first.cover_url },
    branches: result.rows.map((row) => ({ id: row.branch_id, name: row.branch_name, address: row.address, province: row.province, city: row.city }))
  });
});

router.get('/salons/:salonId/services', async (req, res) => {
  const query = z.object({ branchId: z.string().uuid().optional(), employeeId: z.string().uuid().optional() }).parse(req.query);
  const values = [req.params.salonId];
  let joinEmployee = '';
  let priceMinExpression = "COALESCE(MIN(es.price_toman) FILTER (WHERE e.id IS NOT NULL AND es.price_mode <> 'consultation'), NULLIF(s.suggested_price_min_toman, 0))";
  let priceMaxExpression = "COALESCE(MAX(COALESCE(es.price_max_toman, es.price_toman)) FILTER (WHERE e.id IS NOT NULL AND es.price_mode <> 'consultation'), NULLIF(s.suggested_price_max_toman, 0), NULLIF(s.suggested_price_min_toman, 0))";
  let priceModeExpression = `CASE
    WHEN COUNT(DISTINCT e.id) = 0 AND s.suggested_price_min_toman > 0 THEN 'approximate'
    WHEN COUNT(DISTINCT e.id) = 0 THEN 'unavailable'
    WHEN BOOL_AND(es.price_mode = 'consultation') FILTER (WHERE e.id IS NOT NULL) THEN 'consultation'
    WHEN BOOL_AND(es.price_mode = 'fixed') FILTER (WHERE e.id IS NOT NULL)
      AND MIN(es.price_toman) FILTER (WHERE e.id IS NOT NULL) = MAX(es.price_toman) FILTER (WHERE e.id IS NOT NULL) THEN 'fixed'
    WHEN BOOL_AND(es.price_mode = 'approximate') FILTER (WHERE e.id IS NOT NULL) THEN 'approximate'
    ELSE 'provider_range' END`;
  let durationExpression = 'COALESCE(MIN(es.duration_minutes), s.default_duration_minutes)';
  if (query.branchId) values.push(query.branchId);
  if (query.employeeId) {
    values.push(query.employeeId);
    joinEmployee = 'AND e.id = $' + values.length;
    priceMinExpression = 'MAX(es.price_toman) FILTER (WHERE e.id IS NOT NULL)';
    priceMaxExpression = 'MAX(es.price_max_toman) FILTER (WHERE e.id IS NOT NULL)';
    priceModeExpression = "COALESCE(MAX(es.price_mode) FILTER (WHERE e.id IS NOT NULL), 'unavailable')";
    durationExpression = 'COALESCE(MAX(es.duration_minutes) FILTER (WHERE e.id IS NOT NULL), s.default_duration_minutes)';
  }
  const branchClause = query.branchId ? 'AND e.branch_id = $2' : '';
  const result = await pool.query(
    `SELECT s.id, s.name, s.description, s.gender,
            c.id AS category_id, c.name AS category_name,
            ${priceMinExpression} AS price_min_toman,
            ${priceMaxExpression} AS price_max_toman,
            ${priceModeExpression} AS price_mode,
            COALESCE(BOOL_OR(es.price_mode = 'consultation') FILTER (WHERE e.id IS NOT NULL), FALSE) AS has_consultation,
            ${durationExpression} AS duration_minutes,
            COUNT(DISTINCT e.id)::int AS provider_count
       FROM services s
       LEFT JOIN service_categories c ON c.id = s.category_id AND c.salon_id = s.salon_id AND c.gender = s.gender AND c.is_active = TRUE
       LEFT JOIN employee_services es ON es.service_id = s.id AND es.is_active = TRUE
       LEFT JOIN employees e ON e.id = es.employee_id AND e.is_active = TRUE AND e.salon_id = s.salon_id
         AND EXISTS (SELECT 1 FROM branches active_branch WHERE active_branch.id = e.branch_id
                      AND active_branch.salon_id = e.salon_id AND active_branch.is_active = TRUE)
         ${branchClause} ${joinEmployee}
       LEFT JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id AND b.is_active = TRUE
      WHERE s.salon_id = $1 AND s.is_active = TRUE AND EXISTS (
        SELECT 1 FROM salons public_salon WHERE public_salon.id = s.salon_id AND public_salon.is_active = TRUE AND public_salon.is_published = TRUE
      )
      GROUP BY s.id, s.name, s.description, s.gender, s.default_duration_minutes,
               s.suggested_price_min_toman, s.suggested_price_max_toman, c.id, c.name
      ORDER BY COALESCE(c.sort_order, 0), c.name, s.name`,
    values
  );
  res.json({ services: result.rows.map((row) => ({
    id: row.id, name: row.name, description: row.description, gender: row.gender,
    categoryId: row.category_id, categoryName: row.category_name || 'سایر خدمات',
    priceToman: row.price_min_toman === null ? null : Number(row.price_min_toman),
    priceMinToman: row.price_min_toman === null ? null : Number(row.price_min_toman),
    priceMaxToman: row.price_max_toman === null ? null : Number(row.price_max_toman),
    priceMode: row.price_mode, hasConsultation: Boolean(row.has_consultation),
    durationMinutes: row.duration_minutes === null ? null : Number(row.duration_minutes),
    providerCount: row.provider_count, isBookable: Number(row.provider_count) > 0
  })) });
});

router.get('/salons/:salonId/employees', async (req, res) => {
  const query = z.object({ branchId: z.string().uuid().optional(), serviceIds: z.string().optional() }).parse(req.query);
  const values = [req.params.salonId];
  let clauses = '';
  if (query.branchId) { values.push(query.branchId); clauses += ` AND e.branch_id = $${values.length}`; }
  if (query.serviceIds) {
    const ids = [...new Set(query.serviceIds.split(',').filter(Boolean))];
    if (ids.length > 10 || ids.some((id) => !z.string().uuid().safeParse(id).success)) {
      throw new HttpError(400, 'فهرست خدمات معتبر نیست.', 'INVALID_SERVICES');
    }
    if (ids.length > 0) {
      values.push(ids);
      clauses += ` AND e.id IN (
        SELECT es.employee_id FROM employee_services es
        JOIN services assigned_service ON assigned_service.id = es.service_id
         WHERE es.service_id = ANY($${values.length}::uuid[]) AND es.is_active = TRUE
           AND assigned_service.salon_id = $1 AND assigned_service.is_active = TRUE
         GROUP BY es.employee_id HAVING COUNT(DISTINCT es.service_id) = cardinality($${values.length}::uuid[])
      )`;
    }
  }
  const result = await pool.query(
    `SELECT e.id, e.display_name, e.bio, e.avatar_url,
            COALESCE(array_agg(DISTINCT s.id) FILTER (WHERE s.id IS NOT NULL), '{}') AS service_ids
       FROM employees e
       LEFT JOIN employee_services es ON es.employee_id = e.id AND es.is_active = TRUE
       LEFT JOIN services s ON s.id = es.service_id AND s.is_active = TRUE
                              AND s.salon_id = e.salon_id
       JOIN salons salon ON salon.id = e.salon_id AND salon.is_active = TRUE AND salon.is_published = TRUE
       JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id AND b.is_active = TRUE
      WHERE e.salon_id = $1 AND e.is_active = TRUE ${clauses}
      GROUP BY e.id ORDER BY e.display_name`,
    values
  );
  res.json({ employees: result.rows.map((row) => ({ id: row.id, displayName: row.display_name, bio: row.bio, avatarUrl: row.avatar_url, serviceIds: row.service_ids })) });
});

router.get('/availability', async (req, res) => {
  const query = z.object({
    employeeId: z.string().uuid(),
    date: z.string(),
    serviceIds: z.string().min(1)
  }).parse(req.query);
  const requestedIds = query.serviceIds.split(',').filter(Boolean);
  const serviceIds = [...new Set(requestedIds)];
  if (!serviceIds.length || serviceIds.length > 10 || serviceIds.length !== requestedIds.length || serviceIds.some((id) => !z.string().uuid().safeParse(id).success)) {
    throw new HttpError(400, 'فهرست خدمات معتبر نیست.', 'INVALID_SERVICES');
  }
  const employeeResult = await pool.query(
    `SELECT e.id FROM employees e
       JOIN salons s ON s.id = e.salon_id AND s.is_active = TRUE AND s.is_published = TRUE
       JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id AND b.is_active = TRUE
      WHERE e.id = $1 AND e.is_active = TRUE`,
    [query.employeeId]
  );
  if (!employeeResult.rowCount) throw new HttpError(404, 'آرایشگر فعال پیدا نشد.', 'EMPLOYEE_NOT_FOUND');
  const selected = await getEmployeeServiceSelection(query.employeeId, serviceIds);
  const summary = summarizeSelectedServices(selected);
  const slots = await calculateAvailability({ employeeId: query.employeeId, date: query.date, durationMinutes: summary.durationMinutes });
  res.json({ ...summary, slots });
});

module.exports = router;
