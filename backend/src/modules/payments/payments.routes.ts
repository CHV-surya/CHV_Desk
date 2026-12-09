import { Router } from 'express';
import { z } from 'zod';
import * as controller from './payments.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAdmin } from '../../middleware/authorize.js';
import { validateBody } from '../../middleware/validate.js';

const router = Router();

// Strictly Admin-only across ALL Payments endpoints
router.use(authenticate, requireAdmin);

const nonNegativeMoney = z.coerce
  .number({ message: 'Amount must be a valid number' })
  .finite('Amount must be a valid finite number')
  .min(0, 'Amount cannot be negative')
  .max(999_999_999_999, 'Amount exceeds maximum limit');

// Client schemas
const createClientSchema = z.object({
  name: z.string().trim().min(1, 'Client name is required').max(255),
  defaultMonthlyPayment: nonNegativeMoney,
});

const updateClientSchema = z.object({
  name: z.string().trim().min(1, 'Client name cannot be empty').max(255).optional(),
  defaultMonthlyPayment: nonNegativeMoney.optional(),
  isActive: z.boolean().optional(),
});

// Employee & Salary schemas
const createManualEmployeeSchema = z.object({
  name: z.string().trim().min(1, 'Employee name is required').max(255),
  defaultMonthlySalary: nonNegativeMoney,
});

const updateManualEmployeeSchema = z.object({
  name: z.string().trim().min(1, 'Employee name cannot be empty').max(255).optional(),
  defaultMonthlySalary: nonNegativeMoney.optional(),
  isActive: z.boolean().optional(),
});

const upsertDefaultSalarySchema = z.object({
  defaultMonthlySalary: nonNegativeMoney,
});

// Expense Category schemas
const createExpenseCategorySchema = z.object({
  name: z.string().trim().min(1, 'Expense name is required').max(255),
});

const updateExpenseCategorySchema = z.object({
  name: z.string().trim().min(1, 'Expense name cannot be empty').max(255).optional(),
  isActive: z.boolean().optional(),
});

// Monthly Record Update schemas
const updateMonthlyClientSchema = z.object({
  monthlyPayment: nonNegativeMoney.optional(),
  pendingAmount: nonNegativeMoney.optional(),
});

const updateMonthlySalarySchema = z.object({
  salaryAmount: nonNegativeMoney,
});

const updateMonthlyExpenseSchema = z.object({
  amount: nonNegativeMoney,
});

const addMonthlyExpenseDirectSchema = z.object({
  name: z.string().trim().min(1, 'Expense name is required').max(255),
  amount: nonNegativeMoney,
});

// ─── MASTER RECORDS ROUTES ───
router.get('/clients', controller.listClients);
router.post('/clients', validateBody(createClientSchema), controller.createClient);
router.patch('/clients/:id', validateBody(updateClientSchema), controller.updateClient);
router.delete('/clients/:id', controller.deactivateClient);

router.get('/employees', controller.listSalaryEmployees);
router.get('/salaries', controller.listSalaryEmployees);
router.post('/employees/manual', validateBody(createManualEmployeeSchema), controller.createManualEmployee);
router.patch('/employees/manual/:id', validateBody(updateManualEmployeeSchema), controller.updateManualEmployee);
router.delete('/employees/manual/:id', controller.deactivateManualEmployee);
router.patch(
  '/employees/:id/default-salary',
  validateBody(upsertDefaultSalarySchema),
  controller.upsertRegisteredDefaultSalary
);

router.get('/expenses', controller.listExpenseCategories);
router.post('/expenses', validateBody(createExpenseCategorySchema), controller.createExpenseCategory);
router.patch('/expenses/:id', validateBody(updateExpenseCategorySchema), controller.updateExpenseCategory);
router.delete('/expenses/:id', controller.deactivateExpenseCategory);

// ─── MONTHLY PAYMENTS ROUTES ───
router.get('/monthly/:year/:month', controller.getMonthlyPayments);
router.post('/monthly/:year/:month/initialize', controller.initializeMonthlyPayments);
router.post(
  '/monthly/:year/:month/expenses',
  validateBody(addMonthlyExpenseDirectSchema),
  controller.addMonthlyExpenseDirect
);
router.patch(
  '/monthly/clients/:id',
  validateBody(updateMonthlyClientSchema),
  controller.updateMonthlyClientPayment
);
router.patch(
  '/monthly/salaries/:id',
  validateBody(updateMonthlySalarySchema),
  controller.updateMonthlySalary
);
router.patch(
  '/monthly/expenses/:id',
  validateBody(updateMonthlyExpenseSchema),
  controller.updateMonthlyExpense
);

export default router;
