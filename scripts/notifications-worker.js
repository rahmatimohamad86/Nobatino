require('dotenv').config();
const { pool } = require('../server/src/db/pool');
const { runDeliveryCycle } = require('../server/src/services/notification-delivery');
const intervalMs = Math.max(15, Number.parseInt(process.env.SMS_WORKER_INTERVAL_SECONDS || '30', 10) || 30) * 1000;
let busy = false;
async function cycle() {
  if (busy) return;
  busy = true;
  try {
    const result = await runDeliveryCycle();
    if (result.remindersQueued || result.sent) process.stdout.write(`Notification cycle: ${JSON.stringify(result)}\n`);
  } catch (error) {
    process.stderr.write(`Notification worker error: ${error.message}\n`);
  } finally { busy = false; }
}
cycle();
const timer = setInterval(cycle, intervalMs);
async function stop() { clearInterval(timer); await pool.end(); process.exit(0); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
