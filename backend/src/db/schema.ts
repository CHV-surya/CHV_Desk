import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  date,
  integer,
  numeric,
  doublePrecision,
  pgEnum,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { relations, sql, InferSelectModel, InferInsertModel } from 'drizzle-orm';

// Enums
export const userRoleEnum = pgEnum('user_role', ['admin', 'manager', 'employee']);
export const activityStatusEnum = pgEnum('activity_status', [
  'not_joined',
  'working',
  'completed',
]);
export const leaveStatusEnum = pgEnum('leave_status', ['pending', 'approved', 'rejected']);

// 1. Users Table
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  fullName: varchar('full_name', { length: 255 }).notNull(),
  username: varchar('username', { length: 100 }).notNull().unique(),
  email: varchar('email', { length: 255 }).unique(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: userRoleEnum('role').default('employee').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 2. Departments Table
export const departments = pgTable('departments', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 100 }).notNull(),
  description: text('description'),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  accentColor: varchar('accent_color', { length: 50 }).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 3. User Departments Table (Many-to-Many with department-scoped role)
export const userDepartments = pgTable(
  'user_departments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'cascade' }),
    departmentRole: varchar('department_role', { length: 30 }).default('employee').notNull(), // 'employee' | 'department_manager'
    departmentRoleGrantedBy: uuid('department_role_granted_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    departmentRoleUpdatedAt: timestamp('department_role_updated_at', { withTimezone: true }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_department_unique_idx').on(table.userId, table.departmentId),
  ]
);

// 3b. Department-Scoped Employee Permissions (Reusable across departments; BDA first)
export const departmentEmployeePermissions = pgTable(
  'department_employee_permissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'cascade' }),
    permissionKey: varchar('permission_key', { length: 100 }).notNull(),
    isGranted: boolean('is_granted').default(true).notNull(),
    grantedBy: uuid('granted_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('dept_emp_perm_unique_idx').on(
      table.userId,
      table.departmentId,
      table.permissionKey
    ),
    index('dept_emp_perm_user_dept_idx').on(table.userId, table.departmentId),
    index('dept_emp_perm_dept_idx').on(table.departmentId),
  ]
);

// 4. Projects Table (Permanent Records)
export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  departmentId: uuid('department_id')
    .notNull()
    .references(() => departments.id, { onDelete: 'restrict' }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  description: text('description'),
  status: varchar('status', { length: 50 }).default('active').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 4b. Project Assignments Table (Multi-assignee / Video Editor assignments)
export const projectAssignments = pgTable(
  'project_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assignedBy: uuid('assigned_by').references(() => users.id, { onDelete: 'set null' }),
    role: varchar('role', { length: 50 }).default('viewer').notNull(), // 'viewer' = read-only reference
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('project_user_assignment_unique_idx').on(table.projectId, table.userId),
    index('project_assignments_project_idx').on(table.projectId),
    index('project_assignments_user_idx').on(table.userId),
  ]
);

// 5. Daily Activities Table
export const dailyActivities = pgTable(
  'daily_activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    workDate: date('work_date').notNull(), // Format: YYYY-MM-DD
    joinTime: timestamp('join_time', { withTimezone: true }),
    endTime: timestamp('end_time', { withTimezone: true }),
    workingMinutes: integer('working_minutes').default(0).notNull(),
    notes: text('notes').default('').notNull(),
    status: activityStatusEnum('status').default('not_joined').notNull(),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    locationAccuracy: doublePrecision('location_accuracy'),
    locationCapturedAt: timestamp('location_captured_at', { withTimezone: true }),
    locationLabel: varchar('location_label', { length: 255 }),
    locationAddress: text('location_address'),
    endLatitude: doublePrecision('end_latitude'),
    endLongitude: doublePrecision('end_longitude'),
    endLocationAccuracy: doublePrecision('end_location_accuracy'),
    endLocationCapturedAt: timestamp('end_location_captured_at', { withTimezone: true }),
    endLocationLabel: varchar('end_location_label', { length: 255 }),
    endLocationAddress: text('end_location_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('employee_work_date_unique_idx').on(table.employeeId, table.workDate),
  ]
);

// 6. Digital Marketing Months Table
export const digitalMarketingMonths = pgTable(
  'digital_marketing_months',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    month: integer('month').notNull(), // 1 - 12
    year: integer('year').notNull(), // e.g. 2026
    videoTarget: integer('video_target').default(0).notNull(),
    posterTarget: integer('poster_target').default(0).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('dm_project_month_year_unique_idx').on(table.projectId, table.month, table.year),
  ]
);

