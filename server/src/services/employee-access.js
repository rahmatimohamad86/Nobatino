const { pool } = require('../db/pool');
const { HttpError } = require('../utils/httpError');

async function assertEmployeePermission(userId, salonId, permissionKey) {
  const configured = await pool.query('SELECT COUNT(*)::int AS count FROM salon_user_permissions WHERE salon_id=$1 AND user_id=$2',[salonId,userId]);
  // Preserve existing employee behavior until a manager configures this employee's permissions.
  if (!configured.rows[0].count) return;
  const result = await pool.query('SELECT allowed FROM salon_user_permissions WHERE salon_id=$1 AND user_id=$2 AND permission_key=$3',[salonId,userId,permissionKey]);
  if (!result.rowCount || !result.rows[0].allowed) throw new HttpError(403,'این دسترسی توسط مدیر سالن برای حساب شما فعال نشده است.','SALON_PERMISSION_DENIED');
}
async function assertEmployeeBranchAccess(userId, salonId, branchId) {
  const configured = await pool.query('SELECT COUNT(*)::int AS count FROM salon_user_branch_access WHERE salon_id=$1 AND user_id=$2',[salonId,userId]);
  if (!configured.rows[0].count) return;
  const result = await pool.query('SELECT 1 FROM salon_user_branch_access WHERE salon_id=$1 AND user_id=$2 AND branch_id=$3',[salonId,userId,branchId]);
  if (!result.rowCount) throw new HttpError(403,'شعبه انتخاب‌شده در محدوده دسترسی شما نیست.','BRANCH_ACCESS_DENIED');
}
module.exports={assertEmployeePermission,assertEmployeeBranchAccess};
