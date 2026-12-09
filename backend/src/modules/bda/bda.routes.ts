import { Router } from 'express';
import { z } from 'zod';
import * as controller from './bda.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validateBody } from '../../middleware/validate.js';
import { BDA_STATUSES } from './bda.service.js';

const router = Router();

// All BDA routes require authentication
router.use(authenticate);

// Reusable preprocessors (preserve undefined for partial PATCH updates; convert empty string '' to null)
const emptyStringToNull = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === '') return null;
  return val;
}, z.string().nullable().optional());

const optionalUuidOrNull = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === '') return null;
  return val;
}, z.string().uuid('Invalid UUID').nullable().optional());

const optionalDateOrNull = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === '') return null;
  return val;
}, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format').nullable().optional());

const optionalEmailOrNull = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === '') return null;
  return val;
}, z.string().email('Invalid email address').max(255).nullable().optional());

// Customer Validation Schemas
const createCustomerSchema = z.object({
  customerName: z.string().min(1, 'Customer name is required').max(255),
  companyName: emptyStringToNull,
  phoneNumber: z.string().min(1, 'Phone number is required').max(50),
  email: optionalEmailOrNull,
  location: emptyStringToNull,
  projectId: optionalUuidOrNull,
  requiredSoftware: z.string().min(1, 'Required software/service description is required'),
  requirements: emptyStringToNull,
  leadSource: emptyStringToNull,
  enquiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enquiry date must be in YYYY-MM-DD format'),
  followUpStatus: z.enum(BDA_STATUSES as unknown as [string, ...string[]]).optional(),
  remarks: emptyStringToNull,
  nextFollowUpDate: optionalDateOrNull,
  assignedTo: optionalUuidOrNull,
  allowPotentialDuplicate: z.boolean().optional(),
});

const updateCustomerSchema = z.object({
  customerName: z.string().min(1).max(255).optional(),
  companyName: emptyStringToNull,
  phoneNumber: z.string().min(1).max(50).optional(),
  email: optionalEmailOrNull,
  location: emptyStringToNull,
  projectId: optionalUuidOrNull,
  requiredSoftware: z.string().min(1).optional(),
  requirements: emptyStringToNull,
  leadSource: emptyStringToNull,
  enquiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  followUpStatus: z.enum(BDA_STATUSES as unknown as [string, ...string[]]).optional(),
  remarks: emptyStringToNull,
  nextFollowUpDate: optionalDateOrNull,
  assignedTo: optionalUuidOrNull,
});

const assignCustomerSchema = z.object({
  assignedTo: optionalUuidOrNull,
  notes: emptyStringToNull,
});

const addFollowUpSchema = z.object({
  entryType: z.enum(['follow_up', 'progress_update']).optional(),
  note: z.string().trim().min(1, 'Follow-up or progress note is required').max(4000),
  followUpStatus: z.enum(BDA_STATUSES as unknown as [string, ...string[]]).optional(),
  nextFollowUpDate: optionalDateOrNull,
});

const previewImportSchema = z.object({
  fileBase64: z.string().min(1, 'File content is required'),
  fileName: z.string().max(255).optional(),
});

const confirmImportRowSchema = z.object({
  rowNumber: z.number().int().min(1),
  recordId: optionalUuidOrNull,
  customerName: z.string().min(1).max(255),
  companyName: emptyStringToNull,
  phoneNumber: z.string().min(1).max(50),
  email: emptyStringToNull,
  location: emptyStringToNull,
  requiredSoftware: z.string().min(1),
  projectId: optionalUuidOrNull,
  leadSource: emptyStringToNull,
  enquiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  followUpStatus: z.string().optional(),
  nextFollowUpDate: optionalDateOrNull,
  remarks: emptyStringToNull,
  mode: z.enum(['insert', 'sync_update']).optional(),
});

const confirmImportSchema = z.object({
  fileName: z.string().min(1).max(255),
  fileHash: z.string().min(1).max(128),
  idempotencyKey: z.string().max(120).optional(),
  totalRows: z.number().int().min(0),
  exactDuplicateCount: z.number().int().min(0).default(0),
  potentialMatchCount: z.number().int().min(0).default(0),
  invalidCount: z.number().int().min(0).default(0),
  rowsToImport: z.array(confirmImportRowSchema),
});

