import { Router } from 'express';
import { z } from 'zod';
import * as controller from './department-access.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAdmin } from '../../middleware/authorize.js';
import { validateBody } from '../../middleware/validate.js';

const router = Router();

router.use(authenticate);

const updateEmployeeAccessSchema = z.object({
  departmentRole: z.enum(['employee', 'department_manager']),
  permissions: z.record(z.string().min(1), z.boolean()),
});

const adminRevokeSchema = z.object({
  userId: z.string().uuid('Valid user ID is required'),
  departmentId: z.string().uuid('Valid department ID is required'),
  permissionKey: z.string().min(1).optional(),
  revokeDepartmentManager: z.boolean().optional(),
});

// Permission catalog & self summary
router.get('/catalog', controller.getCatalog);
router.get('/my', controller.getMyAccess);
router.get('/manageable-departments', controller.getManageableDepartments);

// Department-scoped Employee Access Management (Admin, Global Dept Manager, or delegated Dept Manager)
router.get('/departments/:departmentId/employees', controller.getDepartmentEmployees);
router.put(
  '/departments/:departmentId/employees/:userId',
  validateBody(updateEmployeeAccessSchema),
  controller.updateDepartmentEmployeeAccess
);

// Admin Ultimate Control endpoints
router.get('/admin/overview', requireAdmin, controller.getAdminOverview);
router.post('/admin/revoke', requireAdmin, validateBody(adminRevokeSchema), controller.adminRevoke);

export default router;
