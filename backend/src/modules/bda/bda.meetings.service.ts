import crypto from 'node:crypto';
import { db, sql as neonSql } from '../../db/index.js';
import {
  bdaMeetings,
  bdaCustomers,
  departments,
  userDepartments,
  users,
} from '../../db/schema.js';
import { eq, and, or, asc, desc, ilike, inArray, sql } from 'drizzle-orm';
import {
  normalizePhone,
  normalizeMeetingTitle,
  generateMeetingDates,
  type MeetingScheduleMode,
  type RecurrencePattern,
} from './bda.helpers.js';
import { BDA_PERMISSIONS } from '../department-access/permission.catalog.js';
import { resolveUserBdaAccess } from '../department-access/department-access.service.js';

const BDA_DEPARTMENT_SLUG = 'bda';

/**
 * Verifies access to the shared BDA Meeting Schedule.
 * Allowed: Admin, BDA Managers, and BDA Employees.
 * Blocked: Non-BDA employees/managers.
 */
export async function assertBdaMeetingAccess(userId: string, userRole: string): Promise<boolean> {
  if (userRole === 'admin') return true;

  const [bdaDept] = await db
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.slug, BDA_DEPARTMENT_SLUG))
    .limit(1);

  if (!bdaDept) {
    throw { status: 404, message: 'BDA department not found' };
  }

  const [assigned] = await db
    .select({ id: userDepartments.id })
    .from(userDepartments)
    .where(
      and(
        eq(userDepartments.userId, userId),
        eq(userDepartments.departmentId, bdaDept.id)
      )
    )
    .limit(1);

  if (!assigned) {
    throw {
      status: 403,
      message: 'Forbidden: You do not have access to the BDA Meeting Schedule',
    };
  }

  return true;
}

export interface ListMeetingsParams {
  search?: string;
  startDate?: string;
  endDate?: string;
  scheduleMode?: string;
  onlyUpcoming?: boolean;
  page?: number;
  limit?: number;
}

