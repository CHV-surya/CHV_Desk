import crypto from 'node:crypto';
import { db, sql as neonSql } from '../../db/index.js';
import { hashPassword } from '../../utils/password.js';
import {
  bdaCustomers,
  bdaUploadBatches,
  bdaAssignmentConfigs,
  bdaAssignmentHistory,
  bdaCustomerFollowups,
  projects,
  departments,
  users,
  userDepartments,
  type BdaCustomer,
} from '../../db/schema.js';
import { eq, and, or, isNull, sql, desc, asc, inArray, ilike } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import {
  BDA_STATUSES,
  type BdaStatus,
  normalizePhone,
  normalizeName,
  sha256Hex,
  evaluateDuplicate,
  computeRoundRobinDistribution,
  parseBdaExcelWorkbook,
  isValidDateYYYYMMDD,
  type DuplicateCandidate,
  type DuplicateMatchInfo,
  type RotationEmployee,
} from './bda.helpers.js';
import { BDA_PERMISSIONS } from '../department-access/permission.catalog.js';
import {
  resolveUserBdaAccess,
  type EffectiveDepartmentAccess,
} from '../department-access/department-access.service.js';

export { BDA_STATUSES, type BdaStatus };

export const BDA_DEPARTMENT_SLUG = 'bda';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ─── DEPARTMENT & PERMISSION HELPERS ───

async function getBdaDepartmentId(): Promise<string> {
  const [bdaDept] = await db
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.slug, BDA_DEPARTMENT_SLUG))
    .limit(1);

  if (!bdaDept) {
    throw { status: 404, message: 'BDA department not found' };
  }
  return bdaDept.id;
}

/**
 * Enforces access to BDA Customer Lead-Management APIs.
 * - Admin: EXPLICITLY DENIED (403) — Admin has Meeting Schedule access only.
 * - Manager / Employee: Must be assigned to the BDA department.
 */
export async function assertBdaLeadAccess(userId: string, userRole: string): Promise<string> {
  if (userRole === 'admin') {
    throw {
      status: 403,
      message:
        'Forbidden: Admin users have access to the BDA Meeting Schedule only and cannot access BDA customer lead-management.',
    };
  }

  const bdaDeptId = await getBdaDepartmentId();

  const [assigned] = await db
    .select({ id: userDepartments.id })
    .from(userDepartments)
    .where(
      and(
        eq(userDepartments.userId, userId),
        eq(userDepartments.departmentId, bdaDeptId)
      )
    )
    .limit(1);

  if (!assigned) {
    throw {
      status: 403,
      message: 'Forbidden: You do not have access to the BDA department workspace',
    };
  }

  return bdaDeptId;
}

/**
 * Resolves and enforces a specific BDA department-scoped permission on the backend.
 * Always rejects Admin (meeting-only for lead data) and non-BDA users.
 */
async function assertBdaPermission(
  userId: string,
  userRole: string,
  permissionKey?: string,
  deniedMessage?: string
): Promise<{ bdaDeptId: string; access: EffectiveDepartmentAccess }> {
  const bdaDeptId = await assertBdaLeadAccess(userId, userRole);
  const access = await resolveUserBdaAccess(
    userId,
    userRole as 'admin' | 'manager' | 'employee'
  );

  if (!access || !access.isMember) {
    throw {
      status: 403,
      message: 'Forbidden: You do not have access to the BDA department workspace',
    };
  }

  if (permissionKey && !access.permissions[permissionKey]) {
    throw {
      status: 403,
      message:
        deniedMessage ||
        'Forbidden: You do not have the required BDA permission for this action.',
    };
  }

  return { bdaDeptId, access };
}

/**
 * Enforces BDA Manager privileges (Global BDA Manager or promoted BDA Department Manager
 * with the required delegated permission).
 */
export async function assertBdaManagerAccess(
  userId: string,
  userRole: string,
  requiredPermissionKey?: string
): Promise<string> {
  const { bdaDeptId, access } = await assertBdaPermission(
    userId,
    userRole,
    requiredPermissionKey,
    'Forbidden: BDA Manager privileges or delegated permission are required for this action'
  );
  if (!requiredPermissionKey && !access.isDepartmentManager) {
    throw {
      status: 403,
      message: 'Forbidden: BDA Manager privileges are required for this action',
    };
  }
  return bdaDeptId;
}

/**
 * Enforces BDA Access Management privileges:
 * - Admin: ALLOWED (can add/remove BDA employee access without accessing customer leads)
 * - Global BDA Manager or delegated BDA member with `bda.access.manage`: ALLOWED
 * - Regular BDA employees without `bda.access.manage` & non-BDA managers: DENIED (403)
 */
export async function assertBdaAccessManagementPermission(
  userId: string,
  userRole: string
): Promise<string> {
  if (userRole === 'admin') {
    return getBdaDepartmentId();
  }
  const { bdaDeptId } = await assertBdaPermission(
    userId,
    userRole,
    BDA_PERMISSIONS.ACCESS_MANAGE,
    'Forbidden: You do not have permission to manage BDA team access.'
  );
  return bdaDeptId;
}

interface BdaMemberRecord {
  id: string;
  fullName: string;
  username: string;
  role: 'admin' | 'manager' | 'employee';
  isActive: boolean;
}

/**
 * Dynamically fetches all active non-admin members belonging to the BDA department.
 */
async function getActiveBdaMembers(): Promise<BdaMemberRecord[]> {
  const bdaDeptId = await getBdaDepartmentId();

  const members = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      username: users.username,
      role: users.role,
      isActive: users.isActive,
    })
    .from(userDepartments)
    .innerJoin(users, eq(userDepartments.userId, users.id))
    .where(
      and(
        eq(userDepartments.departmentId, bdaDeptId),
        eq(users.isActive, true)
      )
    )
    .orderBy(asc(users.fullName));

  // Exclude Admin accounts from BDA lead rotation & uploaders
  return members.filter((m) => m.role !== 'admin');
}

/**
 * Determines default rotation order & Excel upload permission dynamically by matching
 * registered BDA employee accounts (never hardcoding user IDs).
 * Default rotation: 1. Ashwini/Aswini, 2. Mahalakshmi, 3. Navya, 4. Vilmugre.
 * Default uploaders: Sanjay (and BDA managers) + Naveen.
 */
function inferDefaultMemberConfig(member: BdaMemberRecord, fallbackIdx: number): {
  isInRotation: boolean;
  rotationOrder: number;
  canUploadExcel: boolean;
} {
  const normFull = normalizeName(member.fullName);
  const normUser = normalizeName(member.username);
  const matches = (tokens: string[]) =>
    tokens.some((t) => normFull.includes(t) || normUser.includes(t));

  let isInRotation = false;
  let rotationOrder = 100 + fallbackIdx;

  if (matches(['ashwini', 'aswini'])) {
    isInRotation = true;
    rotationOrder = 1;
  } else if (matches(['mahalakshmi'])) {
    isInRotation = true;
    rotationOrder = 2;
  } else if (matches(['navya'])) {
    isInRotation = true;
    rotationOrder = 3;
  } else if (matches(['vilmugre'])) {
    isInRotation = true;
    rotationOrder = 4;
  }

  const canUploadExcel =
    member.role === 'manager' || matches(['sanjay', 'sanju', 'naveen']);

  return { isInRotation, rotationOrder, canUploadExcel };
}

/**
 * Ensures every active non-admin BDA member has a persisted config row.
 */
async function ensureBdaMemberConfigs(members: BdaMemberRecord[]) {
  if (members.length === 0) return new Map<string, typeof bdaAssignmentConfigs.$inferSelect>();

  const memberIds = members.map((m) => m.id);
  const existing = await db
    .select()
    .from(bdaAssignmentConfigs)
    .where(inArray(bdaAssignmentConfigs.userId, memberIds));

  const existingMap = new Map(existing.map((c) => [c.userId, c]));
  const missing = members.filter((m) => !existingMap.has(m.id));

  if (missing.length > 0) {
    const toInsert = missing.map((m, idx) => {
      const defaults = inferDefaultMemberConfig(m, idx);
      return {
        userId: m.id,
        isInRotation: defaults.isInRotation,
        rotationOrder: defaults.rotationOrder,
        canUploadExcel: defaults.canUploadExcel,
      };
    });

    await db
      .insert(bdaAssignmentConfigs)
      .values(toInsert)
      .onConflictDoNothing({ target: bdaAssignmentConfigs.userId });

    const refreshed = await db
      .select()
      .from(bdaAssignmentConfigs)
      .where(inArray(bdaAssignmentConfigs.userId, memberIds));

    return new Map(refreshed.map((c) => [c.userId, c]));
  }

  return existingMap;
}

/**
 * Returns the active ordered round-robin rotation employees dynamically from DB.
 */
async function getActiveRotationEmployees(): Promise<RotationEmployee[]> {
  const members = await getActiveBdaMembers();
  const configMap = await ensureBdaMemberConfigs(members);

  const inRotation: RotationEmployee[] = [];
  for (const m of members) {
    const cfg = configMap.get(m.id);
    if (cfg && cfg.isInRotation) {
      inRotation.push({
        userId: m.id,
        fullName: m.fullName,
        username: m.username,
        role: m.role,
        rotationOrder: cfg.rotationOrder,
      });
    }
  }

  inRotation.sort((a, b) => {
    if (a.rotationOrder !== b.rotationOrder) return a.rotationOrder - b.rotationOrder;
    return a.fullName.localeCompare(b.fullName);
  });

  return inRotation;
}

/**
 * Determines the starting index for the next round-robin batch so consecutive uploads
 * stay evenly balanced across the rotation. Starts at 0 when no prior batch exists.
 */
async function getNextRoundRobinStartIndex(rotation: RotationEmployee[]): Promise<number> {
  if (rotation.length === 0) return 0;

  const [lastAssignment] = await db
    .select({ newAssigneeId: bdaAssignmentHistory.newAssigneeId })
    .from(bdaAssignmentHistory)
    .where(eq(bdaAssignmentHistory.assignmentType, 'round_robin'))
    .orderBy(desc(bdaAssignmentHistory.assignedAt), desc(bdaAssignmentHistory.id))
    .limit(1);

  if (!lastAssignment?.newAssigneeId) {
    return 0;
  }

  const lastIdx = rotation.findIndex((r) => r.userId === lastAssignment.newAssigneeId);
  if (lastIdx === -1) return 0;
  return (lastIdx + 1) % rotation.length;
}

/**
 * Checks whether a BDA member is authorized to upload Excel files.
 * Honors explicit department_employee_permissions (with legacy bda_assignment_configs fallback).
 */
export async function assertBdaUploadAccess(userId: string, userRole: string): Promise<void> {
  const members = await getActiveBdaMembers();
  await ensureBdaMemberConfigs(members);

  await assertBdaPermission(
    userId,
    userRole,
    BDA_PERMISSIONS.EXCEL_IMPORT,
    'Forbidden: You are not authorized to upload customer Excel files. Contact the BDA Manager.'
  );
}

/**
 * Returns capability flags for the current authenticated user in the BDA workspace.
 */