const updateConfigSchema = z.object({
  entries: z
    .array(
      z.object({
        userId: z.string().uuid(),
        isInRotation: z.boolean(),
        rotationOrder: z.number().int().min(1).max(9999),
        canUploadExcel: z.boolean(),
      })
    )
    .min(1, 'At least one team member configuration is required'),
});

const grantExistingAccessSchema = z.object({
  userId: z.string().uuid('Please select a valid employee'),
  isInRotation: z.boolean().optional(),
  canUploadExcel: z.boolean().optional(),
});

const createBdaEmployeeSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(255),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(100)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, hyphens, and underscores'),
  email: optionalEmailOrNull,
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  role: z.enum(['employee', 'manager']).optional(),
  isInRotation: z.boolean().optional(),
  canUploadExcel: z.boolean().optional(),
});

const updateAccessMemberSchema = z.object({
  isInRotation: z.boolean().optional(),
  canUploadExcel: z.boolean().optional(),
});

const createMeetingSchema = z.object({
  customerId: optionalUuidOrNull,
  clientName: z.string().min(1, 'Client name is required').max(255),
  clientPhone: z.string().min(1, 'Client phone number is required').max(50),
  meetingTitle: z.string().min(1, 'Meeting title is required').max(255),
  meetingTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be in HH:MM (24-hour) format'),
  notes: emptyStringToNull,
  scheduleMode: z.enum(['one_time', 'multiple_dates', 'recurring']),
  meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  recurrencePattern: z.enum(['daily', 'weekly', 'weekdays', 'custom']).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
});

// Workspace Permissions (All authenticated BDA members + Admin)
router.get('/permissions', controller.getPermissions);

// Summary & Projects (BDA Members & Managers only — Admin blocked 403)
router.get('/summary', controller.getSummary);
router.get('/projects/search', controller.searchProjects);

// Customer CRUD & Assignment (BDA Members & Managers only — Admin blocked 403)
router.get('/customers', controller.listCustomers);
router.get('/customers/:customerId', controller.getCustomer);
router.get('/customers/:customerId/assignment-history', controller.getCustomerAssignmentHistory);
router.get('/customers/:customerId/followups', controller.getCustomerFollowUps);
router.post('/customers/:customerId/followups', validateBody(addFollowUpSchema), controller.addCustomerFollowUp);
router.post('/customers', validateBody(createCustomerSchema), controller.createCustomer);
router.patch('/customers/:customerId', validateBody(updateCustomerSchema), controller.updateCustomer);
router.post('/customers/:customerId/assign', validateBody(assignCustomerSchema), controller.assignCustomer);
router.delete('/customers/:customerId', controller.deleteCustomer);

// Excel Export (BDA Members & Managers only — scoped to visible records)
router.get('/export', controller.exportCustomers);
router.post('/export', controller.exportCustomers);

// Excel Import Preview & Confirm (Authorized uploaders only — Admin blocked 403)
router.post('/import/preview', validateBody(previewImportSchema), controller.previewExcelImport);
router.post('/import/confirm', validateBody(confirmImportSchema), controller.confirmExcelImport);

// Assignment Rotation & Upload Permission Config (BDA Managers only)
router.get('/config', controller.getAssignmentConfig);
router.put('/config', validateBody(updateConfigSchema), controller.updateAssignmentConfig);
router.get('/batches', controller.listUploadBatches);

// BDA Employee Access Management (Admin & BDA Managers)
router.get('/access', controller.getAccessDirectory);
router.post('/access/assign', validateBody(grantExistingAccessSchema), controller.grantAccessExisting);
router.post('/access/create', validateBody(createBdaEmployeeSchema), controller.createAccessEmployee);
router.patch('/access/:userId', validateBody(updateAccessMemberSchema), controller.updateAccessMember);
router.delete('/access/:userId', controller.revokeAccessMember);

// Shared Meeting Schedule (BDA Members, BDA Managers, and Admin)
router.get('/meetings', controller.listMeetings);
router.post('/meetings', validateBody(createMeetingSchema), controller.createMeetings);
router.delete('/meetings/:meetingId', controller.deleteMeeting);

export default router;
