const { app } = require('./app');
const { pool } = require('./db/pool');
const { port, nodeEnv } = require('./config/env');

async function start() {
  await pool.query('SELECT 1');
  const server = app.listen(port, () => {
    console.log(`Nobatino server (${nodeEnv}) listening on http://localhost:${port}`);
  });
  const shutdown = async (signal) => {
    console.log(`${signal} received; closing server...`);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error) => {
  console.error('Could not start Nobatino:', error);
  process.exit(1);
});
