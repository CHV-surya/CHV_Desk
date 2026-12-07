import { Router } from 'express';
import { z } from 'zod';
import * as controller from './leave.controller.js';
import { isValidCalendarDate } from './leave.service.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAdmin } from '../../middleware/authorize.js';
import { validateBody } from '../../middleware/validate.js';

const router = Router();

router.use(authenticate);

const dateField = z
  .string({ required_error: 'Date is required' })
  .trim()
  .refine(isValidCalendarDate, 'Date must be a valid calendar date (YYYY-MM-DD)');

const createLeaveSchema = z
  .object({
    startDate: dateField,
    endDate: dateField,
    note: z
      .string({ required_error: 'Short note or reason is required' })
      .trim()
      .min(1, 'Please enter a short note or reason for leave')
      .max(500, 'Note must be 500 characters or fewer'),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: 'To Date cannot be earlier than From Date',
    path: ['endDate'],
  });

const decisionSchema = z.object({
  decision: z.enum(['approved', 'rejected'], {
    required_error: 'Decision must be either approved or rejected',
    invalid_type_error: 'Decision must be either approved or rejected',
  }),
});

// Employee & Manager self-service endpoints
router.post('/', validateBody(createLeaveSchema), controller.createLeave);
router.get('/my', controller.getMyLeaves);

// Admin-only management & approval endpoints
router.get('/', requireAdmin, controller.getAllLeaves);
router.patch('/:id/decision', requireAdmin, validateBody(decisionSchema), controller.decideLeave);
router.delete('/', requireAdmin, controller.clearAllLeaves);
router.delete('/:id', requireAdmin, controller.deleteLeave);

export default router;