export async function getBdaPermissions(userId: string, userRole: string) {
  if (userRole === 'admin') {
    const bdaDeptId = await getBdaDepartmentId().catch(() => null);
    return {
      canAccessEnquiries: false,
      canViewAllCustomers: false,
      canAddCustomers: false,
      canEditCustomers: false,
      canDeleteCustomers: false,
      canAccessMeetings: true,
      canCreateMeetings: true,
      canManageMeetings: false,
      canUploadExcel: false,
      canExportExcel: false,
      canReviewDuplicates: false,
      canManageConfig: false,
      canManageAccess: true,
      canAssignCustomers: false,
      canReassignCustomers: false,
      isBdaManager: false,
      isAdminMeetingOnly: true,
      departmentRole: 'employee' as const,
      bdaDepartmentId: bdaDeptId,
      effectivePermissions: {} as Record<string, boolean>,
    };
  }

  // Must be in BDA department
  const bdaDeptId = await assertBdaLeadAccess(userId, userRole);

  // Ensure legacy BDA member configs are initialized (preserves Naveen's default upload flag)
  const members = await getActiveBdaMembers();
  await ensureBdaMemberConfigs(members);

  const access = await resolveUserBdaAccess(
    userId,
    userRole as 'admin' | 'manager' | 'employee'
  );
  const p = access?.permissions ?? {};

  const canViewAllCustomers = Boolean(p[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL]);
  const canAddCustomers = Boolean(p[BDA_PERMISSIONS.CUSTOMERS_ADD]);
  const canEditCustomers = Boolean(p[BDA_PERMISSIONS.CUSTOMERS_EDIT]);
  const canDeleteCustomers = Boolean(p[BDA_PERMISSIONS.CUSTOMERS_DELETE]);
  const canUploadExcel = Boolean(p[BDA_PERMISSIONS.EXCEL_IMPORT]);
  const canExportExcel = Boolean(p[BDA_PERMISSIONS.EXCEL_EXPORT]);
  const canReviewDuplicates = Boolean(p[BDA_PERMISSIONS.DUPLICATES_REVIEW]);
  const canReassignCustomers = Boolean(p[BDA_PERMISSIONS.ASSIGNMENTS_MANAGE]);
  const canManageConfig = Boolean(p[BDA_PERMISSIONS.ROTATION_CONFIGURE]);
  const canManageAccess = Boolean(p[BDA_PERMISSIONS.ACCESS_MANAGE]);
  const canAccessMeetings = Boolean(p[BDA_PERMISSIONS.MEETINGS_VIEW]);
  const canCreateMeetings = Boolean(p[BDA_PERMISSIONS.MEETINGS_CREATE]);
  const canManageMeetings = Boolean(p[BDA_PERMISSIONS.MEETINGS_MANAGE]);

  return {
    canAccessEnquiries: true,
    canViewAllCustomers,
    canAddCustomers,
    canEditCustomers,
    canDeleteCustomers,
    canAccessMeetings,
    canCreateMeetings,
    canManageMeetings,
    canUploadExcel,
    canExportExcel,
    canReviewDuplicates,
    canManageConfig,
    canManageAccess,
    canAssignCustomers: canReassignCustomers || canUploadExcel,
    canReassignCustomers,
    isBdaManager: Boolean(access?.isDepartmentManager),
    isAdminMeetingOnly: false,
    departmentRole: access?.departmentRole ?? 'employee',
    bdaDepartmentId: bdaDeptId,
    effectivePermissions: p,
  };
}

/**
 * Visibility filter for BDA customer records:
 * - Users with `bda.customers.view_all` (Sanjay, Navya, or delegated employee/dept-manager): sees ALL BDA customer records.
 * - Other BDA Employees (e.g. Aswini, Mahalakshmi, Vilmugre, Naveen): sees ONLY records assigned to them
 *   (or legacy unassigned records they created themselves).
 */
function buildCustomerVisibilityCondition(userId: string, canViewAll: boolean) {
  if (canViewAll) {
    return undefined;
  }
  return or(
    eq(bdaCustomers.assignedTo, userId),
    and(isNull(bdaCustomers.assignedTo), eq(bdaCustomers.createdBy, userId))
  );
}

/**
 * Checks whether a BDA user can view/edit a specific customer record.
 */
export function canUserAccessCustomerRecord(
  user: { id: string; role: string; canViewAll?: boolean },
  customer: { assignedTo: string | null; createdBy: string }
): boolean {
  if (user.role === 'admin') return false;
  if (user.role === 'manager' || user.canViewAll) return true;
  if (customer.assignedTo) {
    return customer.assignedTo === user.id;
  }
  return customer.createdBy === user.id;
}

/**
 * Checks whether a BDA user can edit core customer information fields.
 * Allowed for BDA Managers (global or department-scoped) and users with `bda.customers.edit`
 * who also have access to the specific customer record.
 */
export function canUserEditCustomerInfo(
  user: { id: string; role: string },
  access: EffectiveDepartmentAccess,
  customer: { assignedTo: string | null; createdBy: string }
): boolean {
  if (user.role === 'admin') return false;
  const hasEditCapability =
    access.isDepartmentManager || Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_EDIT]);
  if (!hasEditCapability) return false;
  return canUserAccessCustomerRecord(
    {
      id: user.id,
      role: user.role,
      canViewAll:
        access.isDepartmentManager || Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL]),
    },
    customer
  );
}

/**
 * Checks whether a BDA user can add follow-up updates or progress notes for a customer.
 * - BDA Managers retain full management permissions.
 * - Regular employees MUST be assigned to this specific customer (or be the creator of a legacy unassigned record).
 * - Unassigned employees cannot add or modify follow-ups on another employee's customer, even if they have read-all access.
 */
export function canUserAddFollowUp(
  user: { id: string; role: string },
  access: EffectiveDepartmentAccess,
  customer: { assignedTo: string | null; createdBy: string }
): boolean {
  if (user.role === 'admin') return false;
  if (access.isDepartmentManager) return true;
  if (customer.assignedTo) {
    return customer.assignedTo === user.id;
  }
  return customer.createdBy === user.id;
}

// ─── SUMMARY & PROJECTS ───

export async function getBdaSummary(userId: string, userRole: string) {
  const { access } = await assertBdaPermission(userId, userRole);

  const visibilityCondition = buildCustomerVisibilityCondition(
    userId,
    Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL])
  );

  const [row] = await db
    .select({
      total: sql<number>`count(*)`,
      newCount: sql<number>`count(*) filter (where ${bdaCustomers.followUpStatus} = 'New')`,
      pendingCount: sql<number>`count(*) filter (where ${bdaCustomers.followUpStatus} in ('Pending', 'Call Back Requested'))`,
      interestedCount: sql<number>`count(*) filter (where ${bdaCustomers.followUpStatus} = 'Interested')`,
      quotationSentCount: sql<number>`count(*) filter (where ${bdaCustomers.followUpStatus} = 'Quotation Sent')`,
      convertedCount: sql<number>`count(*) filter (where ${bdaCustomers.followUpStatus} = 'Converted')`,
      notInterestedCount: sql<number>`count(*) filter (where ${bdaCustomers.followUpStatus} = 'Not Interested')`,
      inDiscussionCount: sql<number>`count(*) filter (where ${bdaCustomers.followUpStatus} = 'In Discussion')`,
    })
    .from(bdaCustomers)
    .where(visibilityCondition);

  return {
    total: Number(row?.total || 0),
    newEnquiries: Number(row?.newCount || 0),
    pendingFollowUps: Number(row?.pendingCount || 0),
    interested: Number(row?.interestedCount || 0),
    quotationsSent: Number(row?.quotationSentCount || 0),
    converted: Number(row?.convertedCount || 0),
    notInterested: Number(row?.notInterestedCount || 0),
    inDiscussion: Number(row?.inDiscussionCount || 0),
  };
}

export async function searchProjects(userId: string, userRole: string, query?: string) {
  await assertBdaLeadAccess(userId, userRole);

  const conditions = [eq(projects.status, 'active')];
  if (query && query.trim()) {
    conditions.push(ilike(projects.name, `%${query.trim()}%`));
  }

  return db
    .select({
      id: projects.id,
      name: projects.name,
      status: projects.status,
      departmentId: projects.departmentId,
      departmentName: departments.name,
      departmentSlug: departments.slug,
    })
    .from(projects)
    .innerJoin(departments, eq(projects.departmentId, departments.id))
    .where(and(...conditions))
    .orderBy(asc(projects.name))
    .limit(50);
}

// ─── CUSTOMER LISTING & DETAILS ───

