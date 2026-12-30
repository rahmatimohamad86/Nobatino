const test = require('node:test');
const assert = require('node:assert/strict');
const { getSalonForBilling } = require('../server/src/services/salon-billing-access');

const salonId = '11111111-1111-4111-8111-111111111111';
const ownerId = '22222222-2222-4222-8222-222222222222';
const managerId = '33333333-3333-4333-8333-333333333333';

function fakeDb(row) {
  return {
    calls: [],
    async query(sql, params) {
      this.calls.push({ sql, params });
      return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
    }
  };
}

test('salon owner can read and purchase the salon subscription', async () => {
  const db = fakeDb({ id: salonId, owner_user_id: ownerId, can_manage_finance: false });
  const result = await getSalonForBilling(db, salonId, ownerId, 'salon_manager');
  assert.equal(result.id, salonId);
});

test('delegated salon manager with finance.manage can purchase a subscription', async () => {
  const db = fakeDb({ id: salonId, owner_user_id: ownerId, can_manage_finance: true });
  const result = await getSalonForBilling(db, salonId, managerId, 'salon_manager');
  assert.equal(result.id, salonId);
  assert.match(db.calls[0].sql, /permission_key\s*=\s*'finance\.manage'/);
});

test('manager without finance.manage cannot purchase a subscription', async () => {
  const db = fakeDb({ id: salonId, owner_user_id: ownerId, can_manage_finance: false });
  await assert.rejects(
    () => getSalonForBilling(db, salonId, managerId, 'salon_manager'),
    error => error.code === 'SALON_BILLING_ACCESS_DENIED'
  );
});

test('platform owner can access a salon billing record', async () => {
  const db = fakeDb({ id: salonId, owner_user_id: ownerId, can_manage_finance: false });
  const result = await getSalonForBilling(db, salonId, '44444444-4444-4444-8444-444444444444', 'owner');
  assert.equal(result.id, salonId);
});

test('billing access can lock a salon row while inside a transaction', async () => {
  const db = fakeDb({ id: salonId, owner_user_id: ownerId, can_manage_finance: true });
  await getSalonForBilling(db, salonId, managerId, 'salon_manager', { forUpdate: true });
  assert.match(db.calls[0].sql, /FOR UPDATE OF s/);
});
