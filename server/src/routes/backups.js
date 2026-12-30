const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { createBackup, listBackups, applyRetention, inspectBackup, safeBackupPath } = require('../services/backups');
const router = express.Router();
router.use(allowRoles('owner'));

async function audit(userId, action, metadata = {}) {
  await pool.query(`INSERT INTO audit_logs(actor_user_id,action,entity_type,metadata) VALUES($1,$2,'system_backup',$3::jsonb)`, [userId, action, JSON.stringify(metadata)]);
}

router.get('/', async (_req, res) => {
  const backups = await listBackups();
  res.json({ backups, retentionCount: require('../services/backups').retention, restoreMode: 'offline-cli' });
});

router.post('/', async (req, res) => {
  const backup = await createBackup();
  await pool.query(`INSERT INTO system_backups(filename,size_bytes,created_by,metadata) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(filename) DO NOTHING`, [backup.filename, backup.sizeBytes, req.user.id, JSON.stringify({ databaseName: backup.databaseName })]);
  const removed = await applyRetention();
  if (removed.length) await pool.query('DELETE FROM system_backups WHERE filename = ANY($1::varchar[])', [removed]);
  await audit(req.user.id, 'backup.created', { filename: backup.filename, sizeBytes: backup.sizeBytes, removedCount: removed.length });
  res.status(201).json({ ok: true, backup, removedByRetention: removed.length });
});

router.get('/:filename/download', async (req, res, next) => {
  try {
    const filename = z.string().regex(/^nobatino-\d{8}T\d{6}Z-[a-f0-9-]{36}\.dump$/).parse(req.params.filename);
    res.download(safeBackupPath(filename), filename);
  } catch (error) { next(error); }
});

router.post('/:filename/verify', async (req, res) => {
  const filename = z.string().regex(/^nobatino-\d{8}T\d{6}Z-[a-f0-9-]{36}\.dump$/).parse(req.params.filename);
  const result = await inspectBackup(filename);
  await audit(req.user.id, 'backup.verified', { filename, sizeBytes: result.sizeBytes });
  res.json(result);
});

module.exports = router;
