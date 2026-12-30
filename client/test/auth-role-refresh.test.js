const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('API authorization reloads the current role and active status from PostgreSQL instead of trusting stale JWT role claims', () => {
  const middleware = read('server/src/middleware/auth.js');
  assert.match(middleware, /SELECT id, role, email, is_active FROM users WHERE id = \$1 LIMIT 1/);
  assert.match(middleware, /role: user\.role/);
  assert.match(middleware, /user\.is_active/);
  assert.doesNotMatch(middleware, /role: payload\.role/);
});

test('session hydration applies only to API requests and leaves health check public', () => {
  const app = read('server/src/app.js');
  const healthIndex = app.indexOf("app.get('/api/health'");
  const authIndex = app.indexOf("app.use('/api', optionalAuth)");
  assert.ok(healthIndex >= 0 && authIndex > healthIndex);
});