// 7. Digital Marketing Entries Table (Videos & Posters)
export const digitalMarketingEntries = pgTable(
  'digital_marketing_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    monthlyRecordId: uuid('monthly_record_id')
      .notNull()
      .references(() => digitalMarketingMonths.id, { onDelete: 'cascade' }),
    contentType: varchar('content_type', { length: 20 }).notNull(), // 'video' | 'poster'
    contentName: text('content_name').notNull(),
    videoShoot: boolean('video_shoot'), // null = not set, true = YES, false = NO
    editing: boolean('editing'), // null = not set, true = YES, false = NO
    clientConfirmation: boolean('client_confirmation'), // null = not set, true = YES, false = NO
    scheduled: boolean('scheduled'), // null = not set, true = YES, false = NO
    budget: numeric('budget', { precision: 12, scale: 2 }),
    scheduledDate: date('scheduled_date'), // YYYY-MM-DD
    adCampaignReportUrl: text('ad_campaign_report_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('dm_entries_monthly_record_idx').on(table.monthlyRecordId),
    index('dm_entries_content_type_idx').on(table.monthlyRecordId, table.contentType),
  ]
);

// 8. Scheduler Tasks Table (Admin Scheduler)
export const schedulerTasks = pgTable(
  'scheduler_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    startDate: date('start_date').notNull(), // YYYY-MM-DD
    endDate: date('end_date').notNull(), // YYYY-MM-DD
    startTime: varchar('start_time', { length: 10 }), // e.g. "09:00"
    endTime: varchar('end_time', { length: 10 }), // e.g. "17:00"
    status: varchar('status', { length: 50 }).default('pending').notNull(), // 'pending' | 'completed'
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('scheduler_tasks_dates_idx').on(table.startDate, table.endDate),
    index('scheduler_tasks_status_idx').on(table.status),
    index('scheduler_tasks_created_by_idx').on(table.createdBy),
  ]
);

// 9a. BDA Upload Batches Table (Tracks Excel upload metadata, deduplication & idempotency)
export const bdaUploadBatches = pgTable(
  'bda_upload_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    fileHash: varchar('file_hash', { length: 64 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    totalRows: integer('total_rows').default(0).notNull(),
    importedCount: integer('imported_count').default(0).notNull(),
    exactDuplicateCount: integer('exact_duplicate_count').default(0).notNull(),
    potentialMatchCount: integer('potential_match_count').default(0).notNull(),
    invalidCount: integer('invalid_count').default(0).notNull(),
    updatedCount: integer('updated_count').default(0).notNull(),
    distributionSummary: text('distribution_summary'), // JSON string of per-employee assignment counts
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('bda_upload_batches_idempotency_key_unique_idx').on(table.idempotencyKey),
    index('bda_upload_batches_uploaded_by_idx').on(table.uploadedBy),
    index('bda_upload_batches_file_hash_idx').on(table.fileHash),
    index('bda_upload_batches_created_at_idx').on(table.createdAt),
  ]
);

// 9. BDA Customers Table (Business Development Associate Customer & Enquiry Management)
export const bdaCustomers = pgTable(
  'bda_customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerName: varchar('customer_name', { length: 255 }).notNull(),
    companyName: varchar('company_name', { length: 255 }),
    phoneNumber: varchar('phone_number', { length: 50 }).notNull(),
    email: varchar('email', { length: 255 }),
    location: varchar('location', { length: 255 }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    requiredSoftware: text('required_software').notNull(),
    requirements: text('requirements'),
    leadSource: varchar('lead_source', { length: 100 }),
    enquiryDate: date('enquiry_date').notNull(), // YYYY-MM-DD
    followUpStatus: varchar('follow_up_status', { length: 50 }).default('New').notNull(),
    remarks: text('remarks'),
    nextFollowUpDate: date('next_follow_up_date'), // YYYY-MM-DD
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    normalizedPhone: varchar('normalized_phone', { length: 30 }),
    normalizedName: varchar('normalized_name', { length: 255 }),
    uploadBatchId: uuid('upload_batch_id').references(() => bdaUploadBatches.id, { onDelete: 'set null' }),
    sourceType: varchar('source_type', { length: 30 }).default('manual').notNull(), // 'manual' | 'excel_import'
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('bda_customers_customer_name_idx').on(table.customerName),
    index('bda_customers_company_name_idx').on(table.companyName),
    index('bda_customers_phone_number_idx').on(table.phoneNumber),
    index('bda_customers_project_id_idx').on(table.projectId),
    index('bda_customers_status_idx').on(table.followUpStatus),
    index('bda_customers_enquiry_date_idx').on(table.enquiryDate),
    index('bda_customers_created_by_idx').on(table.createdBy),
    index('bda_customers_assigned_to_idx').on(table.assignedTo),
    index('bda_customers_normalized_phone_idx').on(table.normalizedPhone),
    index('bda_customers_normalized_name_idx').on(table.normalizedName),
    index('bda_customers_upload_batch_idx').on(table.uploadBatchId),
  ]
);

