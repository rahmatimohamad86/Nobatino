const { pool } = require('../server/src/db/pool');

async function main() {
  const result = await pool.query(`
    SELECT s.id, s.name, s.gender, s.is_active, s.is_published,
      (SELECT COUNT(*)::int FROM branches b WHERE b.salon_id=s.id AND b.is_active=TRUE) AS active_branches,
      (SELECT COUNT(*)::int FROM services sv WHERE sv.salon_id=s.id AND sv.is_active=TRUE) AS active_services,
      (SELECT COUNT(*)::int FROM employees e JOIN branches b ON b.id=e.branch_id AND b.is_active=TRUE
        WHERE e.salon_id=s.id AND e.is_active=TRUE) AS active_employees,
      (SELECT COUNT(DISTINCT es.service_id)::int FROM employee_services es
        JOIN employees e ON e.id=es.employee_id AND e.salon_id=s.id AND e.is_active=TRUE
        JOIN branches b ON b.id=e.branch_id AND b.is_active=TRUE
        JOIN services sv ON sv.id=es.service_id AND sv.salon_id=s.id AND sv.is_active=TRUE
        JOIN working_hours wh ON wh.employee_id=e.id AND wh.is_working=TRUE
        WHERE es.is_active=TRUE AND (
          (es.price_mode='fixed' AND es.price_toman>0 AND es.price_max_toman=es.price_toman)
          OR (es.price_mode='approximate' AND es.price_toman>0 AND es.price_max_toman>=es.price_toman)
          OR (es.price_mode='consultation' AND es.price_toman=0 AND es.price_max_toman IS NULL)
        )) AS bookable_services
    FROM salons s ORDER BY s.created_at DESC
  `);
  if (!result.rows.length) {
    console.log('هیچ سالنی در پایگاه داده ثبت نشده است. ابتدا با حساب مدیر سالن، سالن و شعبه را بساز.');
    return;
  }
  const rows = result.rows.map(row => {
    const activeBranches = Number(row.active_branches);
    const activeServices = Number(row.active_services);
    const activeEmployees = Number(row.active_employees);
    const bookableServices = Number(row.bookable_services);
    const blockers = [];
    if (!row.is_active) blockers.push('سالن غیرفعال');
    if (!activeBranches) blockers.push('بدون شعبه فعال');
    if (!activeServices) blockers.push('بدون خدمت فعال');
    if (!activeEmployees) blockers.push('بدون آرایشگر فعال');
    if (!bookableServices) blockers.push('بدون خدمت قیمت‌گذاری‌شده/برنامه‌دار');
    return {
      سالن: row.name,
      نوع: row.gender === 'female' ? 'زنانه' : 'مردانه',
      فعال: row.is_active ? 'بله' : 'خیر',
      منتشرشده: row.is_published ? 'بله' : 'خیر',
      'شعب فعال': activeBranches,
      'خدمات فعال': activeServices,
      'آرایشگر فعال': activeEmployees,
      'خدمات آماده رزرو': bookableServices,
      'وضعیت': blockers.length ? blockers.join('، ') : 'آماده انتشار/رزرو'
    };
  });
  console.table(rows);
  const publicResult = await pool.query(`SELECT gender, COUNT(DISTINCT s.id)::int AS salons
    FROM salons s JOIN branches b ON b.salon_id=s.id AND b.is_active=TRUE
    WHERE s.is_active=TRUE AND s.is_published=TRUE GROUP BY gender ORDER BY gender`);
  console.log('فهرست عمومی مشتریان:', publicResult.rows.map(row => `${row.gender === 'female' ? 'زنانه' : 'مردانه'}: ${row.salons}`).join(' | ') || 'فعلاً خالی');
}

main().catch(error => { console.error('بررسی زنجیره سالن ناموفق بود:', error.message); process.exitCode = 1; })
  .finally(() => pool.end());
