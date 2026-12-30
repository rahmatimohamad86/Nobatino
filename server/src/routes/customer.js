const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');

const router = express.Router();
router.use(allowRoles('customer'));

router.get('/notifications', async (req, res) => {
  const result = await pool.query(
    `SELECT id, title, body, status, created_at, appointment_id
       FROM notifications
      WHERE user_id=$1 AND channel='in_app'
      ORDER BY created_at DESC
      LIMIT 100`,
    [req.user.id]
  );
  res.json({ notifications: result.rows.map(row => ({
    id: row.id, title: row.title, body: row.body, status: row.status,
    createdAt: row.created_at, appointmentId: row.appointment_id
  })) });
});

router.patch('/notifications/:notificationId/read', async (req, res) => {
  const notificationId = z.string().uuid().parse(req.params.notificationId);
  const result = await pool.query(
    `UPDATE notifications SET status='read'
      WHERE id=$1 AND user_id=$2 AND channel='in_app'
      RETURNING id`,
    [notificationId, req.user.id]
  );
  if (!result.rowCount) throw new HttpError(404, 'اعلان پیدا نشد.', 'NOTIFICATION_NOT_FOUND');
  res.json({ ok: true, id: notificationId });
});

router.post('/notifications/read-all', async (req, res) => {
  await pool.query(
    `UPDATE notifications SET status='read'
      WHERE user_id=$1 AND channel='in_app' AND status<>'read'`,
    [req.user.id]
  );
  res.json({ ok: true });
});

module.exports = router;