// 9b. BDA Assignment & Upload Permission Config (Per BDA member)
export const bdaAssignmentConfigs = pgTable(
  'bda_assignment_configs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    isInRotation: boolean('is_in_rotation').default(false).notNull(),
    rotationOrder: integer('rotation_order').default(999).notNull(),
    canUploadExcel: boolean('can_upload_excel').default(false).notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('bda_assignment_configs_user_id_unique_idx').on(table.userId),
    index('bda_assignment_configs_rotation_idx').on(table.isInRotation, table.rotationOrder),
  ]
);

// 9c. BDA Assignment History (Audit trail of initial assignments & reassignments)
export const bdaAssignmentHistory = pgTable(
  'bda_assignment_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => bdaCustomers.id, { onDelete: 'cascade' }),
    previousAssigneeId: uuid('previous_assignee_id').references(() => users.id, { onDelete: 'set null' }),
    newAssigneeId: uuid('new_assignee_id').references(() => users.id, { onDelete: 'set null' }),
    assignedBy: uuid('assigned_by').references(() => users.id, { onDelete: 'set null' }),
    assignmentType: varchar('assignment_type', { length: 30 }).notNull(), // 'round_robin' | 'manual' | 'reassignment'
    uploadBatchId: uuid('upload_batch_id').references(() => bdaUploadBatches.id, { onDelete: 'set null' }),
    notes: text('notes'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('bda_assignment_history_customer_idx').on(table.customerId),
    index('bda_assignment_history_new_assignee_idx').on(table.newAssigneeId),
    index('bda_assignment_history_assigned_at_idx').on(table.assignedAt),
  ]
);

// 9c-ii. BDA Customer Follow-ups & Progress History (Append-only chronological timeline)
export const bdaCustomerFollowups = pgTable(
  'bda_customer_followups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => bdaCustomers.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    entryType: varchar('entry_type', { length: 30 }).default('follow_up').notNull(), // 'follow_up' | 'progress_update'
    note: text('note').notNull(),
    followUpStatus: varchar('follow_up_status', { length: 50 }),
    nextFollowUpDate: date('next_follow_up_date'), // YYYY-MM-DD
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('bda_customer_followups_customer_created_idx').on(table.customerId, table.createdAt),
    index('bda_customer_followups_author_idx').on(table.authorId),
  ]
);

// 9d. BDA Shared Meeting Schedule (Individual meeting records across One-time, Multiple Dates, Recurring)
export const bdaMeetings = pgTable(
  'bda_meetings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id').references(() => bdaCustomers.id, { onDelete: 'set null' }),
    clientName: varchar('client_name', { length: 255 }).notNull(),
    clientPhone: varchar('client_phone', { length: 50 }).notNull(),
    normalizedClientPhone: varchar('normalized_client_phone', { length: 30 }).notNull(),
    meetingTitle: varchar('meeting_title', { length: 255 }).notNull(),
    normalizedTitle: varchar('normalized_title', { length: 255 }).notNull(),
    meetingDate: date('meeting_date').notNull(), // YYYY-MM-DD (Asia/Kolkata)
    meetingTime: varchar('meeting_time', { length: 10 }).notNull(), // HH:MM (24h Asia/Kolkata)
    notes: text('notes'),
    scheduleMode: varchar('schedule_mode', { length: 30 }).default('one_time').notNull(), // 'one_time' | 'multiple_dates' | 'recurring'
    seriesId: uuid('series_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('bda_meetings_dedupe_unique_idx').on(
      table.meetingDate,
      table.meetingTime,
      table.normalizedClientPhone,
      table.normalizedTitle
    ),
    index('bda_meetings_date_idx').on(table.meetingDate),
    index('bda_meetings_created_by_idx').on(table.createdBy),
    index('bda_meetings_customer_id_idx').on(table.customerId),
    index('bda_meetings_series_id_idx').on(table.seriesId),
  ]
);