export interface ListCustomersParams {
  search?: string;
  status?: string;
  projectId?: string;
  departmentId?: string;
  leadSource?: string;
  assignedTo?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export async function listCustomers(
  userId: string,
  userRole: string,
  params: ListCustomersParams
) {
  const { access } = await assertBdaPermission(userId, userRole);

  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(params.limit) || 20));
  const offset = (page - 1) * limit;

  const conditions: any[] = [];

  const visibilityCondition = buildCustomerVisibilityCondition(
    userId,
    Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL])
  );
  if (visibilityCondition) {
    conditions.push(visibilityCondition);
  } else if (params.assignedTo && params.assignedTo !== 'all') {
    if (params.assignedTo === 'unassigned') {
      conditions.push(isNull(bdaCustomers.assignedTo));
    } else if (UUID_REGEX.test(params.assignedTo)) {
      conditions.push(eq(bdaCustomers.assignedTo, params.assignedTo));
    }
  }

  if (params.search && params.search.trim()) {
    const term = `%${params.search.trim()}%`;
    conditions.push(
      or(
        ilike(bdaCustomers.customerName, term),
        ilike(bdaCustomers.companyName, term),
        ilike(bdaCustomers.phoneNumber, term),
        ilike(bdaCustomers.email, term),
        ilike(bdaCustomers.requiredSoftware, term),
        ilike(projects.name, term)
      )
    );
  }

  if (params.status && params.status !== 'all') {
    conditions.push(eq(bdaCustomers.followUpStatus, params.status));
  }
  if (params.projectId && params.projectId !== 'all') {
    conditions.push(eq(bdaCustomers.projectId, params.projectId));
  }
  if (params.departmentId && params.departmentId !== 'all') {
    conditions.push(eq(projects.departmentId, params.departmentId));
  }
  if (params.leadSource && params.leadSource !== 'all') {
    conditions.push(eq(bdaCustomers.leadSource, params.leadSource));
  }
  if (params.startDate) {
    conditions.push(sql`${bdaCustomers.enquiryDate} >= ${params.startDate}`);
  }
  if (params.endDate) {
    conditions.push(sql`${bdaCustomers.enquiryDate} <= ${params.endDate}`);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const sortDirection = params.sortOrder === 'asc' ? asc : desc;
  let orderColumn: any = bdaCustomers.enquiryDate;
  if (params.sortBy === 'customerName') orderColumn = bdaCustomers.customerName;
  else if (params.sortBy === 'companyName') orderColumn = bdaCustomers.companyName;
  else if (params.sortBy === 'followUpStatus') orderColumn = bdaCustomers.followUpStatus;
  else if (params.sortBy === 'nextFollowUpDate') orderColumn = bdaCustomers.nextFollowUpDate;
  else if (params.sortBy === 'createdAt') orderColumn = bdaCustomers.createdAt;

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(bdaCustomers)
    .leftJoin(projects, eq(bdaCustomers.projectId, projects.id))
    .where(whereClause);

  const totalCount = Number(count || 0);

  const creatorUser = db
    .select({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .as('creatorUser');

  const updaterUser = db
    .select({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .as('updaterUser');

  const assigneeUser = db
    .select({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .as('assigneeUser');

  const items = await db
    .select({
      id: bdaCustomers.id,
      customerName: bdaCustomers.customerName,
      companyName: bdaCustomers.companyName,
      phoneNumber: bdaCustomers.phoneNumber,
      email: bdaCustomers.email,
      location: bdaCustomers.location,
      projectId: bdaCustomers.projectId,
      projectName: projects.name,
      projectDepartmentId: projects.departmentId,
      projectDepartmentName: departments.name,
      requiredSoftware: bdaCustomers.requiredSoftware,
      requirements: bdaCustomers.requirements,
      leadSource: bdaCustomers.leadSource,
      enquiryDate: bdaCustomers.enquiryDate,
      followUpStatus: bdaCustomers.followUpStatus,
      remarks: bdaCustomers.remarks,
      nextFollowUpDate: bdaCustomers.nextFollowUpDate,
      assignedTo: bdaCustomers.assignedTo,
      assignedToName: assigneeUser.fullName,
      assignedToUsername: assigneeUser.username,
      uploadBatchId: bdaCustomers.uploadBatchId,
      sourceType: bdaCustomers.sourceType,
      createdBy: bdaCustomers.createdBy,
      creatorName: creatorUser.fullName,
      creatorUsername: creatorUser.username,
      updatedBy: bdaCustomers.updatedBy,
      updaterName: updaterUser.fullName,
      updaterUsername: updaterUser.username,
      createdAt: bdaCustomers.createdAt,
      updatedAt: bdaCustomers.updatedAt,
    })
    .from(bdaCustomers)
    .leftJoin(projects, eq(bdaCustomers.projectId, projects.id))
    .leftJoin(departments, eq(projects.departmentId, departments.id))
    .leftJoin(creatorUser, eq(bdaCustomers.createdBy, creatorUser.id))
    .leftJoin(updaterUser, eq(bdaCustomers.updatedBy, updaterUser.id))
    .leftJoin(assigneeUser, eq(bdaCustomers.assignedTo, assigneeUser.id))
    .where(whereClause)
    .orderBy(sortDirection(orderColumn), desc(bdaCustomers.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    items,
    pagination: {
      page,
      limit,
      totalCount,
      totalPages: Math.ceil(totalCount / limit) || 1,
    },
  };
}

export async function getCustomerById(customerId: string, userId: string, userRole: string) {
  const { access } = await assertBdaPermission(userId, userRole);

  if (!UUID_REGEX.test(customerId)) {
    throw { status: 400, message: 'Invalid customer ID format' };
  }

  const creatorUser = db
    .select({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .as('creatorUser');

  const updaterUser = db
    .select({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .as('updaterUser');

  const assigneeUser = db
    .select({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .as('assigneeUser');

  const [customer] = await db
    .select({
      id: bdaCustomers.id,
      customerName: bdaCustomers.customerName,
      companyName: bdaCustomers.companyName,
      phoneNumber: bdaCustomers.phoneNumber,
      email: bdaCustomers.email,
      location: bdaCustomers.location,
      projectId: bdaCustomers.projectId,
      projectName: projects.name,
      projectDepartmentId: projects.departmentId,
      projectDepartmentName: departments.name,
      requiredSoftware: bdaCustomers.requiredSoftware,
      requirements: bdaCustomers.requirements,
      leadSource: bdaCustomers.leadSource,
      enquiryDate: bdaCustomers.enquiryDate,
      followUpStatus: bdaCustomers.followUpStatus,
      remarks: bdaCustomers.remarks,
      nextFollowUpDate: bdaCustomers.nextFollowUpDate,
      assignedTo: bdaCustomers.assignedTo,
      assignedToName: assigneeUser.fullName,
      assignedToUsername: assigneeUser.username,
      uploadBatchId: bdaCustomers.uploadBatchId,
      sourceType: bdaCustomers.sourceType,
      createdBy: bdaCustomers.createdBy,
      creatorName: creatorUser.fullName,
      creatorUsername: creatorUser.username,
      updatedBy: bdaCustomers.updatedBy,
      updaterName: updaterUser.fullName,
      updaterUsername: updaterUser.username,
      createdAt: bdaCustomers.createdAt,
      updatedAt: bdaCustomers.updatedAt,
    })
    .from(bdaCustomers)
    .leftJoin(projects, eq(bdaCustomers.projectId, projects.id))
    .leftJoin(departments, eq(projects.departmentId, departments.id))
    .leftJoin(creatorUser, eq(bdaCustomers.createdBy, creatorUser.id))
    .leftJoin(updaterUser, eq(bdaCustomers.updatedBy, updaterUser.id))
    .leftJoin(assigneeUser, eq(bdaCustomers.assignedTo, assigneeUser.id))
    .where(eq(bdaCustomers.id, customerId))
    .limit(1);

  if (!customer) {
    throw { status: 404, message: 'Customer record not found' };
  }

  if (
    !canUserAccessCustomerRecord(
      {
        id: userId,
        role: userRole,
        canViewAll: Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL]),
      },
      { assignedTo: customer.assignedTo, createdBy: customer.createdBy }
    )
  ) {
    throw {
      status: 403,
      message: 'Forbidden: You do not have permission to view this customer record',
    };
  }

  return {
    ...customer,
    profilePermissions: {
      canEditCustomer: canUserEditCustomerInfo({ id: userId, role: userRole }, access, customer),
      canAddFollowUp: canUserAddFollowUp({ id: userId, role: userRole }, access, customer),
      canManageAssignment: Boolean(access.permissions[BDA_PERMISSIONS.ASSIGNMENTS_MANAGE]),
      canDeleteCustomer:
        Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_DELETE]) &&
        canUserAccessCustomerRecord(
          {
            id: userId,
            role: userRole,
            canViewAll: Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL]),
          },
          customer
        ),
    },
  };
}

// ─── DUPLICATE INDEX BUILDER ───

async function loadExistingCustomerDuplicateMaps(excludeCustomerId?: string) {
  const assigneeUser = db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .as('assigneeUser');

  const existingRows = await db
    .select({
      id: bdaCustomers.id,
      customerName: bdaCustomers.customerName,
      companyName: bdaCustomers.companyName,
      phoneNumber: bdaCustomers.phoneNumber,
      normalizedPhone: bdaCustomers.normalizedPhone,
      normalizedName: bdaCustomers.normalizedName,
      assignedToName: assigneeUser.fullName,
    })
    .from(bdaCustomers)
    .leftJoin(assigneeUser, eq(bdaCustomers.assignedTo, assigneeUser.id));

  const byPhone = new Map<string, DuplicateCandidate[]>();
  const byName = new Map<string, DuplicateCandidate[]>();

  for (const r of existingRows) {
    if (excludeCustomerId && r.id === excludeCustomerId) continue;
    const normPhone = r.normalizedPhone || normalizePhone(r.phoneNumber);
    const normName = r.normalizedName || normalizeName(r.customerName);

    const cand: DuplicateCandidate = {
      id: r.id,
      customerName: r.customerName,
      companyName: r.companyName,
      phoneNumber: r.phoneNumber,
      normalizedPhone: normPhone,
      normalizedName: normName,
      source: 'database',
      assignedToName: r.assignedToName,
    };

    if (normPhone) {
      const list = byPhone.get(normPhone) || [];
      list.push(cand);
      byPhone.set(normPhone, list);
    }
    if (normName) {
      const list = byName.get(normName) || [];
      list.push(cand);
      byName.set(normName, list);
    }
  }

  return { byPhone, byName };
}

// ─── MANUAL CUSTOMER CREATION, UPDATE, DELETE, REASSIGNMENT ───

export interface CreateCustomerInput {
  customerName: string;
  companyName?: string | null;
  phoneNumber: string;
  email?: string | null;
  location?: string | null;
  projectId?: string | null;
  requiredSoftware: string;
  requirements?: string | null;
  leadSource?: string | null;
  enquiryDate: string;
  followUpStatus?: string;
  remarks?: string | null;
  nextFollowUpDate?: string | null;
  assignedTo?: string | null;
  allowPotentialDuplicate?: boolean;
}

export async function createCustomer(
  input: CreateCustomerInput,
  userId: string,
  userRole: string
) {
  const { access } = await assertBdaPermission(
    userId,
    userRole,
    BDA_PERMISSIONS.CUSTOMERS_ADD,
    'Forbidden: You do not have permission to add BDA customer enquiries.'
  );

  const trimmedName = input.customerName.trim();
  const trimmedPhone = input.phoneNumber.trim();
  const normPhone = normalizePhone(trimmedPhone);
  const normName = normalizeName(trimmedName);

  if (normPhone.length < 7) {
    throw { status: 422, message: 'Please enter a valid phone number' };
  }

  // Duplicate detection on manual registration
  const { byPhone, byName } = await loadExistingCustomerDuplicateMaps();
  const dupResult = evaluateDuplicate(normPhone, normName, byPhone, byName);

  if (dupResult.classification === 'exact_duplicate') {
    throw {
      status: 409,
      message: `Duplicate customer already exists: "${dupResult.matches[0].customerName}" (${dupResult.matches[0].phoneNumber}).`,
      errors: [
        {
          duplicateType: 'exact_duplicate',
          matches: dupResult.matches,
        },
      ],
    };
  }

  if (dupResult.classification === 'potential_match' && !input.allowPotentialDuplicate) {
    throw {
      status: 409,
      message: `Potential duplicate detected matching "${dupResult.matches[0].customerName}" (${dupResult.matches[0].phoneNumber}). Review and confirm if you still want to register this customer.`,
      errors: [
        {
          duplicateType: 'potential_match',
          matches: dupResult.matches,
        },
      ],
    };
  }

  if (
    dupResult.classification === 'potential_match' &&
    input.allowPotentialDuplicate &&
    !access.permissions[BDA_PERMISSIONS.DUPLICATES_REVIEW]
  ) {
    throw {
      status: 403,
      message: 'Forbidden: You do not have permission to override potential duplicate matches.',
    };
  }

  if (input.projectId) {
    const [existingProject] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, input.projectId))
      .limit(1);

    if (!existingProject) {
      throw { status: 400, message: 'Selected project does not exist' };
    }
  }

  // Resolve assignment permission & target assignee
  const perms = await getBdaPermissions(userId, userRole);
  let targetAssigneeId: string | null = userId;

  if (input.assignedTo !== undefined && input.assignedTo !== null && input.assignedTo !== '') {
    if (!perms.canAssignCustomers && input.assignedTo !== userId) {
      throw {
        status: 403,
        message: 'Forbidden: Only BDA Managers or authorized uploaders can assign customers to other employees',
      };
    }

    const members = await getActiveBdaMembers();
    const isValidBdaMember = members.some((m) => m.id === input.assignedTo);
    if (!isValidBdaMember) {
      throw { status: 400, message: 'Selected assignee must be an active BDA department member' };
    }
    targetAssigneeId = input.assignedTo;
  } else if (perms.canReassignCustomers && input.assignedTo === null) {
    targetAssigneeId = null;
  }

  const [newCustomer] = await db
    .insert(bdaCustomers)
    .values({
      customerName: trimmedName,
      companyName: input.companyName?.trim() || null,
      phoneNumber: trimmedPhone,
      email: input.email?.trim() || null,
      location: input.location?.trim() || null,
      projectId: input.projectId || null,
      requiredSoftware: input.requiredSoftware.trim(),
      requirements: input.requirements?.trim() || null,
      leadSource: input.leadSource?.trim() || null,
      enquiryDate: input.enquiryDate,
      followUpStatus: input.followUpStatus || 'New',
      remarks: input.remarks?.trim() || null,
      nextFollowUpDate: input.nextFollowUpDate || null,
      assignedTo: targetAssigneeId,
      normalizedPhone: normPhone,
      normalizedName: normName,
      uploadBatchId: null,
      sourceType: 'manual',
      createdBy: userId,
      updatedBy: userId,
    })
    .returning();

  // Log initial manual assignment history
  if (targetAssigneeId) {
    await db.insert(bdaAssignmentHistory).values({
      customerId: newCustomer.id,
      previousAssigneeId: null,
      newAssigneeId: targetAssigneeId,
      assignedBy: userId,
      assignmentType: 'manual',
      uploadBatchId: null,
      notes: 'Manual customer registration',
    });
  }

  // Record initial follow-up / remarks in chronological history if provided
  if (input.remarks && input.remarks.trim()) {
    await db.insert(bdaCustomerFollowups).values({
      customerId: newCustomer.id,
      authorId: userId,
      entryType: 'follow_up',
      note: input.remarks.trim(),
      followUpStatus: input.followUpStatus || 'New',
      nextFollowUpDate: input.nextFollowUpDate || null,
    });
  }

  return getCustomerById(newCustomer.id, userId, userRole);
}

export interface UpdateCustomerInput {
  customerName?: string;
  companyName?: string | null;
  phoneNumber?: string;
  email?: string | null;
  location?: string | null;
  projectId?: string | null;
  requiredSoftware?: string;
  requirements?: string | null;
  leadSource?: string | null;
  enquiryDate?: string;
  followUpStatus?: string;
  remarks?: string | null;
  nextFollowUpDate?: string | null;
  assignedTo?: string | null;
}

export async function updateCustomer(
  customerId: string,
  input: UpdateCustomerInput,
  user: { id: string; role: string }
) {
  const { access } = await assertBdaPermission(user.id, user.role);

  if (!access.isDepartmentManager && !access.permissions[BDA_PERMISSIONS.CUSTOMERS_EDIT]) {
    throw {
      status: 403,
      message: 'Forbidden: You do not have permission to edit BDA customer records.',
    };
  }

  if (!UUID_REGEX.test(customerId)) {
    throw { status: 400, message: 'Invalid customer ID format' };
  }

  const [existing] = await db
    .select()
    .from(bdaCustomers)
    .where(eq(bdaCustomers.id, customerId))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Customer record not found' };
  }

  if (!canUserEditCustomerInfo(user, access, existing)) {
    throw {
      status: 403,
      message: 'Forbidden: You do not have permission to modify this customer record',
    };
  }

  if (input.projectId) {
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, input.projectId))
      .limit(1);

    if (!proj) {
      throw { status: 400, message: 'Selected project does not exist' };
    }
  }

  const updateData: Partial<BdaCustomer> = {
    updatedBy: user.id,
    updatedAt: new Date(),
  };

  if (input.customerName !== undefined) {
    const trimmed = input.customerName.trim();
    updateData.customerName = trimmed;
    updateData.normalizedName = normalizeName(trimmed);
  }
  if (input.companyName !== undefined) {
    updateData.companyName = input.companyName ? input.companyName.trim() : null;
  }
  if (input.phoneNumber !== undefined) {
    const trimmed = input.phoneNumber.trim();
    const normPhone = normalizePhone(trimmed);
    if (normPhone.length < 7) {
      throw { status: 422, message: 'Please enter a valid phone number' };
    }
    updateData.phoneNumber = trimmed;
    updateData.normalizedPhone = normPhone;
  }
  if (input.email !== undefined) updateData.email = input.email ? input.email.trim() : null;
  if (input.location !== undefined) updateData.location = input.location ? input.location.trim() : null;
  if (input.projectId !== undefined) updateData.projectId = input.projectId || null;
  if (input.requiredSoftware !== undefined) updateData.requiredSoftware = input.requiredSoftware.trim();
  if (input.requirements !== undefined) updateData.requirements = input.requirements ? input.requirements.trim() : null;
  if (input.leadSource !== undefined) updateData.leadSource = input.leadSource ? input.leadSource.trim() : null;
  if (input.enquiryDate !== undefined) updateData.enquiryDate = input.enquiryDate;
  if (input.followUpStatus !== undefined) updateData.followUpStatus = input.followUpStatus;
  if (input.remarks !== undefined) updateData.remarks = input.remarks ? input.remarks.trim() : null;
  if (input.nextFollowUpDate !== undefined) updateData.nextFollowUpDate = input.nextFollowUpDate || null;

  // Handle reassignment ONLY if BDA Manager explicitly changes assignedTo
  let reassignmentOccurred = false;
  let newAssigneeId: string | null = existing.assignedTo;

  if (input.assignedTo !== undefined && input.assignedTo !== existing.assignedTo) {
    if (!access.permissions[BDA_PERMISSIONS.ASSIGNMENTS_MANAGE]) {
      throw {
        status: 403,
        message: 'Forbidden: You do not have permission to reassign customer records',
      };
    }

    if (input.assignedTo) {
      const members = await getActiveBdaMembers();
      if (!members.some((m) => m.id === input.assignedTo)) {
        throw { status: 400, message: 'Selected assignee must be an active BDA member' };
      }
      newAssigneeId = input.assignedTo;
    } else {
      newAssigneeId = null;
    }

    updateData.assignedTo = newAssigneeId;
    reassignmentOccurred = true;
  }

  await db
    .update(bdaCustomers)
    .set(updateData)
    .where(eq(bdaCustomers.id, customerId));

  // If remarks were updated to a new non-empty note, preserve history in bda_customer_followups
  const nextRemark = input.remarks !== undefined ? input.remarks?.trim() || null : undefined;
  const prevRemark = existing.remarks?.trim() || null;
  if (nextRemark && nextRemark !== prevRemark) {
    const [{ count: existingHistoryCount }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(bdaCustomerFollowups)
      .where(eq(bdaCustomerFollowups.customerId, customerId));

    if (Number(existingHistoryCount || 0) === 0 && prevRemark) {
      await db.insert(bdaCustomerFollowups).values({
        customerId,
        authorId: existing.updatedBy || existing.createdBy,
        entryType: 'follow_up',
        note: prevRemark,
        followUpStatus: existing.followUpStatus,
        nextFollowUpDate: existing.nextFollowUpDate,
        createdAt: existing.createdAt,
      });
    }

    await db.insert(bdaCustomerFollowups).values({
      customerId,
      authorId: user.id,
      entryType: 'follow_up',
      note: nextRemark,
      followUpStatus: input.followUpStatus || existing.followUpStatus,
      nextFollowUpDate:
        input.nextFollowUpDate !== undefined
          ? input.nextFollowUpDate || null
          : existing.nextFollowUpDate,
    });
  }

  if (reassignmentOccurred) {
    await db.insert(bdaAssignmentHistory).values({
      customerId,
      previousAssigneeId: existing.assignedTo,
      newAssigneeId,
      assignedBy: user.id,
      assignmentType: 'reassignment',
      uploadBatchId: null,
      notes: 'Manager reassignment via customer update',
    });
  }

  return getCustomerById(customerId, user.id, user.role);
}

// ─── FOLLOW-UP & PROGRESS HISTORY (APPEND-ONLY TIMELINE) ───

export type FollowUpEntryType = 'follow_up' | 'progress_update';

export interface AddFollowUpInput {
  entryType?: FollowUpEntryType;
  note: string;
  followUpStatus?: string;
  nextFollowUpDate?: string | null;
}

export async function getCustomerFollowUps(
  customerId: string,
  userId: string,
  userRole: string
) {
  // Validates BDA membership & record visibility
  const customer = await getCustomerById(customerId, userId, userRole);

  const rows = await db
    .select({
      id: bdaCustomerFollowups.id,
      customerId: bdaCustomerFollowups.customerId,
      authorId: bdaCustomerFollowups.authorId,
      authorName: users.fullName,
      authorUsername: users.username,
      authorRole: users.role,
      entryType: bdaCustomerFollowups.entryType,
      note: bdaCustomerFollowups.note,
      followUpStatus: bdaCustomerFollowups.followUpStatus,
      nextFollowUpDate: bdaCustomerFollowups.nextFollowUpDate,
      createdAt: bdaCustomerFollowups.createdAt,
    })
    .from(bdaCustomerFollowups)
    .innerJoin(users, eq(bdaCustomerFollowups.authorId, users.id))
    .where(eq(bdaCustomerFollowups.customerId, customerId))
    .orderBy(asc(bdaCustomerFollowups.createdAt), asc(bdaCustomerFollowups.id));

  if (rows.length === 0 && customer.remarks && customer.remarks.trim()) {
    return [
      {
        id: `legacy-${customer.id}`,
        customerId: customer.id,
        authorId: customer.updatedBy || customer.createdBy,
        authorName: customer.updaterName || customer.creatorName || 'BDA Team',
        authorUsername: customer.updaterUsername || customer.creatorUsername || '',
        authorRole: 'employee',
        entryType: 'follow_up' as const,
        note: customer.remarks.trim(),
        followUpStatus: customer.followUpStatus,
        nextFollowUpDate: customer.nextFollowUpDate,
        createdAt: new Date(customer.updatedAt || customer.createdAt).toISOString(),
        isLegacyRemark: true,
      },
    ];
  }

  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    isLegacyRemark: false,
  }));
}

