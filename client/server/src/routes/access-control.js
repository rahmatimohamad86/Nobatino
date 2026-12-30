const express = require('express');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { allowRoles } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');

const router = express.Router();
router.use(allowRoles('owner', 'salon_manager'));
const uuid = z.string().uuid();
const permissionKeys = ['appointments.view','appointments.manage','customers.view','customers.manage','services.manage','employees.manage','branches.view','finance.view','finance.manage','reports.view'];
const permissionSchema = z.object({ permissions: z.array(z.object({ key:z.enum(permissionKeys), allowed:z.boolean() })).max(permissionKeys.length) });

async function getSalon(salonId, userId) {
  const r = await pool.query(`SELECT id FROM salons s WHERE id=$1 AND is_active=TRUE AND (owner_user_id=$2 OR EXISTS (SELECT 1 FROM salon_manager_memberships sm WHERE sm.salon_id=s.id AND sm.manager_user_id=$2))`,[salonId,userId]);
  if (!r.rowCount) throw new HttpError(404,'سالن پیدا نشد یا دسترسی مدیریت آن را ندارید.','SALON_NOT_FOUND');
}
async function getEmployee(salonId, employeeId) {
  const r = await pool.query('SELECT user_id, branch_id FROM employees WHERE id=$1 AND salon_id=$2',[employeeId,salonId]);
  if (!r.rowCount) throw new HttpError(404,'کارمند این سالن پیدا نشد.','EMPLOYEE_NOT_FOUND');
  return r.rows[0];
}
router.get('/salons/:salonId/access', async (req,res) => {
  const salonId=uuid.parse(req.params.salonId); await getSalon(salonId,req.user.id);
  const [employees, permissions, branches] = await Promise.all([
    pool.query(`SELECT e.id,e.user_id,e.display_name,e.branch_id,e.is_active,b.name AS branch_name,u.role FROM employees e JOIN users u ON u.id=e.user_id JOIN branches b ON b.id=e.branch_id WHERE e.salon_id=$1 ORDER BY e.display_name`,[salonId]),
    pool.query(`SELECT p.user_id,p.permission_key,p.allowed FROM salon_user_permissions p WHERE p.salon_id=$1`,[salonId]),
    pool.query(`SELECT id,name FROM branches WHERE salon_id=$1 ORDER BY name`,[salonId])
  ]);
  const byUser={}; for(const p of permissions.rows){(byUser[p.user_id] ||= {})[p.permission_key]=p.allowed;}
  res.json({permissionKeys,employees:employees.rows.map(e=>({id:e.id,userId:e.user_id,displayName:e.display_name,branchId:e.branch_id,branchName:e.branch_name,role:e.role,isActive:e.is_active,permissions:byUser[e.user_id]||{}})),branches:branches.rows});
});
router.put('/salons/:salonId/employees/:employeeId/permissions', async (req,res) => {
  const salonId=uuid.parse(req.params.salonId), employeeId=uuid.parse(req.params.employeeId); await getSalon(salonId,req.user.id);
  const employee=await getEmployee(salonId,employeeId); const data=permissionSchema.parse(req.body);
  const client=await pool.connect();
  try { await client.query('BEGIN');
    for(const p of data.permissions) await client.query(`INSERT INTO salon_user_permissions(salon_id,user_id,permission_key,allowed,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(salon_id,user_id,permission_key) DO UPDATE SET allowed=EXCLUDED.allowed,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,[salonId,employee.user_id,p.key,p.allowed,req.user.id]);
    await client.query(`INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES($1,'employee.permissions.updated','employee',$2,$3::jsonb)`,[req.user.id,employeeId,JSON.stringify({salonId,permissions:data.permissions})]);
    await client.query('COMMIT');
  } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
  res.json({ok:true,employeeId,permissions:data.permissions});
});
router.put('/salons/:salonId/employees/:employeeId/branch-access', async (req,res) => {
  const salonId=uuid.parse(req.params.salonId), employeeId=uuid.parse(req.params.employeeId); await getSalon(salonId,req.user.id);
  const employee=await getEmployee(salonId,employeeId);
  const data=z.object({branchIds:z.array(uuid).min(1).max(100)}).parse(req.body);
  const unique=[...new Set(data.branchIds)];
  const valid=await pool.query('SELECT id FROM branches WHERE salon_id=$1 AND id=ANY($2::uuid[])',[salonId,unique]);
  if(valid.rowCount!==unique.length) throw new HttpError(400,'تمام شعب انتخاب‌شده متعلق به این سالن نیستند.','INVALID_BRANCH_SCOPE');
  const client=await pool.connect();
  try {await client.query('BEGIN'); await client.query('DELETE FROM salon_user_branch_access WHERE salon_id=$1 AND user_id=$2',[salonId,employee.user_id]);
    for(const branchId of unique) await client.query('INSERT INTO salon_user_branch_access(salon_id,user_id,branch_id,updated_by) VALUES($1,$2,$3,$4)',[salonId,employee.user_id,branchId,req.user.id]);
    await client.query(`INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES($1,'employee.branch_access.updated','employee',$2,$3::jsonb)`,[req.user.id,employeeId,JSON.stringify({salonId,branchIds:unique})]); await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  res.json({ok:true,employeeId,branchIds:unique});
});
module.exports=router;
