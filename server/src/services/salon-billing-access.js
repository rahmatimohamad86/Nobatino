const { HttpError } = require('../utils/httpError');

/**
 * Resolve a salon only when the caller can manage its billing.
 * Owners of the salon and platform owners are allowed; delegated salon
 * managers must explicitly hold the finance.manage permission.
 */
async function getSalonForBilling(db, salonId, userId, role, { forUpdate = false } = {}) {
  const lock = forUpdate ? 'FOR UPDATE OF s' : '';
  const result = await db.query(`
    SELECT s.id, s.name, s.trial_started_at, s.owner_user_id,
           EXISTS (
             SELECT 1 FROM salon_user_permissions p
              WHERE p.salon_id = s.id
                AND p.user_id = $2
                AND p.permission_key = 'finance.manage'
                AND p.allowed = TRUE
           ) AS can_manage_finance
      FROM salons s
     WHERE s.id = $1
     ${lock}
  `, [salonId, userId]);

  const salon = result.rows[0];
  const isPlatformOwner = role === 'owner';
  const isSalonOwner = salon && salon.owner_user_id === userId;
  const hasBillingPermission = salon && salon.can_manage_finance === true;
  if (!salon || (!isPlatformOwner && !isSalonOwner && !hasBillingPermission)) {
    throw new HttpError(404, 'سالن پیدا نشد یا مجوز مدیریت مالی و خرید اشتراک را ندارید.', 'SALON_BILLING_ACCESS_DENIED');
  }
  return salon;
}

module.exports = { getSalonForBilling };