export async function addCustomerFollowUp(
  customerId: string,
  input: AddFollowUpInput,
  user: { id: string; role: string }
) {
  const { access } = await assertBdaPermission(user.id, user.role);

  if (!UUID_REGEX.test(customerId)) {
    throw { status: 400, message: 'Invalid customer ID format' };
  }

  const [existing] = await db
    .select()
    .from(bdaCustomers)
    .where(eq(bdaCustomers.id, customerId))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Customer record not found' };
  }

  if (!canUserAddFollowUp(user, access, existing)) {
    throw {
      status: 403,
      message:
        'Forbidden: Only the assigned employee or a BDA Manager can add follow-up or progress updates for this customer.',
    };
  }

  const trimmedNote = (input.note || '').trim();
  if (!trimmedNote) {
    throw { status: 422, message: 'Follow-up or progress update note is required.' };
  }
  if (trimmedNote.length > 4000) {
    throw { status: 422, message: 'Update note must be 4,000 characters or fewer.' };
  }

  const entryType: FollowUpEntryType =
    input.entryType === 'progress_update' ? 'progress_update' : 'follow_up';

  const statusToApply =
    input.followUpStatus && BDA_STATUSES.includes(input.followUpStatus as BdaStatus)
      ? input.followUpStatus
      : null;

  const hasNextDateUpdate = input.nextFollowUpDate !== undefined;
  const nextDateToApply =
    hasNextDateUpdate && input.nextFollowUpDate && isValidDateYYYYMMDD(input.nextFollowUpDate)
      ? input.nextFollowUpDate
      : null;

  if (hasNextDateUpdate && input.nextFollowUpDate && !isValidDateYYYYMMDD(input.nextFollowUpDate)) {
    throw { status: 422, message: 'Next follow-up date must be in YYYY-MM-DD format.' };
  }

  // Check whether legacy remarks should be preserved into history before appending
  const [{ count: existingHistoryCount }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(bdaCustomerFollowups)
    .where(eq(bdaCustomerFollowups.customerId, customerId));

  const shouldBackfillLegacy =
    Number(existingHistoryCount || 0) === 0 && Boolean(existing.remarks && existing.remarks.trim());

  const newEntryId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const effectiveStatus = statusToApply || existing.followUpStatus;
  const effectiveNextDate = hasNextDateUpdate ? nextDateToApply : existing.nextFollowUpDate;

  await neonSql.transaction((txn) => {
    const stmts: any[] = [];

    if (shouldBackfillLegacy) {
      const legacyCreatedIso = existing.createdAt.toISOString();
      const legacyAuthorId = existing.updatedBy || existing.createdBy;
      stmts.push(
        txn`
          INSERT INTO bda_customer_followups (
            customer_id, author_id, entry_type, note, follow_up_status, next_follow_up_date, created_at
          )
          VALUES (
            ${customerId}::uuid,
            ${legacyAuthorId}::uuid,
            'follow_up',
            ${existing.remarks!.trim()},
            ${existing.followUpStatus},
            ${existing.nextFollowUpDate}::date,
            ${legacyCreatedIso}::timestamptz
          )
        `
      );
    }

    stmts.push(
      txn`
        INSERT INTO bda_customer_followups (
          id, customer_id, author_id, entry_type, note, follow_up_status, next_follow_up_date, created_at
        )
        VALUES (
          ${newEntryId}::uuid,
          ${customerId}::uuid,
          ${user.id}::uuid,
          ${entryType},
          ${trimmedNote},
          ${effectiveStatus},
          ${effectiveNextDate}::date,
          ${nowIso}::timestamptz
        )
      `
    );

    stmts.push(
      txn`
        UPDATE bda_customers
        SET remarks = ${trimmedNote},
            follow_up_status = ${effectiveStatus},
            next_follow_up_date = ${effectiveNextDate}::date,
            updated_by = ${user.id}::uuid,
            updated_at = ${nowIso}::timestamptz
        WHERE id = ${customerId}::uuid
      `
    );

    return stmts;
  });

  const [updatedCustomer, followUps] = await Promise.all([
    getCustomerById(customerId, user.id, user.role),
    getCustomerFollowUps(customerId, user.id, user.role),
  ]);

  const createdEntry = followUps.find((f) => f.id === newEntryId) || followUps[followUps.length - 1];

  return {
    entry: createdEntry,
    customer: updatedCustomer,
    followUps,
  };
}

