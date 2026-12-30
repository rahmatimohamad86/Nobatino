const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
require('dotenv').config();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is missing. Copy .env.example to .env and configure PostgreSQL.');
  process.exit(1);
}

const migrationDir = path.resolve(__dirname, '../server/database/migrations');
const files = fs.readdirSync(migrationDir)
  .filter((name) => /^\d+_.+\.sql$/.test(name))
  .sort();

async function main() {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  let locked = false;
  try {
    await client.query('SELECT pg_advisory_lock(7102026, 1)');
    locked = true;
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    for (const file of files) {
      const already = await client.query(
        'SELECT 1 FROM public.schema_migrations WHERE version = $1',
        [file]
      );
      if (already.rowCount) {
        console.log(`SKIP ${file} (already applied)`);
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationDir, file), 'utf8');
      console.log(`APPLY ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO public.schema_migrations(version) VALUES ($1)',
          [file]
        );
        await client.query('COMMIT');
        console.log(`DONE  ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    console.log('Database migrations completed.');
  } finally {
    if (locked) {
      try { await client.query('SELECT pg_advisory_unlock(7102026, 1)'); } catch {}
    }
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Migration failed:', error.message);
  process.exitCode = 1;
});