// 10. Chat Rooms Table (Supports 'department', 'direct', and 'group' conversations)
export const chatRooms = pgTable(
  'chat_rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roomType: varchar('room_type', { length: 20 }).default('department').notNull(), // 'department' | 'direct' | 'group'
    departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }),
    description: varchar('description', { length: 500 }),
    directPairKey: varchar('direct_pair_key', { length: 80 }), // Canonical sorted "minUuid:maxUuid" for 1-to-1 chats
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    isActive: boolean('is_active').default(true).notNull(),
  },
  (table) => [
    uniqueIndex('chat_rooms_department_id_unique_idx').on(table.departmentId),
    uniqueIndex('chat_rooms_direct_pair_key_unique_idx')
      .on(table.directPairKey)
      .where(sql`${table.directPairKey} IS NOT NULL`),
    index('chat_rooms_type_idx').on(table.roomType),
  ]
);

// 10b. Chat Room Members Table (Normalized participants for direct & group conversations)
export const chatRoomMembers = pgTable(
  'chat_room_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => chatRooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    memberRole: varchar('member_role', { length: 20 }).default('member').notNull(), // 'owner' | 'member'
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('chat_room_members_room_user_unique_idx').on(table.roomId, table.userId),
    index('chat_room_members_user_active_idx').on(table.userId, table.isActive),
    index('chat_room_members_room_active_idx').on(table.roomId, table.isActive),
  ]
);

// 11. Chat Messages Table
export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => chatRooms.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text('message').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('chat_messages_room_created_idx').on(table.roomId, table.createdAt),
    index('chat_messages_sender_id_idx').on(table.senderId),
    index('chat_messages_created_at_idx').on(table.createdAt),
  ]
);

// 12. Chat Read States Table (Per-user per-room last read cursor)
export const chatReadStates = pgTable(
  'chat_read_states',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roomId: uuid('room_id')
      .notNull()
      .references(() => chatRooms.id, { onDelete: 'cascade' }),
    lastReadMessageId: uuid('last_read_message_id').references(() => chatMessages.id, {
      onDelete: 'set null',
    }),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('chat_read_states_user_room_unique_idx').on(table.userId, table.roomId),
  ]
);

