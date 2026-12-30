require('dotenv').config();
const { inspectBackup, safeBackupPath, databaseConfig, run } = require('../server/src/services/backups');

(async () => {
  const filename = process.argv[2];
  if (!filename) throw new Error('Usage: npm run backup:restore -- <backup-filename>');
  const db = databaseConfig();
  const required = `RESTORE ${db.database}`;
  if (process.env.NOBATINO_RESTORE_CONFIRM !== required) {
    throw new Error(`بازیابی مخرب است. ابتدا سرویس نوبتینو را متوقف و پس از بررسی فایل، NOBATINO_RESTORE_CONFIRM="${required}" را در محیط اجرا تنظیم کنید.`);
  }
  await inspectBackup(filename);
  const target = safeBackupPath(filename);
  const env = { ...process.env, PGPASSWORD: db.password };
  await run(process.env.PG_RESTORE_PATH || 'pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-acl', '--exit-on-error', '--host', db.host, '--port', String(db.port), '--username', db.user, '--dbname', db.database, target], env);
  process.stdout.write(`Restore completed for database ${db.database}. Restart the Nobatino service and verify application data.\n`);
})().catch(error => {
  process.stderr.write(`Restore stopped: ${error.message}\n`);
  process.exitCode = 1;
});
