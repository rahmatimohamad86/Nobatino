const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@127.0.0.1:5432/nobatino';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-for-unit-tests';
const { safeBackupPath, databaseConfig, retention } = require('../server/src/services/backups');

test('backup path accepts only generated backup filenames', () => {
  const name = 'nobatino-20261221T101530Z-123e4567-e89b-12d3-a456-426614174000.dump';
  assert.match(safeBackupPath(name), /nobatino-20261221T101530Z-123e4567-e89b-12d3-a456-426614174000\.dump$/);
  assert.throws(() => safeBackupPath('../outside.dump'));
  assert.throws(() => safeBackupPath('custom.dump'));
});

test('database URL credentials are decoded and backup retention is bounded', () => {
  const original = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql://user%40host:p%40ss@localhost:5433/nobatino';
  assert.deepEqual(databaseConfig(), { host: 'localhost', port: '5433', user: 'user@host', password: 'p@ss', database: 'nobatino' });
  process.env.DATABASE_URL = original;
  assert.ok(retention >= 1 && retention <= 100);
});