export async function listMeetings(
  userId: string,
  userRole: string,
  params: ListMeetingsParams
) {
  await assertBdaMeetingAccess(userId, userRole);

  if (userRole !== 'admin') {
    const access = await resolveUserBdaAccess(
      userId,
      userRole as 'admin' | 'manager' | 'employee'
    );
    if (!access?.permissions[BDA_PERMISSIONS.MEETINGS_VIEW]) {
      throw {
        status: 403,
        message: 'Forbidden: You do not have permission to view the BDA Meeting Schedule',
      };
    }
  }

  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(params.limit) || 50));
  const offset = (page - 1) * limit;

  const conditions: any[] = [];

  if (params.search && params.search.trim()) {
    const term = `%${params.search.trim()}%`;
    conditions.push(
      or(
        ilike(bdaMeetings.clientName, term),
        ilike(bdaMeetings.clientPhone, term),
        ilike(bdaMeetings.meetingTitle, term),
        ilike(bdaMeetings.notes, term),
        ilike(users.fullName, term)
      )
    );
  }

  if (params.startDate) {
    conditions.push(sql`${bdaMeetings.meetingDate} >= ${params.startDate}`);
  }
  if (params.endDate) {
    conditions.push(sql`${bdaMeetings.meetingDate} <= ${params.endDate}`);
  }
  if (params.scheduleMode && params.scheduleMode !== 'all') {
    conditions.push(eq(bdaMeetings.scheduleMode, params.scheduleMode));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(bdaMeetings)
    .innerJoin(users, eq(bdaMeetings.createdBy, users.id))
    .where(whereClause);

  const totalCount = Number(count || 0);

  const items = await db
    .select({
      id: bdaMeetings.id,
      customerId: bdaMeetings.customerId,
      clientName: bdaMeetings.clientName,
      clientPhone: bdaMeetings.clientPhone,
      meetingTitle: bdaMeetings.meetingTitle,
      meetingDate: bdaMeetings.meetingDate,
      meetingTime: bdaMeetings.meetingTime,
      notes: bdaMeetings.notes,
      scheduleMode: bdaMeetings.scheduleMode,
      seriesId: bdaMeetings.seriesId,
      createdBy: bdaMeetings.createdBy,
      creatorName: users.fullName,
      creatorUsername: users.username,
      creatorRole: users.role,
      createdAt: bdaMeetings.createdAt,
      updatedAt: bdaMeetings.updatedAt,
    })
    .from(bdaMeetings)
    .innerJoin(users, eq(bdaMeetings.createdBy, users.id))
    .where(whereClause)
    .orderBy(asc(bdaMeetings.meetingDate), asc(bdaMeetings.meetingTime), desc(bdaMeetings.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    items: items.map((m) => ({
      ...m,
      // Do not expose internal customer lead linkage details to Admin
      customerId: userRole === 'admin' ? null : m.customerId,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    })),
    pagination: {
      page,
      limit,
      totalCount,
      totalPages: Math.ceil(totalCount / limit) || 1,
    },
  };
}

export interface CreateMeetingsInput {
  customerId?: string | null;
  clientName: string;
  clientPhone: string;
  meetingTitle: string;
  meetingTime: string; // HH:MM
  notes?: string | null;
  scheduleMode: MeetingScheduleMode;
  meetingDate?: string;
  dates?: string[];
  recurrencePattern?: RecurrencePattern;
  startDate?: string;
  endDate?: string;
  weekdays?: number[];
}

export async function createMeetings(
  userId: string,
  userRole: string,
  input: CreateMeetingsInput
) {
  await assertBdaMeetingAccess(userId, userRole);

  let canViewAllCustomers = false;
  if (userRole !== 'admin') {
    const access = await resolveUserBdaAccess(
      userId,
      userRole as 'admin' | 'manager' | 'employee'
    );
    if (!access?.permissions[BDA_PERMISSIONS.MEETINGS_CREATE]) {
      throw {
        status: 403,
        message: 'Forbidden: You do not have permission to create BDA meetings',
      };
    }
    canViewAllCustomers = Boolean(access.permissions[BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL]);
  }

  const clientName = input.clientName.trim();
  const clientPhone = input.clientPhone.trim();
  const meetingTitle = input.meetingTitle.trim();
  const meetingTime = input.meetingTime.trim();
  const notes = input.notes?.trim() || null;

  const normalizedClientPhone = normalizePhone(clientPhone);
  if (normalizedClientPhone.length < 7) {
    throw { status: 422, message: 'Please provide a valid client phone number' };
  }

  const normalizedTitle = normalizeMeetingTitle(meetingTitle);
  if (!normalizedTitle) {
    throw { status: 422, message: 'Meeting title is required' };
  }

  // Validate optional customer linking (BDA members/managers only; Admin cannot access customer leads)
  let linkedCustomerId: string | null = null;
  if (input.customerId) {
    if (userRole === 'admin') {
      throw {
        status: 403,
        message: 'Admin users cannot link or manage BDA customer lead records',
      };
    }

    const [customer] = await db
      .select({
        id: bdaCustomers.id,
        assignedTo: bdaCustomers.assignedTo,
        createdBy: bdaCustomers.createdBy,
      })
      .from(bdaCustomers)
      .where(eq(bdaCustomers.id, input.customerId))
      .limit(1);

    if (!customer) {
      throw { status: 404, message: 'Selected customer record does not exist' };
    }

    if (
      !canViewAllCustomers &&
      customer.assignedTo !== userId &&
      !(customer.assignedTo === null && customer.createdBy === userId)
    ) {
      throw {
        status: 403,
        message: 'You can only link meetings to customers assigned to you',
      };
    }

    linkedCustomerId = customer.id;
  }

  // Generate individual dates according to mode (Asia/Kolkata calendar dates)
  const targetDates = generateMeetingDates({
    scheduleMode: input.scheduleMode,
    meetingDate: input.meetingDate,
    dates: input.dates,
    recurrencePattern: input.recurrencePattern,
    startDate: input.startDate,
    endDate: input.endDate,
    weekdays: input.weekdays,
  });

  // Check for existing duplicate meetings across the requested dates
  const existingDuplicates = await db
    .select({
      meetingDate: bdaMeetings.meetingDate,
    })
    .from(bdaMeetings)
    .where(
      and(
        inArray(bdaMeetings.meetingDate, targetDates),
        eq(bdaMeetings.meetingTime, meetingTime),
        eq(bdaMeetings.normalizedClientPhone, normalizedClientPhone),
        eq(bdaMeetings.normalizedTitle, normalizedTitle)
      )
    );

  const existingDateSet = new Set(existingDuplicates.map((r) => r.meetingDate));
  const datesToCreate = targetDates.filter((d) => !existingDateSet.has(d));
  const skippedDuplicateDates = targetDates.filter((d) => existingDateSet.has(d));

  if (datesToCreate.length === 0) {
    throw {
      status: 409,
      message:
        targetDates.length === 1
          ? `A duplicate meeting for "${clientName}" ("${meetingTitle}") already exists on ${targetDates[0]} at ${meetingTime}.`
          : `All ${targetDates.length} requested meeting date(s) already exist for "${clientName}" ("${meetingTitle}") at ${meetingTime}.`,
      skippedDuplicateDates,
    };
  }

  const seriesId =
    input.scheduleMode === 'one_time' ? null : crypto.randomUUID();

  // Insert all individual meeting rows atomically in a single transaction
  // with ON CONFLICT DO NOTHING as a database-level safety net against race conditions
  const txResults = await neonSql.transaction((txn) =>
    datesToCreate.map((dateStr) =>
      txn`
        INSERT INTO bda_meetings (
          customer_id,
          client_name,
          client_phone,
          normalized_client_phone,
          meeting_title,
          normalized_title,
          meeting_date,
          meeting_time,
          notes,
          schedule_mode,
          series_id,
          created_by
        )
        VALUES (
          ${linkedCustomerId}::uuid,
          ${clientName},
          ${clientPhone},
          ${normalizedClientPhone},
          ${meetingTitle},
          ${normalizedTitle},
          ${dateStr}::date,
          ${meetingTime},
          ${notes},
          ${input.scheduleMode},
          ${seriesId}::uuid,
          ${userId}::uuid
        )
        ON CONFLICT (meeting_date, meeting_time, normalized_client_phone, normalized_title)
        DO NOTHING
        RETURNING id
      `
    )
  );

  const createdIds = txResults
    .flat()
    .map((r: any) => r?.id)
    .filter(Boolean) as string[];

  if (createdIds.length === 0) {
    throw {
      status: 409,
      message: 'Duplicate meeting detected. No new meetings were created.',
    };
  }

  const createdMeetings = await db
    .select({
      id: bdaMeetings.id,
      customerId: bdaMeetings.customerId,
      clientName: bdaMeetings.clientName,
      clientPhone: bdaMeetings.clientPhone,
      meetingTitle: bdaMeetings.meetingTitle,
      meetingDate: bdaMeetings.meetingDate,
      meetingTime: bdaMeetings.meetingTime,
      notes: bdaMeetings.notes,
      scheduleMode: bdaMeetings.scheduleMode,
      seriesId: bdaMeetings.seriesId,
      createdBy: bdaMeetings.createdBy,
      creatorName: users.fullName,
      creatorUsername: users.username,
      creatorRole: users.role,
      createdAt: bdaMeetings.createdAt,
      updatedAt: bdaMeetings.updatedAt,
    })
    .from(bdaMeetings)
    .innerJoin(users, eq(bdaMeetings.createdBy, users.id))
    .where(inArray(bdaMeetings.id, createdIds))
    .orderBy(asc(bdaMeetings.meetingDate), asc(bdaMeetings.meetingTime));

  return {
    createdCount: createdMeetings.length,
    skippedDuplicateCount: skippedDuplicateDates.length,
    skippedDuplicateDates,
    seriesId,
    meetings: createdMeetings.map((m) => ({
      ...m,
      customerId: userRole === 'admin' ? null : m.customerId,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    })),
  };
}

export async function deleteMeeting(
  meetingId: string,
  userId: string,
  userRole: string
) {
  await assertBdaMeetingAccess(userId, userRole);

  const [existing] = await db
    .select()
    .from(bdaMeetings)
    .where(eq(bdaMeetings.id, meetingId))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Meeting record not found' };
  }

  let canManageAllMeetings = false;
  if (userRole !== 'admin') {
    const access = await resolveUserBdaAccess(
      userId,
      userRole as 'admin' | 'manager' | 'employee'
    );
    canManageAllMeetings = Boolean(access?.permissions[BDA_PERMISSIONS.MEETINGS_MANAGE]);
  }

  // Creator or user with delegated `bda.meetings.manage` (includes global BDA Managers) can delete
  if (existing.createdBy !== userId && !canManageAllMeetings) {
    throw {
      status: 403,
      message: 'Forbidden: You can only delete meetings you created',
    };
  }

  await db.delete(bdaMeetings).where(eq(bdaMeetings.id, meetingId));

  return { success: true, id: meetingId, message: 'Meeting deleted successfully' };
}
