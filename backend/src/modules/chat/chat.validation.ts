import { z } from 'zod';

export const MAX_CHAT_MESSAGE_LENGTH = 2000;
export const ALLOWED_RETENTION_DAYS = [1, 2, 7] as const;

export const uuidSchema = z.string().uuid('Invalid identifier format');

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export function isValidCalendarDate(dateStr: string): boolean {
  if (!dateRegex.test(dateStr)) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export const sendMessageSchema = z.object({
  message: z
    .string({ required_error: 'Message is required' })
    .transform((val) => val.trim())
    .refine((val) => val.length > 0, {
      message: 'Message cannot be empty or contain only whitespace',
    })
    .refine((val) => val.length <= MAX_CHAT_MESSAGE_LENGTH, {
      message: `Message cannot exceed ${MAX_CHAT_MESSAGE_LENGTH} characters`,
    }),
});

export const getMessagesQuerySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((v) => (v ? parseInt(v, 10) : 30))
    .refine((n) => !isNaN(n) && n >= 1 && n <= 100, {
      message: 'Limit must be between 1 and 100',
    }),
  before: z.string().optional(),
  after: z.string().optional(),
  afterId: z.string().uuid().optional(),
  syncSince: z.string().optional(),
});

export const updateChatSettingsSchema = z.object({
  autoDeleteEnabled: z.boolean({
    required_error: 'autoDeleteEnabled must be a boolean',
  }),
  retentionDays: z
    .number({ required_error: 'retentionDays is required' })
    .int('retentionDays must be an integer')
    .refine((val): val is 1 | 2 | 7 => (ALLOWED_RETENTION_DAYS as readonly number[]).includes(val), {
      message: 'retentionDays must be one of: 1, 2, or 7',
    }),
});

// Support both snake_case (department_id, start_date, end_date) and camelCase
const rawBulkDeleteSchema = z.object({
  department_id: z.string().optional(),
  departmentId: z.string().optional(),
  start_date: z.string().optional(),
  startDate: z.string().optional(),
  end_date: z.string().optional(),
  endDate: z.string().optional(),
  dryRun: z.boolean().optional(),
});

export const bulkDeleteByDateSchema = rawBulkDeleteSchema
  .transform((data) => ({
    departmentId: data.department_id ?? data.departmentId ?? '',
    startDate: data.start_date ?? data.startDate ?? '',
    endDate: data.end_date ?? data.endDate ?? '',
    dryRun: Boolean(data.dryRun),
  }))
  .superRefine((data, ctx) => {
    if (!uuidSchema.safeParse(data.departmentId).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['department_id'],
        message: 'A valid department ID is required',
      });
    }
    if (!isValidCalendarDate(data.startDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start_date'],
        message: 'start_date must be a valid date in YYYY-MM-DD format',
      });
    }
    if (!isValidCalendarDate(data.endDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_date'],
        message: 'end_date must be a valid date in YYYY-MM-DD format',
      });
    }
    if (
      isValidCalendarDate(data.startDate) &&
      isValidCalendarDate(data.endDate) &&
      data.startDate > data.endDate
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_date'],
        message: 'End date must be on or after the start date',
      });
    }
  });

export const previewBulkDeleteQuerySchema = z
  .object({
    department_id: z.string().optional(),
    departmentId: z.string().optional(),
    start_date: z.string().optional(),
    startDate: z.string().optional(),
    end_date: z.string().optional(),
    endDate: z.string().optional(),
  })
  .transform((data) => ({
    departmentId: data.department_id ?? data.departmentId ?? '',
    startDate: data.start_date ?? data.startDate ?? '',
    endDate: data.end_date ?? data.endDate ?? '',
  }))
  .superRefine((data, ctx) => {
    if (!uuidSchema.safeParse(data.departmentId).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['departmentId'],
        message: 'A valid department ID is required',
      });
    }
    if (!isValidCalendarDate(data.startDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startDate'],
        message: 'startDate must be a valid date in YYYY-MM-DD format',
      });
    }
    if (!isValidCalendarDate(data.endDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'endDate must be a valid date in YYYY-MM-DD format',
      });
    }
    if (
      isValidCalendarDate(data.startDate) &&
      isValidCalendarDate(data.endDate) &&
      data.startDate > data.endDate
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'End date must be on or after the start date',
      });
    }
  });
