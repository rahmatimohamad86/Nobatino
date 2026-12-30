'use strict';

const { pool } = require('../server/src/db/pool');
const { ensureSalonServiceCatalog, assignCatalogToSoleActiveEmployee } = require('../server/src/services/salon-catalog');

async function main() {
  const salons = await pool.query(
    `SELECT id, name, gender FROM salons WHERE is_active = TRUE ORDER BY created_at`
  );
  let totalCategories = 0;
  let totalServices = 0;
  let totalAssignments = 0;
  const manual = [];

  for (const salon of salons.rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const imported = await ensureSalonServiceCatalog(client, salon.id, salon.gender);
      const assigned = await assignCatalogToSoleActiveEmployee(client, salon.id);
      await client.query('COMMIT');
      totalCategories += imported.createdCategories;
      totalServices += imported.createdServices;
      totalAssignments += assigned.assignedServices;
      if (assigned.requiresManualAssignment) manual.push(`${salon.name}: چند آرایشگر فعال دارد؛ خدمات را در پنل مدیر به افراد مناسب اختصاص بده.`);
      else if (!assigned.employeeId) manual.push(`${salon.name}: هنوز آرایشگر فعال متصل ندارد؛ پس از افزودن آرایشگر، خدمات را اختصاص بده.`);
      console.log(`✓ ${salon.name} (${salon.gender}): ${imported.serviceIds.length} خدمت در کاتالوگ؛ ${assigned.assignedServices} تخصیص اولیه جدید.`);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw new Error(`ثبت کاتالوگ سالن «${salon.name}» ناموفق بود: ${error.message}`);
    } finally {
      client.release();
    }
  }

  console.log('\nخلاصه کاتالوگ نوبتینو');
  console.log(`سالن‌های بررسی‌شده: ${salons.rowCount}`);
  console.log(`دسته‌بندی جدید: ${totalCategories}`);
  console.log(`خدمات جدید: ${totalServices}`);
  console.log(`تخصیص‌های اولیه قیمت تقریبی به تنها آرایشگر فعال: ${totalAssignments}`);
  console.log('قیمت‌ها فقط به‌صورت تخمینی اولیه ذخیره شدند؛ مدیر/آرایشگر می‌تواند آن‌ها را ویرایش کند.');
  if (manual.length) {
    console.log('\nاقدام موردنیاز در سالن‌های زیر:');
    manual.forEach((item) => console.log(`- ${item}`));
  }
  console.log('\nاین عملیات قابل تکرار است و قیمت‌های اختصاصی و سوابق قبلی را بازنویسی نمی‌کند.');
}

main().catch((error) => {
  console.error('Catalog population failed:', error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
