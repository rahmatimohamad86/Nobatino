const express = require('express');
const { checkDatabase } = require('../config/database');

const router = express.Router();

router.get('/', async (_req, res) => {
  let database = 'ok';
  try {
    await checkDatabase();
  } catch {
    database = 'unavailable';
  }

  const healthy = database === 'ok';
  res.status(healthy ? 200 : 503).json({
    service: 'nobatino-api',
    status: healthy ? 'ok' : 'degraded',
    database,
    timestamp: new Date().toISOString()
  });
});

module.exports = router;
