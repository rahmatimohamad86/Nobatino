'use strict';

const { getCatalog } = require('../data/service-catalog');

/**
 * Ensures the complete gender-specific starter catalogue exists for a salon.
 * Existing service records, active flags and custom prices are never overwritten.
 * Caller controls the transaction when a transactional client is supplied.
 */
async function ensureSalonServiceCatalog(db, salonId, gender) {
  const categories = getCatalog(gender);
  if (!categories.length) return { createdCategories: 0, createdServices: 0, serviceIds: [] };
  let createdCategories = 0;
  let createdServices = 0;
  const serviceIds = [];

  for (const category of categories) {
    const categoryResult = await db.query(
      `INSERT INTO service_categories (salon_id, gender, name, sort_order)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (salon_id, gender, name)
       DO UPDATE SET sort_order = EXCLUDED.sort_order
       RETURNING id, (xmax = 0) AS inserted`,
      [salonId, gender, category.category, category.sortOrder]
    );
    const categoryId = categoryResult.rows[0].id;
    if (categoryResult.rows[0].inserted) createdCategories += 1;

    for (const [name, minPrice, maxPrice, duration] of category.services) {
      const description = `خدمت پیشنهادی ${gender === 'female' ? 'سالن زیبایی زنانه' : 'آرایشگاه مردانه'}؛ بازه قیمت صرفاً تقریبی است و باید توسط سالن و آرایشگر بازبینی شود.`;
      const serviceResult = await db.query(
        `INSERT INTO services
           (salon_id, category_id, gender, name, description, base_price_toman,
            suggested_price_min_toman, suggested_price_max_toman, default_duration_minutes)
         VALUES ($1,$2,$3,$4,$5,0,$6,$7,$8)
         ON CONFLICT (salon_id, gender, name) DO UPDATE SET
           category_id = COALESCE(services.category_id, EXCLUDED.category_id),
           description = CASE WHEN services.description = '' THEN EXCLUDED.description ELSE services.description END,
           suggested_price_min_toman = CASE WHEN services.suggested_price_min_toman = 0 THEN EXCLUDED.suggested_price_min_toman ELSE services.suggested_price_min_toman END,
           suggested_price_max_toman = CASE WHEN services.suggested_price_max_toman = 0 THEN EXCLUDED.suggested_price_max_toman ELSE services.suggested_price_max_toman END,
           default_duration_minutes = CASE WHEN services.default_duration_minutes = 30 THEN EXCLUDED.default_duration_minutes ELSE services.default_duration_minutes END
         RETURNING id, (xmax = 0) AS inserted`,
        [salonId, categoryId, gender, name, description, minPrice, maxPrice, duration]
      );
      const row = serviceResult.rows[0];
      serviceIds.push(row.id);
      if (row.inserted) createdServices += 1;
    }
  }

  return { createdCategories, createdServices, serviceIds };
}

/**
 * For a salon with exactly one active barber and one active branch assignment,
 * attach all active catalogue services with their suggested estimate as an
 * initial approximate price. Existing barber prices/assignments are preserved.
 * Multi-barber salons require explicit manager assignment per specialist.
 */
async function assignCatalogToSoleActiveEmployee(db, salonId) {
  const employees = await db.query(
    `SELECT e.id
       FROM employees e
       JOIN branches b ON b.id = e.branch_id AND b.salon_id = e.salon_id AND b.is_active = TRUE
      WHERE e.salon_id = $1 AND e.is_active = TRUE
      ORDER BY e.created_at, e.id`,
    [salonId]
  );
  if (employees.rowCount !== 1) {
    return { employeeId: null, assignedServices: 0, requiresManualAssignment: employees.rowCount > 1 };
  }
  const employeeId = employees.rows[0].id;
  const assigned = await db.query(
    `INSERT INTO employee_services
       (employee_id, service_id, price_toman, price_max_toman, price_mode, duration_minutes, is_active)
     SELECT $1, s.id,
            CASE WHEN s.suggested_price_min_toman > 0 THEN s.suggested_price_min_toman ELSE 0 END,
            CASE WHEN s.suggested_price_min_toman > 0 THEN s.suggested_price_max_toman ELSE NULL END,
            CASE WHEN s.suggested_price_min_toman > 0 THEN 'approximate' ELSE 'consultation' END,
            s.default_duration_minutes, TRUE
       FROM services s
      WHERE s.salon_id = $2 AND s.is_active = TRUE
     ON CONFLICT (employee_id, service_id) DO NOTHING`,
    [employeeId, salonId]
  );
  return { employeeId, assignedServices: assigned.rowCount, requiresManualAssignment: false };
}

module.exports = { ensureSalonServiceCatalog, assignCatalogToSoleActiveEmployee };
