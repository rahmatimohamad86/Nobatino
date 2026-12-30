const bcrypt = require('bcryptjs');
const { pool } = require('../src/db/pool');
const { nodeEnv } = require('../src/config/env');
const { DEFAULT_TERM_PRICES_TOMAN, TERM_MONTHS } = require('../src/services/subscriptionPricing');

async function upsertUser(client, { fullName, phone, email, passwordHash, role }) {
  const result = await client.query(
    `INSERT INTO users (full_name, phone, email, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (phone) DO UPDATE SET
       full_name = EXCLUDED.full_name, email = EXCLUDED.email,
       password_hash = EXCLUDED.password_hash, role = EXCLUDED.role, is_active = TRUE, updated_at = NOW()
     RETURNING id`,
    [fullName, phone, email, passwordHash, role]
  );
  return result.rows[0].id;
}

async function main() {
  if (nodeEnv === 'production' && !process.env.DEMO_PASSWORD) {
    throw new Error('Set DEMO_PASSWORD explicitly before seeding production.');
  }
  const password = process.env.DEMO_PASSWORD || 'Nobatino-Demo-2026!';
  const passwordHash = await bcrypt.hash(password, 12);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ownerId = await upsertUser(client, { fullName: 'مالک نوبتینو', phone: '09120000001', email: 'owner@nobatino.local', passwordHash, role: 'owner' });
    const maleManagerId = await upsertUser(client, { fullName: 'مدیر آرایشگاه نمونه', phone: '09120000002', email: 'manager.male@nobatino.local', passwordHash, role: 'salon_manager' });
    const maleBarberUserId = await upsertUser(client, { fullName: 'آرایشگر نمونه آقایان', phone: '09120000003', email: 'barber.male@nobatino.local', passwordHash, role: 'barber' });
    const femaleBarberUserId = await upsertUser(client, { fullName: 'متخصص زیبایی نمونه', phone: '09120000004', email: 'barber.female@nobatino.local', passwordHash, role: 'barber' });

    const maleSalonResult = await client.query(
      `INSERT INTO salons (owner_user_id, name, gender, description, phone)
       VALUES ($1, 'آرایشگاه نمونه نوبتینو', 'male', 'نمونه آزمایشی برای بررسی مسیر رزرو آقایان.', '02100000000')
       ON CONFLICT (owner_user_id, name, gender) DO NOTHING RETURNING id`, [ownerId]
    );
    let maleSalonId = maleSalonResult.rows[0]?.id;
    if (!maleSalonId) maleSalonId = (await client.query(`SELECT id FROM salons WHERE name = 'آرایشگاه نمونه نوبتینو' LIMIT 1`)).rows[0].id;
    const femaleSalonResult = await client.query(
      `INSERT INTO salons (owner_user_id, name, gender, description, phone)
       VALUES ($1, 'سالن زیبایی نمونه نوبتینو', 'female', 'نمونه آزمایشی برای بررسی مسیر رزرو بانوان.', '02100000001')
       ON CONFLICT (owner_user_id, name, gender) DO NOTHING RETURNING id`, [ownerId]
    );
    let femaleSalonId = femaleSalonResult.rows[0]?.id;
    if (!femaleSalonId) femaleSalonId = (await client.query(`SELECT id FROM salons WHERE name = 'سالن زیبایی نمونه نوبتینو' LIMIT 1`)).rows[0].id;

    async function ensureBranch(salonId, name, address) {
      const found = await client.query(`SELECT id FROM branches WHERE salon_id = $1 AND name = $2`, [salonId, name]);
      if (found.rowCount) return found.rows[0].id;
      return (await client.query(`INSERT INTO branches (salon_id, name, address, city) VALUES ($1, $2, $3, 'تهران') RETURNING id`, [salonId, name, address])).rows[0].id;
    }
    const maleBranchId = await ensureBranch(maleSalonId, 'شعبه مرکزی', 'تهران، خیابان نمونه، پلاک ۱۰');
    const femaleBranchId = await ensureBranch(femaleSalonId, 'شعبه مرکزی', 'تهران، خیابان نمونه، پلاک ۲۰');

    await client.query(
      `UPDATE users u SET username = 'manager.male', updated_at = NOW()
        WHERE u.id = $1 AND u.username IS NULL
          AND NOT EXISTS (SELECT 1 FROM users x WHERE lower(x.username) = 'manager.male' AND x.id <> u.id)`,
      [maleManagerId]
    );

    // Grant the demo male manager full salon-management permissions and access to its branch.
    const managerPermissionKeys = [
      'appointments.view', 'appointments.manage', 'customers.view', 'customers.manage',
      'services.manage', 'employees.manage', 'branches.view', 'finance.view',
      'finance.manage', 'reports.view'
    ];
    for (const permissionKey of managerPermissionKeys) {
      await client.query(
        `INSERT INTO salon_user_permissions (salon_id, user_id, permission_key, allowed, updated_by)
         VALUES ($1, $2, $3, TRUE, $4)
         ON CONFLICT (salon_id, user_id, permission_key) DO UPDATE
           SET allowed = TRUE, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [maleSalonId, maleManagerId, permissionKey, ownerId]
      );
    }
    await client.query(
      `INSERT INTO salon_user_branch_access (salon_id, user_id, branch_id, updated_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (salon_id, user_id, branch_id) DO UPDATE
         SET updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [maleSalonId, maleManagerId, maleBranchId, ownerId]
    );

    async function ensureEmployee(userId, salonId, branchId, displayName, bio) {
      const found = await client.query(`SELECT id FROM employees WHERE user_id = $1`, [userId]);
      if (found.rowCount) return found.rows[0].id;
      return (await client.query(
        `INSERT INTO employees (user_id, salon_id, branch_id, display_name, bio) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [userId, salonId, branchId, displayName, bio]
      )).rows[0].id;
    }
    const maleEmployeeId = await ensureEmployee(maleBarberUserId, maleSalonId, maleBranchId, 'علی رضایی', 'متخصص اصلاح مو و ریش.');
    const femaleEmployeeId = await ensureEmployee(femaleBarberUserId, femaleSalonId, femaleBranchId, 'سارا احمدی', 'متخصص کوتاهی و براشینگ.');

    async function ensureService(salonId, gender, categoryName, serviceName, description, price, duration, employeeId) {
      let category = await client.query(`SELECT id FROM service_categories WHERE salon_id=$1 AND gender=$2 AND name=$3`, [salonId, gender, categoryName]);
      const categoryId = category.rows[0]?.id || (await client.query(
        `INSERT INTO service_categories (salon_id, gender, name) VALUES ($1, $2, $3) RETURNING id`, [salonId, gender, categoryName]
      )).rows[0].id;
      let service = await client.query(`SELECT id FROM services WHERE salon_id=$1 AND gender=$2 AND name=$3`, [salonId, gender, serviceName]);
      const serviceId = service.rows[0]?.id || (await client.query(
        `INSERT INTO services (salon_id, category_id, gender, name, description) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [salonId, categoryId, gender, serviceName, description]
      )).rows[0].id;
      await client.query(
        `INSERT INTO employee_services (employee_id, service_id, price_toman, duration_minutes)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (employee_id, service_id) DO UPDATE SET is_active=TRUE`,
        [employeeId, serviceId, price, duration]
      );
    }

    await ensureService(maleSalonId, 'male', 'اصلاح و پیرایش', 'اصلاح مو', 'اصلاح و فرم‌دهی مو.', 250000, 30, maleEmployeeId);
    await ensureService(maleSalonId, 'male', 'اصلاح و پیرایش', 'اصلاح ریش', 'اصلاح و مرتب‌سازی ریش.', 120000, 15, maleEmployeeId);
    await ensureService(maleSalonId, 'male', 'مراقبت', 'پاکسازی پوست', 'پاکسازی و مراقبت پایه پوست.', 350000, 45, maleEmployeeId);
    await ensureService(femaleSalonId, 'female', 'مو', 'کوتاهی مو', 'کوتاهی و فرم‌دهی مو.', 450000, 45, femaleEmployeeId);
    await ensureService(femaleSalonId, 'female', 'مو', 'براشینگ', 'براشینگ و حالت‌دهی مو.', 300000, 30, femaleEmployeeId);
    await ensureService(femaleSalonId, 'female', 'پوست', 'پاکسازی پوست', 'پاکسازی و مراقبت پایه پوست.', 650000, 60, femaleEmployeeId);

    for (const employeeId of [maleEmployeeId, femaleEmployeeId]) {
      for (let day = 0; day <= 6; day += 1) {
        await client.query(
          `INSERT INTO working_hours (employee_id, day_of_week, start_time, end_time, is_working)
           VALUES ($1, $2, '09:00', '19:00', $3)
           ON CONFLICT (employee_id, day_of_week) DO NOTHING`,
          [employeeId, day, day !== 5]
        );
      }
    }

    const planDefinitions = [
      { name: 'پایه', maxEmployees: 2, maxBranches: 1, features: { reports: false, sms: false, advancedReports: false } },
      { name: 'حرفه‌ای', maxEmployees: 10, maxBranches: 3, features: { reports: true, sms: true, advancedReports: false } },
      { name: 'سازمانی', maxEmployees: 100, maxBranches: 20, features: { reports: true, sms: true, advancedReports: true } }
    ];
    for (const plan of planDefinitions) {
      const planResult = await client.query(
        `INSERT INTO subscription_plans (name, price_toman, duration_days, max_employees, max_branches, features, is_active)
         VALUES ($1, 0, 30, $2, $3, $4::jsonb, TRUE)
         ON CONFLICT (name) DO UPDATE SET max_employees = EXCLUDED.max_employees,
           max_branches = EXCLUDED.max_branches, features = EXCLUDED.features, is_active = TRUE
         RETURNING id`,
        [plan.name, plan.maxEmployees, plan.maxBranches, JSON.stringify(plan.features)]
      );
      for (const termMonths of TERM_MONTHS) {
        await client.query(
          `INSERT INTO subscription_plan_prices (plan_id, term_months, price_toman, is_active)
           VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (plan_id, term_months) DO UPDATE SET
             price_toman = CASE
               WHEN subscription_plan_prices.price_toman = 0 AND subscription_plan_prices.is_active = FALSE
                 THEN EXCLUDED.price_toman
               ELSE subscription_plan_prices.price_toman
             END,
             is_active = CASE
               WHEN subscription_plan_prices.price_toman = 0 AND subscription_plan_prices.is_active = FALSE
                 THEN TRUE
               ELSE subscription_plan_prices.is_active
             END,
             updated_at = CASE
               WHEN subscription_plan_prices.price_toman = 0 AND subscription_plan_prices.is_active = FALSE
                 THEN NOW()
               ELSE subscription_plan_prices.updated_at
             END`,
          [planResult.rows[0].id, termMonths, DEFAULT_TERM_PRICES_TOMAN[termMonths]]
        );
      }
    }
    await client.query('COMMIT');
    console.log('Demo data created. Accounts: owner@nobatino.local, manager.male@nobatino.local, barber.male@nobatino.local, barber.female@nobatino.local');
    console.log(`Demo password: ${password}`);
    console.log('Demo customers can register from the customer page.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

main().catch((error) => {
  console.error('Seed failed:', error);
  process.exitCode = 1;
}).finally(() => pool.end());