// 13. Chat Settings Table (Single global Admin-controlled configuration)
export const chatSettings = pgTable('chat_settings', {
  id: uuid('id').primaryKey().defaultRandom(),
  autoDeleteEnabled: boolean('auto_delete_enabled').default(false).notNull(),
  retentionDays: integer('retention_days').default(7).notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 14. Chat Deletion Audits Table (Records Admin bulk deletions without message content)
export const chatDeletionAudits = pgTable(
  'chat_deletion_audits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    roomId: uuid('room_id')
      .notNull()
      .references(() => chatRooms.id, { onDelete: 'cascade' }),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    deletedMessageCount: integer('deleted_message_count').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('chat_deletion_audits_room_idx').on(table.roomId),
    index('chat_deletion_audits_deleted_at_idx').on(table.deletedAt),
  ]
);

// Drizzle Relations
export const usersRelations = relations(users, ({ many }) => ({
  userDepartments: many(userDepartments),
  createdProjects: many(projects),
  activities: many(dailyActivities),
  projectAssignments: many(projectAssignments),
  schedulerTasks: many(schedulerTasks),
  createdBdaCustomers: many(bdaCustomers, { relationName: 'bdaCustomerCreator' }),
  updatedBdaCustomers: many(bdaCustomers, { relationName: 'bdaCustomerUpdater' }),
  chatMessages: many(chatMessages),
  chatReadStates: many(chatReadStates),
  chatDeletionAudits: many(chatDeletionAudits),
}));

export const departmentsRelations = relations(departments, ({ one, many }) => ({
  userDepartments: many(userDepartments),
  projects: many(projects),
  activities: many(dailyActivities),
  chatRoom: one(chatRooms, {
    fields: [departments.id],
    references: [chatRooms.departmentId],
  }),
}));

export const userDepartmentsRelations = relations(userDepartments, ({ one }) => ({
  user: one(users, {
    fields: [userDepartments.userId],
    references: [users.id],
  }),
  department: one(departments, {
    fields: [userDepartments.departmentId],
    references: [departments.id],
  }),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  department: one(departments, {
    fields: [projects.departmentId],
    references: [departments.id],
  }),
  creator: one(users, {
    fields: [projects.createdBy],
    references: [users.id],
  }),
  activities: many(dailyActivities),
  digitalMarketingMonths: many(digitalMarketingMonths),
  assignments: many(projectAssignments),
  bdaCustomers: many(bdaCustomers),
}));

export const projectAssignmentsRelations = relations(projectAssignments, ({ one }) => ({
  project: one(projects, {
    fields: [projectAssignments.projectId],
    references: [projects.id],
  }),
  user: one(users, {
    fields: [projectAssignments.userId],
    references: [users.id],
  }),
  assigner: one(users, {
    fields: [projectAssignments.assignedBy],
    references: [users.id],
  }),
}));

export const dailyActivitiesRelations = relations(dailyActivities, ({ one }) => ({
  employee: one(users, {
    fields: [dailyActivities.employeeId],
    references: [users.id],
  }),
  department: one(departments, {
    fields: [dailyActivities.departmentId],
    references: [departments.id],
  }),
  project: one(projects, {
    fields: [dailyActivities.projectId],
    references: [projects.id],
  }),
}));

export const digitalMarketingMonthsRelations = relations(digitalMarketingMonths, ({ one, many }) => ({
  project: one(projects, {
    fields: [digitalMarketingMonths.projectId],
    references: [projects.id],
  }),
  creator: one(users, {
    fields: [digitalMarketingMonths.createdBy],
    references: [users.id],
  }),
  entries: many(digitalMarketingEntries),
}));

export const digitalMarketingEntriesRelations = relations(digitalMarketingEntries, ({ one }) => ({
  monthlyRecord: one(digitalMarketingMonths, {
    fields: [digitalMarketingEntries.monthlyRecordId],
    references: [digitalMarketingMonths.id],
  }),
}));

export const schedulerTasksRelations = relations(schedulerTasks, ({ one }) => ({
  creator: one(users, {
    fields: [schedulerTasks.createdBy],
    references: [users.id],
  }),
}));

export const bdaCustomersRelations = relations(bdaCustomers, ({ one, many }) => ({
  project: one(projects, {
    fields: [bdaCustomers.projectId],
    references: [projects.id],
  }),
  creator: one(users, {
    fields: [bdaCustomers.createdBy],
    references: [users.id],
    relationName: 'bdaCustomerCreator',
  }),
  updater: one(users, {
    fields: [bdaCustomers.updatedBy],
    references: [users.id],
    relationName: 'bdaCustomerUpdater',
  }),
  followups: many(bdaCustomerFollowups),
}));

export const bdaCustomerFollowupsRelations = relations(bdaCustomerFollowups, ({ one }) => ({
  customer: one(bdaCustomers, {
    fields: [bdaCustomerFollowups.customerId],
    references: [bdaCustomers.id],
  }),
  author: one(users, {
    fields: [bdaCustomerFollowups.authorId],
    references: [users.id],
  }),
}));

export const chatRoomsRelations = relations(chatRooms, ({ one, many }) => ({
  department: one(departments, {
    fields: [chatRooms.departmentId],
    references: [departments.id],
  }),
  creator: one(users, {
    fields: [chatRooms.createdBy],
    references: [users.id],
  }),
  members: many(chatRoomMembers),
  messages: many(chatMessages),
  readStates: many(chatReadStates),
  deletionAudits: many(chatDeletionAudits),
}));

export const chatRoomMembersRelations = relations(chatRoomMembers, ({ one }) => ({
  room: one(chatRooms, {
    fields: [chatRoomMembers.roomId],
    references: [chatRooms.id],
  }),
  user: one(users, {
    fields: [chatRoomMembers.userId],
    references: [users.id],
  }),
}));

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  room: one(chatRooms, {
    fields: [chatMessages.roomId],
    references: [chatRooms.id],
  }),
  sender: one(users, {
    fields: [chatMessages.senderId],
    references: [users.id],
  }),
}));

export const chatReadStatesRelations = relations(chatReadStates, ({ one }) => ({
  user: one(users, {
    fields: [chatReadStates.userId],
    references: [users.id],
  }),
  room: one(chatRooms, {
    fields: [chatReadStates.roomId],
    references: [chatRooms.id],
  }),
}));