export async function assignCustomer(
  customerId: string,
  newAssigneeId: string | null,
  notes: string | null,
  managerUserId: string,
  userRole: string
) {
  await assertBdaManagerAccess(managerUserId, userRole, BDA_PERMISSIONS.ASSIGNMENTS_MANAGE);

  if (!UUID_REGEX.test(customerId)) {
    throw { status: 400, message: 'Invalid customer ID format' };
  }

  const [existing] = await db
    .select()
    .from(bdaCustomers)
    .where(eq(bdaCustomers.id, customerId))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Customer record not found' };
  }

  if (newAssigneeId) {
    const members = await getActiveBdaMembers();
    if (!members.some((m) => m.id === newAssigneeId)) {
      throw { status: 400, message: 'Selected assignee must be an active BDA member' };
    }
  }

  await neonSql.transaction((txn) => [
    txn`
      UPDATE bda_customers
      SET assigned_to = ${newAssigneeId}::uuid,
          updated_by = ${managerUserId}::uuid,
          updated_at = NOW()
      WHERE id = ${customerId}::uuid
    `,
    txn`
      INSERT INTO bda_assignment_history (
        customer_id, previous_assignee_id, new_assignee_id, assigned_by, assignment_type, notes
      )
      VALUES (
        ${customerId}::uuid,
        ${existing.assignedTo}::uuid,
        ${newAssigneeId}::uuid,
        ${managerUserId}::uuid,
        'reassignment',
        ${notes || 'Reassigned by BDA Manager'}
      )
    `,
  ]);

  return getCustomerById(customerId, managerUserId, userRole);
}

export async function getCustomerAssignmentHistory(
  customerId: string,
  userId: string,
  userRole: string
) {
  // Validates access to this customer record first
  await getCustomerById(customerId, userId, userRole);

  const prevUser = db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .as('prevUser');
  const nextUser = db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .as('nextUser');
  const actorUser = db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .as('actorUser');

  const rows = await db
    .select({
      id: bdaAssignmentHistory.id,
      customerId: bdaAssignmentHistory.customerId,
      previousAssigneeId: bdaAssignmentHistory.previousAssigneeId,
      previousAssigneeName: prevUser.fullName,
      newAssigneeId: bdaAssignmentHistory.newAssigneeId,
      newAssigneeName: nextUser.fullName,
      assignedBy: bdaAssignmentHistory.assignedBy,
      assignedByName: actorUser.fullName,
      assignmentType: bdaAssignmentHistory.assignmentType,
      uploadBatchId: bdaAssignmentHistory.uploadBatchId,
      notes: bdaAssignmentHistory.notes,
      assignedAt: bdaAssignmentHistory.assignedAt,
    })
    .from(bdaAssignmentHistory)
    .leftJoin(prevUser, eq(bdaAssignmentHistory.previousAssigneeId, prevUser.id))
    .leftJoin(nextUser, eq(bdaAssignmentHistory.newAssigneeId, nextUser.id))
    .leftJoin(actorUser, eq(bdaAssignmentHistory.assignedBy, actorUser.id))
    .where(eq(bdaAssignmentHistory.customerId, customerId))
    .orderBy(desc(bdaAssignmentHistory.assignedAt));

  return rows.map((r) => ({
    ...r,
    assignedAt: r.assignedAt.toISOString(),
  }));
}

export async function deleteCustomer(
  customerId: string,
  user: { id: string; role: string }
) {
  const { access } = await assertBdaPermission(
    user.id,
    user.role,
    BDA_PERMISSIONS.CUSTOMERS_DELETE,
    'Forbidden: You do not have permission to delete BDA customer records.'
  );

  if (!UUID_REGEX.test(customerId)) {
    throw { status: 400, message: 'Invalid customer ID format' };
  }

  const [existing] = await db
    .select()
    .from(bdaCustomers)
    .where(eq(bdaCustomers.id, customerId))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Customer record not found' };
  }

  if (
    !canUserAccessCustomerRecord(
      {
        ...user,
        canViewAll: Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL]),
      },
      existing
    )
  ) {
    throw {
      status: 403,
      message: 'Forbidden: You do not have permission to delete this customer record',
    };
  }

  await db.delete(bdaCustomers).where(eq(bdaCustomers.id, customerId));

  return { success: true, message: 'Customer record deleted successfully' };
}

// ─── ASSIGNMENT ROTATION & UPLOAD PERMISSION CONFIGURATION (BDA MANAGER) ───

export async function getBdaTeamAndConfig(userId: string, userRole: string) {
  const perms = await getBdaPermissions(userId, userRole);
  if (!perms.canAccessEnquiries) {
    throw {
      status: 403,
      message: 'Forbidden: Admin users cannot access BDA team assignment configuration',
    };
  }

  const members = await getActiveBdaMembers();
  const configMap = await ensureBdaMemberConfigs(members);

  const memberConfigs = members.map((m) => {
    const cfg = configMap.get(m.id)!;
    return {
      userId: m.id,
      fullName: m.fullName,
      username: m.username,
      role: m.role,
      isInRotation: cfg.isInRotation,
      rotationOrder: cfg.rotationOrder,
      canUploadExcel: cfg.canUploadExcel,
      updatedAt: cfg.updatedAt.toISOString(),
    };
  });

  memberConfigs.sort((a, b) => {
    if (a.isInRotation !== b.isInRotation) return a.isInRotation ? -1 : 1;
    if (a.rotationOrder !== b.rotationOrder) return a.rotationOrder - b.rotationOrder;
    return a.fullName.localeCompare(b.fullName);
  });

  const activeRotation = await getActiveRotationEmployees();
  const nextStartIndex = await getNextRoundRobinStartIndex(activeRotation);

  return {
    members: memberConfigs,
    activeRotation,
    nextStartIndex,
    canManageConfig: perms.canManageConfig,
  };
}

export async function updateBdaAssignmentConfig(
  managerUserId: string,
  userRole: string,
  entries: Array<{
    userId: string;
    isInRotation: boolean;
    rotationOrder: number;
    canUploadExcel: boolean;
  }>
) {
  const bdaDeptId = await assertBdaManagerAccess(
    managerUserId,
    userRole,
    BDA_PERMISSIONS.ROTATION_CONFIGURE
  );

  const members = await getActiveBdaMembers();
  const validMemberIds = new Set(members.map((m) => m.id));

  for (const entry of entries) {
    if (!validMemberIds.has(entry.userId)) {
      throw {
        status: 400,
        message: `User ${entry.userId} is not an active non-admin member of the BDA department`,
      };
    }
  }

  const nowIso = new Date().toISOString();

  await neonSql.transaction((txn) => [
    ...entries.map((entry) =>
      txn`
        INSERT INTO bda_assignment_configs (
          user_id, is_in_rotation, rotation_order, can_upload_excel, updated_by, updated_at
        )
        VALUES (
          ${entry.userId}::uuid,
          ${entry.isInRotation},
          ${entry.rotationOrder},
          ${entry.canUploadExcel},
          ${managerUserId}::uuid,
          ${nowIso}::timestamptz
        )
        ON CONFLICT (user_id) DO UPDATE SET
          is_in_rotation = EXCLUDED.is_in_rotation,
          rotation_order = EXCLUDED.rotation_order,
          can_upload_excel = EXCLUDED.can_upload_excel,
          updated_by = EXCLUDED.updated_by,
          updated_at = EXCLUDED.updated_at
      `
    ),
    ...entries.map((entry) =>
      txn`
        INSERT INTO department_employee_permissions (
          user_id, department_id, permission_key, is_granted, granted_by, created_at, updated_at
        )
        VALUES (
          ${entry.userId}::uuid,
          ${bdaDeptId}::uuid,
          ${BDA_PERMISSIONS.EXCEL_IMPORT},
          ${entry.canUploadExcel},
          ${managerUserId}::uuid,
          ${nowIso}::timestamptz,
          ${nowIso}::timestamptz
        )
        ON CONFLICT (user_id, department_id, permission_key) DO UPDATE SET
          is_granted = EXCLUDED.is_granted,
          granted_by = EXCLUDED.granted_by,
          updated_at = EXCLUDED.updated_at
      `
    ),
  ]);

  return getBdaTeamAndConfig(managerUserId, userRole);
}

// ─── BDA EMPLOYEE ACCESS MANAGEMENT (ADMIN & BDA MANAGER) ───

export async function getBdaAccessDirectory(actorUserId: string, actorRole: string) {
  await assertBdaAccessManagementPermission(actorUserId, actorRole);

  const members = await getActiveBdaMembers();
  const configMap = await ensureBdaMemberConfigs(members);
  const memberIds = new Set(members.map((m) => m.id));

  // Fetch all active non-admin users so Admin/Manager can grant BDA access to existing employees
  const allActiveStaff = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      username: users.username,
      email: users.email,
      role: users.role,
    })
    .from(users)
    .where(and(eq(users.isActive, true), sql`${users.role} != 'admin'`))
    .orderBy(asc(users.fullName));

  const staffEmailMap = new Map(allActiveStaff.map((u) => [u.id, u.email]));

  const currentMembers = members
    .map((m) => {
      const cfg = configMap.get(m.id)!;
      return {
        userId: m.id,
        fullName: m.fullName,
        username: m.username,
        email: staffEmailMap.get(m.id) ?? null,
        role: m.role,
        isInRotation: cfg.isInRotation,
        rotationOrder: cfg.rotationOrder,
        canUploadExcel: cfg.canUploadExcel,
        updatedAt: cfg.updatedAt.toISOString(),
      };
    })
    .sort((a, b) => {
      if (a.isInRotation !== b.isInRotation) return a.isInRotation ? -1 : 1;
      if (a.rotationOrder !== b.rotationOrder) return a.rotationOrder - b.rotationOrder;
      return a.fullName.localeCompare(b.fullName);
    });

  // Load current department names for available employees (not yet in BDA)
  const availableUsers = allActiveStaff.filter((u) => !memberIds.has(u.id));
  const availableIds = availableUsers.map((u) => u.id);

  const deptByUser = new Map<string, string[]>();
  if (availableIds.length > 0) {
    const deptRows = await db
      .select({
        userId: userDepartments.userId,
        departmentName: departments.name,
      })
      .from(userDepartments)
      .innerJoin(departments, eq(userDepartments.departmentId, departments.id))
      .where(inArray(userDepartments.userId, availableIds));

    for (const row of deptRows) {
      const list = deptByUser.get(row.userId) ?? [];
      if (!list.includes(row.departmentName)) list.push(row.departmentName);
      deptByUser.set(row.userId, list);
    }
  }

  const availableEmployees = availableUsers.map((u) => ({
    userId: u.id,
    fullName: u.fullName,
    username: u.username,
    email: u.email,
    role: u.role,
    departmentNames: deptByUser.get(u.id) ?? [],
  }));

  return {
    members: currentMembers,
    availableEmployees,
    canCreateManager: actorRole === 'admin',
  };
}

