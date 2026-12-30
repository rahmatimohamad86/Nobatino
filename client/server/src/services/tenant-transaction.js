const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Run tenant-scoped SQL in one transaction.
 * Authenticate the user and verify their active salon membership BEFORE
 * calling this helper. Never accept salonId as an authorization decision
 * merely because it came from a request parameter.
 */
async function withTenantTransaction(pool, salonId, userId, work) {
  if (!UUID_RE.test(String(salonId || ''))) {
    throw new TypeError('A valid salon ID is required.');
  }
  if (!UUID_RE.test(String(userId || ''))) {
    throw new TypeError('A valid user ID is required.');
  }
  if (typeof work !== 'function') {
    throw new TypeError('work must be a function.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT
         set_config('app.current_salon_id', $1, true),
         set_config('app.current_user_id', $2, true)`,
      [salonId, userId]
    );
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { withTenantTransaction };