export const chatSettingsRelations = relations(chatSettings, ({ one }) => ({
  updater: one(users, {
    fields: [chatSettings.updatedBy],
    references: [users.id],
  }),
}));

export const chatDeletionAuditsRelations = relations(chatDeletionAudits, ({ one }) => ({
  adminUser: one(users, {
    fields: [chatDeletionAudits.adminUserId],
    references: [users.id],
  }),
  room: one(chatRooms, {
    fields: [chatDeletionAudits.roomId],
    references: [chatRooms.id],
  }),
}));

// 19. Leave Requests Table
export const leaveRequests = pgTable(
  'leave_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    startDate: date('start_date').notNull(), // YYYY-MM-DD
    endDate: date('end_date').notNull(), // YYYY-MM-DD
    note: text('note').notNull(),
    status: leaveStatusEnum('status').default('pending').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    decisionAt: timestamp('decision_at', { withTimezone: true }),
  },
  (table) => [
    index('leave_requests_employee_idx').on(table.employeeId),
    index('leave_requests_status_idx').on(table.status),
    index('leave_requests_dates_idx').on(table.startDate, table.endDate),
  ]
);

export const leaveRequestsRelations = relations(leaveRequests, ({ one }) => ({
  employee: one(users, {
    fields: [leaveRequests.employeeId],
    references: [users.id],
  }),
}));

export const departmentEmployeePermissionsRelations = relations(
  departmentEmployeePermissions,
  ({ one }) => ({
    user: one(users, {
      fields: [departmentEmployeePermissions.userId],
      references: [users.id],
    }),
    department: one(departments, {
      fields: [departmentEmployeePermissions.departmentId],
      references: [departments.id],
    }),
  })
);

// ─── ADMIN PAYMENTS & MONTHLY FINANCIAL MANAGEMENT TABLES ───

// 20a. Payment Clients (Independent financial client master records)
export const paymentClients = pgTable(
  'payment_clients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    defaultMonthlyPayment: numeric('default_monthly_payment', { precision: 14, scale: 2 })
      .default('0.00')
      .notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('payment_clients_active_idx').on(table.isActive),
    index('payment_clients_name_idx').on(table.name),
  ]
);

// 20b. Payment Employees (Financial-only manually added employees — NO login/account/role)
export const paymentEmployees = pgTable(
  'payment_employees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    defaultMonthlySalary: numeric('default_monthly_salary', { precision: 14, scale: 2 })
      .default('0.00')
      .notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('payment_employees_active_idx').on(table.isActive),
  ]
);

// 20c. Payment Employee Defaults (Default salary config for registered WorkTrack users)
export const paymentEmployeeDefaults = pgTable(
  'payment_employee_defaults',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    defaultMonthlySalary: numeric('default_monthly_salary', { precision: 14, scale: 2 })
      .default('0.00')
      .notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('payment_emp_defaults_user_unique_idx').on(table.userId),
  ]
);

// 20d. Monthly Client Payments (Independent monthly records preserving history)
export const monthlyClientPayments = pgTable(
  'monthly_client_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => paymentClients.id, { onDelete: 'restrict' }),
    clientNameSnapshot: varchar('client_name_snapshot', { length: 255 }).notNull(),
    year: integer('year').notNull(),
    month: integer('month').notNull(), // 1 - 12
    monthlyPayment: numeric('monthly_payment', { precision: 14, scale: 2 })
      .default('0.00')
      .notNull(),
    pendingAmount: numeric('pending_amount', { precision: 14, scale: 2 })
      .default('0.00')
      .notNull(),
    paidAmount: numeric('paid_amount', { precision: 14, scale: 2 })
      .default('0.00')
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('monthly_client_payments_unique_idx').on(table.clientId, table.year, table.month),
    index('monthly_client_payments_period_idx').on(table.year, table.month),
  ]
);