export async function grantBdaAccessToExistingEmployee(
  actorUserId: string,
  actorRole: string,
  input: {
    userId: string;
    isInRotation?: boolean;
    canUploadExcel?: boolean;
  }
) {
  const bdaDeptId = await assertBdaAccessManagementPermission(actorUserId, actorRole);

  if (!UUID_REGEX.test(input.userId)) {
    throw { status: 400, message: 'Invalid employee ID.' };
  }

  const [target] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      username: users.username,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);

  if (!target) {
    throw { status: 404, message: 'Employee account not found.' };
  }

  if (!target.isActive) {
    throw { status: 400, message: 'Cannot grant BDA access to an inactive employee account.' };
  }

  if (target.role === 'admin') {
    throw {
      status: 400,
      message: 'Admin accounts cannot be added as BDA lead-management members.',
    };
  }

  // Assign user to BDA department (idempotent)
  const [existingMembership] = await db
    .select({ id: userDepartments.id })
    .from(userDepartments)
    .where(
      and(
        eq(userDepartments.userId, target.id),
        eq(userDepartments.departmentId, bdaDeptId)
      )
    )
    .limit(1);

  if (!existingMembership) {
    await db.insert(userDepartments).values({
      userId: target.id,
      departmentId: bdaDeptId,
    });
  }

  const activeRotation = await getActiveRotationEmployees();
  const nextOrder =
    activeRotation.reduce((max, r) => Math.max(max, r.rotationOrder), 0) + 1;

  const isInRotation = input.isInRotation ?? true;
  const canUploadExcel = input.canUploadExcel ?? (target.role === 'manager');
  const rotationOrder = isInRotation ? nextOrder : 100 + nextOrder;
  const nowIso = new Date().toISOString();

  await neonSql`
    INSERT INTO bda_assignment_configs (
      user_id, is_in_rotation, rotation_order, can_upload_excel, updated_by, updated_at
    )
    VALUES (
      ${target.id}::uuid,
      ${isInRotation},
      ${rotationOrder},
      ${canUploadExcel},
      ${actorUserId}::uuid,
      ${nowIso}::timestamptz
    )
    ON CONFLICT (user_id) DO UPDATE SET
      is_in_rotation = EXCLUDED.is_in_rotation,
      rotation_order = EXCLUDED.rotation_order,
      can_upload_excel = EXCLUDED.can_upload_excel,
      updated_by = EXCLUDED.updated_by,
      updated_at = EXCLUDED.updated_at
  `;

  return getBdaAccessDirectory(actorUserId, actorRole);
}

export async function createEmployeeWithBdaAccess(
  actorUserId: string,
  actorRole: string,
  input: {
    fullName: string;
    username: string;
    email?: string | null;
    password: string;
    role?: 'employee' | 'manager';
    isInRotation?: boolean;
    canUploadExcel?: boolean;
  }
) {
  const bdaDeptId = await assertBdaAccessManagementPermission(actorUserId, actorRole);

  const fullName = input.fullName.trim();
  const username = input.username.trim().toLowerCase();
  const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;

  // Only Admin can create a Manager; BDA Manager can only create Employee accounts
  const assignedRole: 'employee' | 'manager' =
    actorRole === 'admin' && input.role === 'manager' ? 'manager' : 'employee';

  const [existingUsername] = await db
    .select({ id: users.id })
    .from(users)
    .where(ilike(users.username, username))
    .limit(1);

  if (existingUsername) {
    throw { status: 409, message: `Username "@${username}" is already taken.` };
  }

  if (email) {
    const [existingEmail] = await db
      .select({ id: users.id })
      .from(users)
      .where(ilike(users.email, email))
      .limit(1);

    if (existingEmail) {
      throw { status: 409, message: `Email "${email}" is already registered.` };
    }
  }

  const activeRotation = await getActiveRotationEmployees();
  const nextOrder =
    activeRotation.reduce((max, r) => Math.max(max, r.rotationOrder), 0) + 1;

  const isInRotation = input.isInRotation ?? true;
  const canUploadExcel = input.canUploadExcel ?? (assignedRole === 'manager');
  const rotationOrder = isInRotation ? nextOrder : 100 + nextOrder;

  const passwordHash = await hashPassword(input.password);

  const [createdUser] = await db
    .insert(users)
    .values({
      fullName,
      username,
      email,
      passwordHash,
      role: assignedRole,
      isActive: true,
    })
    .returning();

  await db.insert(userDepartments).values({
    userId: createdUser.id,
    departmentId: bdaDeptId,
  });

  const nowIso = new Date().toISOString();
  await neonSql`
    INSERT INTO bda_assignment_configs (
      user_id, is_in_rotation, rotation_order, can_upload_excel, updated_by, updated_at
    )
    VALUES (
      ${createdUser.id}::uuid,
      ${isInRotation},
      ${rotationOrder},
      ${canUploadExcel},
      ${actorUserId}::uuid,
      ${nowIso}::timestamptz
    )
    ON CONFLICT (user_id) DO UPDATE SET
      is_in_rotation = EXCLUDED.is_in_rotation,
      rotation_order = EXCLUDED.rotation_order,
      can_upload_excel = EXCLUDED.can_upload_excel,
      updated_by = EXCLUDED.updated_by,
      updated_at = EXCLUDED.updated_at
  `;

  const directory = await getBdaAccessDirectory(actorUserId, actorRole);
  return {
    ...directory,
    createdUserId: createdUser.id,
  };
}

export async function updateBdaMemberAccess(
  actorUserId: string,
  actorRole: string,
  targetUserId: string,
  input: {
    isInRotation?: boolean;
    canUploadExcel?: boolean;
  }
) {
  await assertBdaAccessManagementPermission(actorUserId, actorRole);

  if (!UUID_REGEX.test(targetUserId)) {
    throw { status: 400, message: 'Invalid employee ID.' };
  }

  const members = await getActiveBdaMembers();
  const target = members.find((m) => m.id === targetUserId);
  if (!target) {
    throw { status: 404, message: 'Employee is not currently an active BDA member.' };
  }

  const configMap = await ensureBdaMemberConfigs(members);
  const currentCfg = configMap.get(targetUserId)!;

  const nextInRotation =
    input.isInRotation !== undefined ? input.isInRotation : currentCfg.isInRotation;
  const nextCanUpload =
    input.canUploadExcel !== undefined ? input.canUploadExcel : currentCfg.canUploadExcel;

  let nextOrder = currentCfg.rotationOrder;
  if (nextInRotation && !currentCfg.isInRotation) {
    const activeRotation = await getActiveRotationEmployees();
    nextOrder = activeRotation.reduce((max, r) => Math.max(max, r.rotationOrder), 0) + 1;
  } else if (!nextInRotation) {
    nextOrder = 999;
  }

  await db
    .update(bdaAssignmentConfigs)
    .set({
      isInRotation: nextInRotation,
      rotationOrder: nextOrder,
      canUploadExcel: nextCanUpload,
      updatedBy: actorUserId,
      updatedAt: new Date(),
    })
    .where(eq(bdaAssignmentConfigs.userId, targetUserId));

  return getBdaAccessDirectory(actorUserId, actorRole);
}

export async function revokeBdaAccessFromEmployee(
  actorUserId: string,
  actorRole: string,
  targetUserId: string
) {
  const bdaDeptId = await assertBdaAccessManagementPermission(actorUserId, actorRole);

  if (!UUID_REGEX.test(targetUserId)) {
    throw { status: 400, message: 'Invalid employee ID.' };
  }

  if (targetUserId === actorUserId) {
    throw { status: 400, message: 'You cannot remove your own BDA access.' };
  }

  const [existingMembership] = await db
    .select({ id: userDepartments.id })
    .from(userDepartments)
    .where(
      and(
        eq(userDepartments.userId, targetUserId),
        eq(userDepartments.departmentId, bdaDeptId)
      )
    )
    .limit(1);

  if (!existingMembership) {
    throw { status: 404, message: 'Employee does not currently have BDA department access.' };
  }

  await db
    .delete(userDepartments)
    .where(
      and(
        eq(userDepartments.userId, targetUserId),
        eq(userDepartments.departmentId, bdaDeptId)
      )
    );

  // Disable rotation & upload flags without deleting user or customer history
  await db
    .update(bdaAssignmentConfigs)
    .set({
      isInRotation: false,
      canUploadExcel: false,
      rotationOrder: 999,
      updatedBy: actorUserId,
      updatedAt: new Date(),
    })
    .where(eq(bdaAssignmentConfigs.userId, targetUserId));

  return getBdaAccessDirectory(actorUserId, actorRole);
}

export async function listUploadBatches(userId: string, userRole: string, limit: number = 20) {
  await assertBdaManagerAccess(userId, userRole, BDA_PERMISSIONS.ROTATION_CONFIGURE);

  const rows = await db
    .select({
      id: bdaUploadBatches.id,
      uploadedBy: bdaUploadBatches.uploadedBy,
      uploaderName: users.fullName,
      uploaderUsername: users.username,
      fileName: bdaUploadBatches.fileName,
      totalRows: bdaUploadBatches.totalRows,
      importedCount: bdaUploadBatches.importedCount,
      exactDuplicateCount: bdaUploadBatches.exactDuplicateCount,
      potentialMatchCount: bdaUploadBatches.potentialMatchCount,
      invalidCount: bdaUploadBatches.invalidCount,
      updatedCount: bdaUploadBatches.updatedCount,
      distributionSummary: bdaUploadBatches.distributionSummary,
      createdAt: bdaUploadBatches.createdAt,
    })
    .from(bdaUploadBatches)
    .innerJoin(users, eq(bdaUploadBatches.uploadedBy, users.id))
    .orderBy(desc(bdaUploadBatches.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));

  return rows.map((r) => ({
    ...r,
    distributionSummary: r.distributionSummary
      ? (() => {
          try {
            return JSON.parse(r.distributionSummary);
          } catch {
            return [];
          }
        })()
      : [],
    createdAt: r.createdAt.toISOString(),
  }));
}

// ─── EXCEL IMPORT PREVIEW & CONFIRM (WITH DUPLICATE DETECTION & ROUND-ROBIN) ───

export type PreviewRowStatus =
  | 'unique'
  | 'exact_duplicate'
  | 'potential_match'
  | 'invalid'
  | 'sync_update';

export interface PreviewRowDTO {
  rowNumber: number;
  recordId: string | null;
  customerName: string;
  companyName: string | null;
  phoneNumber: string;
  email: string | null;
  location: string | null;
  requiredSoftware: string;
  projectName: string | null;
  projectId: string | null;
  leadSource: string | null;
  enquiryDate: string;
  followUpStatus: BdaStatus;
  nextFollowUpDate: string | null;
  remarks: string | null;
  normalizedPhone: string;
  normalizedName: string;
  status: PreviewRowStatus;
  validationErrors: string[];
  matches: DuplicateMatchInfo[];
  assignedPreviewUserId?: string | null;
  assignedPreviewName?: string | null;
}

