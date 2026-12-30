require('dotenv').config();
const { createBackup, applyRetention } = require('../server/src/services/backups');
const { pool } = require('../server/src/db/pool');

(async () => {
  const backup = await createBackup();
  await pool.query(`INSERT INTO system_backups(filename,size_bytes,metadata) VALUES($1,$2,$3::jsonb) ON CONFLICT(filename) DO NOTHING`, [backup.filename, backup.sizeBytes, JSON.stringify({ databaseName: backup.databaseName, source: 'scheduled-cli' })]);
  const removed = await applyRetention();
  if (removed.length) await pool.query('DELETE FROM system_backups WHERE filename = ANY($1::varchar[])', [removed]);
  process.stdout.write(`Backup created: ${backup.filename} (${backup.sizeBytes} bytes); retention removed ${removed.length} old file(s).\n`);
})().catch(error => {
  process.stderr.write(`Backup failed: ${error.message}\n`);
  process.exitCode = 1;
}).finally(() => pool.end());
