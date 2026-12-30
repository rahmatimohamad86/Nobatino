const fs = require('fs');
const path = require('path');
const { pool } = require('../src/db/pool');

async function main() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
  console.log('Nobatino database schema initialized.');
}

main().catch((error) => {
  console.error('Database initialization failed:', error);
  process.exitCode = 1;
}).finally(() => pool.end());