export async function previewExcelImport(
  buffer: Buffer,
  fileName: string,
  user: { id: string; role: string }
) {
  await assertBdaUploadAccess(user.id, user.role);
  const access = await resolveUserBdaAccess(
    user.id,
    user.role as 'admin' | 'manager' | 'employee'
  );
  const effectiveUser = {
    ...user,
    canViewAll: Boolean(access?.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL]),
  };

  const activeProjects = await db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(eq(projects.status, 'active'));

  const { rows: parsedRows } = await parseBdaExcelWorkbook(buffer, activeProjects);

  if (parsedRows.length === 0) {
    throw { status: 400, message: 'No non-empty customer rows found in the uploaded Excel file.' };
  }

  // Load existing database customers for duplicate & Record ID matching
  const { byPhone, byName } = await loadExistingCustomerDuplicateMaps();

  const existingByIdRows = await db
    .select({ id: bdaCustomers.id, assignedTo: bdaCustomers.assignedTo, createdBy: bdaCustomers.createdBy })
    .from(bdaCustomers);
  const existingByIdMap = new Map(existingByIdRows.map((r) => [r.id, r]));

  const activeRotation = await getActiveRotationEmployees();
  const nextStartIndex = await getNextRoundRobinStartIndex(activeRotation);

  const previewRows: PreviewRowDTO[] = [];
  let validCount = 0;
  let uniqueCount = 0;
  let exactDuplicateCount = 0;
  let potentialMatchCount = 0;
  let invalidCount = 0;
  let syncUpdateCount = 0;

  // Track in-file candidates as we scan top-to-bottom to detect duplicates inside the file too
  const inFileByPhone = new Map<string, DuplicateCandidate[]>();
  const inFileByName = new Map<string, DuplicateCandidate[]>();

  // Combine DB + in-file lookup helper
  const checkCombined = (normPhone: string, normName: string) => {
    const combinedPhone = new Map<string, DuplicateCandidate[]>();
    const combinedName = new Map<string, DuplicateCandidate[]>();

    if (normPhone) {
      combinedPhone.set(normPhone, [
        ...(byPhone.get(normPhone) || []),
        ...(inFileByPhone.get(normPhone) || []),
      ]);
    }
    if (normName) {
      combinedName.set(normName, [
        ...(byName.get(normName) || []),
        ...(inFileByName.get(normName) || []),
      ]);
    }
    return evaluateDuplicate(normPhone, normName, combinedPhone, combinedName);
  };

  for (const row of parsedRows) {
    if (row.validationErrors.length > 0) {
      invalidCount++;
      previewRows.push({
        ...row,
        status: 'invalid',
        matches: [],
      });
      continue;
    }

    // Check if this is an offline-sync update row (existing Record ID UUID)
    if (row.recordId && existingByIdMap.has(row.recordId)) {
      const existingRec = existingByIdMap.get(row.recordId)!;
      if (!canUserAccessCustomerRecord(effectiveUser, existingRec)) {
        invalidCount++;
        previewRows.push({
          ...row,
          status: 'invalid',
          validationErrors: ['You do not have permission to update this existing Record ID'],
          matches: [],
        });
        continue;
      }

      validCount++;
      syncUpdateCount++;
      previewRows.push({
        ...row,
        status: 'sync_update',
        matches: [],
      });
      continue;
    }

    validCount++;
    const dupCheck = checkCombined(row.normalizedPhone, row.normalizedName);

    if (dupCheck.classification === 'exact_duplicate') {
      exactDuplicateCount++;
      previewRows.push({
        ...row,
        status: 'exact_duplicate',
        matches: dupCheck.matches,
      });
    } else if (dupCheck.classification === 'potential_match') {
      potentialMatchCount++;
      previewRows.push({
        ...row,
        status: 'potential_match',
        matches: dupCheck.matches,
      });
      // Register in-file so later rows in the same file also compare against it
      const cand: DuplicateCandidate = {
        rowNumber: row.rowNumber,
        customerName: row.customerName,
        companyName: row.companyName,
        phoneNumber: row.phoneNumber,
        normalizedPhone: row.normalizedPhone,
        normalizedName: row.normalizedName,
        source: 'in_file',
      };
      if (row.normalizedPhone) {
        const list = inFileByPhone.get(row.normalizedPhone) || [];
        list.push(cand);
        inFileByPhone.set(row.normalizedPhone, list);
      }
      if (row.normalizedName) {
        const list = inFileByName.get(row.normalizedName) || [];
        list.push(cand);
        inFileByName.set(row.normalizedName, list);
      }
    } else {
      uniqueCount++;
      previewRows.push({
        ...row,
        status: 'unique',
        matches: [],
      });
      const cand: DuplicateCandidate = {
        rowNumber: row.rowNumber,
        customerName: row.customerName,
        companyName: row.companyName,
        phoneNumber: row.phoneNumber,
        normalizedPhone: row.normalizedPhone,
        normalizedName: row.normalizedName,
        source: 'in_file',
      };
      if (row.normalizedPhone) {
        const list = inFileByPhone.get(row.normalizedPhone) || [];
        list.push(cand);
        inFileByPhone.set(row.normalizedPhone, list);
      }
      if (row.normalizedName) {
        const list = inFileByName.get(row.normalizedName) || [];
        list.push(cand);
        inFileByName.set(row.normalizedName, list);
      }
    }
  }

  // Compute expected round-robin distribution for all unique rows (in exact Excel row order)
  const uniqueRows = previewRows.filter((r) => r.status === 'unique');
  const { assignments, distribution } = computeRoundRobinDistribution(
    uniqueRows,
    activeRotation,
    nextStartIndex
  );

  for (const { row, assignee } of assignments) {
    row.assignedPreviewUserId = assignee?.userId || null;
    row.assignedPreviewName = assignee?.fullName || null;
  }

  return {
    fileName: fileName || 'customers.xlsx',
    fileHash: sha256Hex(buffer),
    idempotencyKey: crypto.randomUUID(),
    summary: {
      totalRows: parsedRows.length,
      validCount,
      uniqueCount,
      exactDuplicateCount,
      potentialMatchCount,
      invalidCount,
      syncUpdateCount,
      readyToImportCount: uniqueCount,
    },
    activeRotation,
    nextStartIndex,
    expectedDistribution: distribution,
    rows: previewRows,
  };
}

export interface ConfirmImportRowInput {
  rowNumber: number;
  recordId?: string | null;
  customerName: string;
  companyName?: string | null;
  phoneNumber: string;
  email?: string | null;
  location?: string | null;
  requiredSoftware: string;
  projectId?: string | null;
  leadSource?: string | null;
  enquiryDate: string;
  followUpStatus?: string;
  nextFollowUpDate?: string | null;
  remarks?: string | null;
  mode?: 'insert' | 'sync_update';
}

export interface ConfirmExcelImportInput {
  fileName: string;
  fileHash: string;
  idempotencyKey?: string;
  totalRows: number;
  exactDuplicateCount: number;
  potentialMatchCount: number;
  invalidCount: number;
  rowsToImport: ConfirmImportRowInput[];
}