// 20e. Monthly Employee Salaries (Supports registered & manual employees with DB-level exclusivity & uniqueness)
export const monthlyEmployeeSalaries = pgTable(
  'monthly_employee_salaries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    registeredEmployeeId: uuid('registered_employee_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    manualEmployeeId: uuid('manual_employee_id').references(() => paymentEmployees.id, {
      onDelete: 'restrict',
    }),
    employeeNameSnapshot: varchar('employee_name_snapshot', { length: 255 }).notNull(),
    employeeType: varchar('employee_type', { length: 20 }).notNull(), // 'registered' | 'manual'
    year: integer('year').notNull(),
    month: integer('month').notNull(), // 1 - 12
    salaryAmount: numeric('salary_amount', { precision: 14, scale: 2 })
      .default('0.00')
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('monthly_emp_sal_reg_unique_idx')
      .on(table.registeredEmployeeId, table.year, table.month)
      .where(sql`${table.registeredEmployeeId} IS NOT NULL`),
    uniqueIndex('monthly_emp_sal_man_unique_idx')
      .on(table.manualEmployeeId, table.year, table.month)
      .where(sql`${table.manualEmployeeId} IS NOT NULL`),
    check(
      'monthly_emp_sal_exactly_one_emp_chk',
      sql`(${table.registeredEmployeeId} IS NOT NULL AND ${table.manualEmployeeId} IS NULL) OR (${table.registeredEmployeeId} IS NULL AND ${table.manualEmployeeId} IS NOT NULL)`
    ),
    index('monthly_emp_sal_period_idx').on(table.year, table.month),
  ]
);

// 20f. Payment Expense Categories (Master expense categories)
export const paymentExpenseCategories = pgTable(
  'payment_expense_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    normalizedName: varchar('normalized_name', { length: 255 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('payment_expense_categories_norm_name_unique_idx').on(table.normalizedName),
    index('payment_expense_categories_active_idx').on(table.isActive),
  ]
);

// 20g. Monthly Expenses (Independent monthly expense amounts preserving history)
export const monthlyExpenses = pgTable(
  'monthly_expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    expenseCategoryId: uuid('expense_category_id')
      .notNull()
      .references(() => paymentExpenseCategories.id, { onDelete: 'restrict' }),
    expenseNameSnapshot: varchar('expense_name_snapshot', { length: 255 }).notNull(),
    year: integer('year').notNull(),
    month: integer('month').notNull(), // 1 - 12
    amount: numeric('amount', { precision: 14, scale: 2 }).default('0.00').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('monthly_expenses_unique_idx').on(table.expenseCategoryId, table.year, table.month),
    index('monthly_expenses_period_idx').on(table.year, table.month),
  ]
);

export const paymentClientsRelations = relations(paymentClients, ({ many }) => ({
  monthlyPayments: many(monthlyClientPayments),
}));

export const paymentEmployeesRelations = relations(paymentEmployees, ({ many }) => ({
  monthlySalaries: many(monthlyEmployeeSalaries),
}));

export const paymentEmployeeDefaultsRelations = relations(paymentEmployeeDefaults, ({ one }) => ({
  user: one(users, {
    fields: [paymentEmployeeDefaults.userId],
    references: [users.id],
  }),
}));

export const monthlyClientPaymentsRelations = relations(monthlyClientPayments, ({ one }) => ({
  client: one(paymentClients, {
    fields: [monthlyClientPayments.clientId],
    references: [paymentClients.id],
  }),
}));

export const monthlyEmployeeSalariesRelations = relations(monthlyEmployeeSalaries, ({ one }) => ({
  registeredEmployee: one(users, {
    fields: [monthlyEmployeeSalaries.registeredEmployeeId],
    references: [users.id],
  }),
  manualEmployee: one(paymentEmployees, {
    fields: [monthlyEmployeeSalaries.manualEmployeeId],
    references: [paymentEmployees.id],
  }),
}));

export const paymentExpenseCategoriesRelations = relations(
  paymentExpenseCategories,
  ({ many }) => ({
    monthlyExpenses: many(monthlyExpenses),
  })
);

export const monthlyExpensesRelations = relations(monthlyExpenses, ({ one }) => ({
  category: one(paymentExpenseCategories, {
    fields: [monthlyExpenses.expenseCategoryId],
    references: [paymentExpenseCategories.id],
  }),
}));

// Types
export type User = InferSelectModel<typeof users>;
export type NewUser = InferInsertModel<typeof users>;

export type Department = InferSelectModel<typeof departments>;
export type NewDepartment = InferInsertModel<typeof departments>;

export type UserDepartment = InferSelectModel<typeof userDepartments>;
export type NewUserDepartment = InferInsertModel<typeof userDepartments>;

export type Project = InferSelectModel<typeof projects>;
export type NewProject = InferInsertModel<typeof projects>;

export type ProjectAssignment = InferSelectModel<typeof projectAssignments>;
export type NewProjectAssignment = InferInsertModel<typeof projectAssignments>;

