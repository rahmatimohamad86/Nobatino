'use strict';

const { pool } = require('../server/src/db/pool');

const managerPermissionKeys = [
  'appointments.view', 'appointments.manage', 'customers.view', 'customers.manage',
  'services.manage', 'employees.manage', 'branches.view', 'finance.view',
  'finance.manage', 'reports.view'
];

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(32)');
    await client.query('CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users (LOWER(username)) WHERE username IS NOT NULL');

    const manager = await client.query(
      `SELECT id FROM users
        WHERE lower(email) = 'manager.male@nobatino.local'
           OR phone = '09120000002'
        ORDER BY CASE WHEN lower(email) = 'manager.male@nobatino.local' THEN 0 ELSE 1 END
        LIMIT 1`
    );
    const salon = await client.query(
      `SELECT id, owner_user_id FROM salons
        WHERE gender = 'male' AND name = 'آرایشگاه نمونه نوبتینو'
        ORDER BY created_at ASC LIMIT 1`
    );

    if (manager.rowCount && salon.rowCount) {
      await client.query(
        `UPDATE users u SET username = 'manager.male', updated_at = NOW()
          WHERE u.id = $1 AND u.username IS NULL
            AND NOT EXISTS (SELECT 1 FROM users x WHERE lower(x.username) = 'manager.male' AND x.id <> u.id)`,
        [manager.rows[0].id]
      );
      for (const permissionKey of managerPermissionKeys) {
        await client.query(
          `INSERT INTO salon_user_permissions (salon_id, user_id, permission_key, allowed, updated_by)
           VALUES ($1, $2, $3, TRUE, $4)
           ON CONFLICT (salon_id, user_id, permission_key) DO UPDATE
             SET allowed = TRUE, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          [salon.rows[0].id, manager.rows[0].id, permissionKey, salon.rows[0].owner_user_id]
        );
      }
      const branch = await client.query(
        `SELECT id FROM branches WHERE salon_id = $1 ORDER BY created_at ASC LIMIT 1`,
        [salon.rows[0].id]
      );
      if (branch.rowCount) {
        await client.query(
          `INSERT INTO salon_user_branch_access (salon_id, user_id, branch_id, updated_by)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (salon_id, user_id, branch_id) DO UPDATE
             SET updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          [salon.rows[0].id, manager.rows[0].id, branch.rows[0].id, salon.rows[0].owner_user_id]
        );
      }
      console.log('Username migration applied; demo male manager access updated.');
    } else {
      console.log('Username migration applied. Demo male salon or manager account was not found; no demo permissions were changed.');
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

main().catch((error) => {
  console.error('Nobatino 2.25 upgrade failed:', error);
  process.exitCode = 1;
}).finally(() => pool.end());