export async function confirmExcelImport(
  input: ConfirmExcelImportInput,
  user: { id: string; role: string }
) {
  await assertBdaUploadAccess(user.id, user.role);
  const access = await resolveUserBdaAccess(
    user.id,
    user.role as 'admin' | 'manager' | 'employee'
  );
  const effectiveUser = {
    ...user,
    canViewAll: Boolean(access?.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL]),
  };

  const idempotencyKey = input.idempotencyKey?.trim() || null;

  // Idempotency check: prevent duplicate records or duplicate assignments on retries
  if (idempotencyKey) {
    const [existingBatch] = await db
      .select()
      .from(bdaUploadBatches)
      .where(eq(bdaUploadBatches.idempotencyKey, idempotencyKey))
      .limit(1);

    if (existingBatch) {
      return {
        alreadyProcessed: true,
        batchId: existingBatch.id,
        fileName: existingBatch.fileName,
        totalRows: existingBatch.totalRows,
        importedCount: existingBatch.importedCount,
        updatedCount: existingBatch.updatedCount,
        skippedDuplicatesCount: existingBatch.exactDuplicateCount,
        distribution: existingBatch.distributionSummary
          ? JSON.parse(existingBatch.distributionSummary)
          : [],
      };
    }
  }

  // Re-verify existing database customers server-side to guarantee zero exact duplicates
  const { byPhone, byName } = await loadExistingCustomerDuplicateMaps();

  const insertCandidates: Array<ConfirmImportRowInput & { normalizedPhone: string; normalizedName: string }> = [];
  const updateCandidates: ConfirmImportRowInput[] = [];
  let serverSkippedDuplicates = 0;

  const seenInBatchKeys = new Set<string>();

  for (const row of input.rowsToImport) {
    if (row.mode === 'sync_update' && row.recordId && UUID_REGEX.test(row.recordId)) {
      updateCandidates.push(row);
      continue;
    }

    const trimmedName = row.customerName?.trim();
    const trimmedPhone = row.phoneNumber?.trim();
    const normPhone = normalizePhone(trimmedPhone);
    const normName = normalizeName(trimmedName);

    if (!trimmedName || normPhone.length < 7) {
      continue;
    }

    const batchKey = `${normPhone}::${normName}`;
    if (seenInBatchKeys.has(batchKey)) {
      serverSkippedDuplicates++;
      continue;
    }

    const dbDup = evaluateDuplicate(normPhone, normName, byPhone, byName);
    if (dbDup.classification === 'exact_duplicate') {
      serverSkippedDuplicates++;
      continue;
    }

    seenInBatchKeys.add(batchKey);
    insertCandidates.push({
      ...row,
      customerName: trimmedName,
      phoneNumber: trimmedPhone,
      normalizedPhone: normPhone,
      normalizedName: normName,
    });
  }

  // Compute balanced round-robin assignments in preserved Excel row order
  const activeRotation = await getActiveRotationEmployees();
  const nextStartIndex = await getNextRoundRobinStartIndex(activeRotation);
  const { assignments, distribution } = computeRoundRobinDistribution(
    insertCandidates,
    activeRotation,
    nextStartIndex
  );

  // Create upload batch + insert all customers + insert assignment history atomically
  const batchId = crypto.randomUUID();
  const totalExactDupes = (input.exactDuplicateCount || 0) + serverSkippedDuplicates;
  const distJson = JSON.stringify(distribution);

  // Prepare UUIDs for each inserted customer so we can insert customer + history in the same transaction
  const preparedInserts = assignments.map(({ row, assignee }) => ({
    customerId: crypto.randomUUID(),
    row,
    assigneeId: assignee?.userId || null,
    status:
      row.followUpStatus && BDA_STATUSES.includes(row.followUpStatus as BdaStatus)
        ? row.followUpStatus
        : 'New',
    enquiryDate:
      row.enquiryDate && isValidDateYYYYMMDD(row.enquiryDate)
        ? row.enquiryDate
        : new Date().toISOString().split('T')[0],
    nextFollowUpDate:
      row.nextFollowUpDate && isValidDateYYYYMMDD(row.nextFollowUpDate)
        ? row.nextFollowUpDate
        : null,
    projectId: row.projectId && UUID_REGEX.test(row.projectId) ? row.projectId : null,
  }));

  // Apply any offline-sync updates (without ever overwriting existing assigned_to)
  let updatedCount = 0;
  for (const upd of updateCandidates) {
    if (!upd.recordId) continue;
    const [existing] = await db
      .select()
      .from(bdaCustomers)
      .where(eq(bdaCustomers.id, upd.recordId))
      .limit(1);
    if (!existing || !canUserAccessCustomerRecord(effectiveUser, existing)) continue;

    const trimmedName = upd.customerName?.trim() || existing.customerName;
    const trimmedPhone = upd.phoneNumber?.trim() || existing.phoneNumber;
    const nextStatus =
      upd.followUpStatus && BDA_STATUSES.includes(upd.followUpStatus as BdaStatus)
        ? upd.followUpStatus
        : existing.followUpStatus;

    await db
      .update(bdaCustomers)
      .set({
        customerName: trimmedName,
        normalizedName: normalizeName(trimmedName),
        companyName: upd.companyName !== undefined ? upd.companyName?.trim() || null : existing.companyName,
        phoneNumber: trimmedPhone,
        normalizedPhone: normalizePhone(trimmedPhone),
        email: upd.email !== undefined ? upd.email?.trim() || null : existing.email,
        location: upd.location !== undefined ? upd.location?.trim() || null : existing.location,
        requiredSoftware: upd.requiredSoftware?.trim() || existing.requiredSoftware,
        leadSource: upd.leadSource !== undefined ? upd.leadSource?.trim() || null : existing.leadSource,
        followUpStatus: nextStatus,
        nextFollowUpDate:
          upd.nextFollowUpDate && isValidDateYYYYMMDD(upd.nextFollowUpDate)
            ? upd.nextFollowUpDate
            : existing.nextFollowUpDate,
        remarks: upd.remarks !== undefined ? upd.remarks?.trim() || null : existing.remarks,
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(eq(bdaCustomers.id, upd.recordId));

    updatedCount++;
  }

  // Transactionally record batch, insert customers, and log round-robin assignment history
  // Chunk statements safely inside a single transaction
  await neonSql.transaction((txn) => {
    const stmts: any[] = [];

    stmts.push(
      txn`
        INSERT INTO bda_upload_batches (
          id, uploaded_by, file_name, file_hash, idempotency_key,
          total_rows, imported_count, exact_duplicate_count, potential_match_count,
          invalid_count, updated_count, distribution_summary
        )
        VALUES (
          ${batchId}::uuid,
          ${user.id}::uuid,
          ${input.fileName || 'customers.xlsx'},
          ${input.fileHash},
          ${idempotencyKey},
          ${input.totalRows || insertCandidates.length + updateCandidates.length},
          ${preparedInserts.length},
          ${totalExactDupes},
          ${input.potentialMatchCount || 0},
          ${input.invalidCount || 0},
          ${updatedCount},
          ${distJson}
        )
      `
    );

    const baseTimeMs = Date.now();
    preparedInserts.forEach((item, idx) => {
      // Preserve strict ordering timestamps (1ms apart) for deterministic round-robin cursor
      const assignedAtIso = new Date(baseTimeMs + idx).toISOString();

      stmts.push(
        txn`
          INSERT INTO bda_customers (
            id, customer_name, company_name, phone_number, email, location,
            project_id, required_software, lead_source, enquiry_date,
            follow_up_status, remarks, next_follow_up_date,
            assigned_to, normalized_phone, normalized_name,
            upload_batch_id, source_type, created_by, updated_by, created_at, updated_at
          )
          VALUES (
            ${item.customerId}::uuid,
            ${item.row.customerName},
            ${item.row.companyName?.trim() || null},
            ${item.row.phoneNumber},
            ${item.row.email?.trim() || null},
            ${item.row.location?.trim() || null},
            ${item.projectId}::uuid,
            ${item.row.requiredSoftware?.trim() || 'General Enquiry'},
            ${item.row.leadSource?.trim() || 'Excel Import'},
            ${item.enquiryDate}::date,
            ${item.status},
            ${item.row.remarks?.trim() || null},
            ${item.nextFollowUpDate}::date,
            ${item.assigneeId}::uuid,
            ${item.row.normalizedPhone},
            ${item.row.normalizedName},
            ${batchId}::uuid,
            'excel_import',
            ${user.id}::uuid,
            ${user.id}::uuid,
            ${assignedAtIso}::timestamptz,
            ${assignedAtIso}::timestamptz
          )
        `
      );

      if (item.assigneeId) {
        stmts.push(
          txn`
            INSERT INTO bda_assignment_history (
              customer_id, previous_assignee_id, new_assignee_id,
              assigned_by, assignment_type, upload_batch_id, notes, assigned_at
            )
            VALUES (
              ${item.customerId}::uuid,
              NULL,
              ${item.assigneeId}::uuid,
              ${user.id}::uuid,
              'round_robin',
              ${batchId}::uuid,
              ${`Excel import row ${item.row.rowNumber}`},
              ${assignedAtIso}::timestamptz
            )
          `
        );
      }

      if (item.row.remarks && item.row.remarks.trim()) {
        stmts.push(
          txn`
            INSERT INTO bda_customer_followups (
              customer_id, author_id, entry_type, note,
              follow_up_status, next_follow_up_date, created_at
            )
            VALUES (
              ${item.customerId}::uuid,
              ${user.id}::uuid,
              'follow_up',
              ${item.row.remarks.trim()},
              ${item.status},
              ${item.nextFollowUpDate}::date,
              ${assignedAtIso}::timestamptz
            )
          `
        );
      }
    });

    return stmts;
  });

  return {
    alreadyProcessed: false,
    batchId,
    fileName: input.fileName,
    totalRows: input.totalRows,
    importedCount: preparedInserts.length,
    updatedCount,
    skippedDuplicatesCount: totalExactDupes,
    distribution,
  };
}

// ─── EXCEL EXPORT (PRESERVED & SCOPED TO USER VISIBILITY) ───

export async function generateCustomersExcel(
  userId: string,
  userRole: string,
  options: {
    customerIds?: string[];
    filterParams?: ListCustomersParams;
  }
) {
  const { access } = await assertBdaPermission(
    userId,
    userRole,
    BDA_PERMISSIONS.EXCEL_EXPORT,
    'Forbidden: You do not have permission to export BDA customer Excel files.'
  );

  const conditions: any[] = [];
  const visibilityCondition = buildCustomerVisibilityCondition(
    userId,
    Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL])
  );
  if (visibilityCondition) {
    conditions.push(visibilityCondition);
  }

  if (options.customerIds && options.customerIds.length > 0) {
    conditions.push(inArray(bdaCustomers.id, options.customerIds));
  } else if (options.filterParams) {
    const params = options.filterParams;
    if (params.search && params.search.trim()) {
      const term = `%${params.search.trim()}%`;
      conditions.push(
        or(
          ilike(bdaCustomers.customerName, term),
          ilike(bdaCustomers.companyName, term),
          ilike(bdaCustomers.phoneNumber, term),
          ilike(bdaCustomers.email, term),
          ilike(bdaCustomers.requiredSoftware, term),
          ilike(projects.name, term)
        )
      );
    }
    if (params.status && params.status !== 'all') {
      conditions.push(eq(bdaCustomers.followUpStatus, params.status));
    }
    if (params.projectId && params.projectId !== 'all') {
      conditions.push(eq(bdaCustomers.projectId, params.projectId));
    }
    if (params.leadSource && params.leadSource !== 'all') {
      conditions.push(eq(bdaCustomers.leadSource, params.leadSource));
    }
    if (params.startDate) {
      conditions.push(sql`${bdaCustomers.enquiryDate} >= ${params.startDate}`);
    }
    if (params.endDate) {
      conditions.push(sql`${bdaCustomers.enquiryDate} <= ${params.endDate}`);
    }
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const creatorUser = db
    .select({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .as('creatorUser');

  const assigneeUser = db
    .select({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .as('assigneeUser');

  const records = await db
    .select({
      id: bdaCustomers.id,
      customerName: bdaCustomers.customerName,
      companyName: bdaCustomers.companyName,
      phoneNumber: bdaCustomers.phoneNumber,
      email: bdaCustomers.email,
      location: bdaCustomers.location,
      projectName: projects.name,
      departmentName: departments.name,
      requiredSoftware: bdaCustomers.requiredSoftware,
      leadSource: bdaCustomers.leadSource,
      enquiryDate: bdaCustomers.enquiryDate,
      followUpStatus: bdaCustomers.followUpStatus,
      remarks: bdaCustomers.remarks,
      nextFollowUpDate: bdaCustomers.nextFollowUpDate,
      assignedToName: assigneeUser.fullName,
      creatorName: creatorUser.fullName,
      updatedAt: bdaCustomers.updatedAt,
    })
    .from(bdaCustomers)
    .leftJoin(projects, eq(bdaCustomers.projectId, projects.id))
    .leftJoin(departments, eq(projects.departmentId, departments.id))
    .leftJoin(creatorUser, eq(bdaCustomers.createdBy, creatorUser.id))
    .leftJoin(assigneeUser, eq(bdaCustomers.assignedTo, assigneeUser.id))
    .where(whereClause)
    .orderBy(desc(bdaCustomers.enquiryDate), desc(bdaCustomers.createdAt));

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'WorkTrack BDA Module';
  workbook.lastModifiedBy = 'WorkTrack System';
  workbook.created = new Date();
  workbook.modified = new Date();

  const sheet = workbook.addWorksheet('BDA Customer Directory', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'Record ID', key: 'id', width: 38 },
    { header: 'Customer Name', key: 'customerName', width: 26 },
    { header: 'Company Name', key: 'companyName', width: 26 },
    { header: 'Phone Number', key: 'phoneNumber', width: 20 },
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Location', key: 'location', width: 22 },
    { header: 'Required Software / Service', key: 'requiredSoftware', width: 30 },
    { header: 'Associated Project', key: 'projectName', width: 26 },
    { header: 'Department', key: 'departmentName', width: 20 },
    { header: 'Lead Source', key: 'leadSource', width: 18 },
    { header: 'Enquiry Date', key: 'enquiryDate', width: 16 },
    { header: 'Status', key: 'followUpStatus', width: 22 },
    { header: 'Next Follow-up', key: 'nextFollowUpDate', width: 20 },
    { header: 'Remarks / Follow-up Notes', key: 'remarks', width: 40 },
    { header: 'Assigned To', key: 'assignedToName', width: 22 },
    { header: 'Created By', key: 'creatorName', width: 22 },
    { header: 'Last Updated', key: 'updatedAt', width: 22 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.height = 32;
  headerRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2A4A' } };
    cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF334E68' } },
      left: { style: 'thin', color: { argb: 'FF334E68' } },
      bottom: { style: 'medium', color: { argb: 'FF0B1D33' } },
      right: { style: 'thin', color: { argb: 'FF334E68' } },
    };
  });

  records.forEach((rec, idx) => {
    const isEven = idx % 2 === 0;
    const row = sheet.addRow({
      id: rec.id,
      customerName: rec.customerName,
      companyName: rec.companyName || '-',
      phoneNumber: rec.phoneNumber,
      email: rec.email || '-',
      location: rec.location || '-',
      requiredSoftware: rec.requiredSoftware,
      projectName: rec.projectName || '-',
      departmentName: rec.departmentName || '-',
      leadSource: rec.leadSource || '-',
      enquiryDate: rec.enquiryDate,
      followUpStatus: rec.followUpStatus,
      nextFollowUpDate: rec.nextFollowUpDate || '-',
      remarks: rec.remarks || '-',
      assignedToName: rec.assignedToName || 'Unassigned',
      creatorName: rec.creatorName || '-',
      updatedAt: rec.updatedAt ? new Date(rec.updatedAt).toISOString().split('T')[0] : '-',
    });

    row.height = 24;
    row.eachCell((cell, colNumber) => {
      cell.font = { name: 'Segoe UI', size: 10, color: { argb: 'FF1F2937' } };
      cell.alignment = { vertical: 'middle', horizontal: colNumber === 1 ? 'center' : 'left' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
      };
      if (isEven) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9FAFB' } };
      }
    });
  });

  return workbook;
}