export type DailyActivity = InferSelectModel<typeof dailyActivities>;
export type NewDailyActivity = InferInsertModel<typeof dailyActivities>;

export type DigitalMarketingMonth = InferSelectModel<typeof digitalMarketingMonths>;
export type NewDigitalMarketingMonth = InferInsertModel<typeof digitalMarketingMonths>;

export type DigitalMarketingEntry = InferSelectModel<typeof digitalMarketingEntries>;
export type NewDigitalMarketingEntry = InferInsertModel<typeof digitalMarketingEntries>;

export type SchedulerTask = InferSelectModel<typeof schedulerTasks>;
export type NewSchedulerTask = InferInsertModel<typeof schedulerTasks>;

export type BdaCustomer = InferSelectModel<typeof bdaCustomers>;
export type NewBdaCustomer = InferInsertModel<typeof bdaCustomers>;

export type BdaUploadBatch = InferSelectModel<typeof bdaUploadBatches>;
export type NewBdaUploadBatch = InferInsertModel<typeof bdaUploadBatches>;

export type BdaAssignmentConfig = InferSelectModel<typeof bdaAssignmentConfigs>;
export type NewBdaAssignmentConfig = InferInsertModel<typeof bdaAssignmentConfigs>;

export type BdaAssignmentHistoryRecord = InferSelectModel<typeof bdaAssignmentHistory>;
export type NewBdaAssignmentHistoryRecord = InferInsertModel<typeof bdaAssignmentHistory>;

export type BdaCustomerFollowup = InferSelectModel<typeof bdaCustomerFollowups>;
export type NewBdaCustomerFollowup = InferInsertModel<typeof bdaCustomerFollowups>;

export type BdaMeeting = InferSelectModel<typeof bdaMeetings>;
export type NewBdaMeeting = InferInsertModel<typeof bdaMeetings>;

export type ChatRoom = InferSelectModel<typeof chatRooms>;
export type NewChatRoom = InferInsertModel<typeof chatRooms>;

export type ChatRoomMember = InferSelectModel<typeof chatRoomMembers>;
export type NewChatRoomMember = InferInsertModel<typeof chatRoomMembers>;

export type ChatMessage = InferSelectModel<typeof chatMessages>;
export type NewChatMessage = InferInsertModel<typeof chatMessages>;

export type ChatReadState = InferSelectModel<typeof chatReadStates>;
export type NewChatReadState = InferInsertModel<typeof chatReadStates>;

export type LeaveRequest = InferSelectModel<typeof leaveRequests>;
export type NewLeaveRequest = InferInsertModel<typeof leaveRequests>;

export type DepartmentEmployeePermission = InferSelectModel<typeof departmentEmployeePermissions>;
export type NewDepartmentEmployeePermission = InferInsertModel<typeof departmentEmployeePermissions>;

export type ChatSetting = InferSelectModel<typeof chatSettings>;
export type NewChatSetting = InferInsertModel<typeof chatSettings>;

export type ChatDeletionAudit = InferSelectModel<typeof chatDeletionAudits>;
export type NewChatDeletionAudit = InferInsertModel<typeof chatDeletionAudits>;

export type PaymentClient = InferSelectModel<typeof paymentClients>;
export type NewPaymentClient = InferInsertModel<typeof paymentClients>;

export type PaymentEmployee = InferSelectModel<typeof paymentEmployees>;
export type NewPaymentEmployee = InferInsertModel<typeof paymentEmployees>;

export type PaymentEmployeeDefault = InferSelectModel<typeof paymentEmployeeDefaults>;
export type NewPaymentEmployeeDefault = InferInsertModel<typeof paymentEmployeeDefaults>;

export type MonthlyClientPayment = InferSelectModel<typeof monthlyClientPayments>;
export type NewMonthlyClientPayment = InferInsertModel<typeof monthlyClientPayments>;

export type MonthlyEmployeeSalary = InferSelectModel<typeof monthlyEmployeeSalaries>;
export type NewMonthlyEmployeeSalary = InferInsertModel<typeof monthlyEmployeeSalaries>;

export type PaymentExpenseCategory = InferSelectModel<typeof paymentExpenseCategories>;
export type NewPaymentExpenseCategory = InferInsertModel<typeof paymentExpenseCategories>;

export type MonthlyExpense = InferSelectModel<typeof monthlyExpenses>;
export type NewMonthlyExpense = InferInsertModel<typeof monthlyExpenses>;


