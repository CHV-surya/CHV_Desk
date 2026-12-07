import { db } from '../../db/index.js';
import { leaveRequests, users, departments, userDepartments } from '../../db/schema.js';
import { eq, and, desc, inArray, lte, gte, sql } from 'drizzle-orm';

export type LeaveStatus = 'pending' | 'approved' | 'rejected';

export interface LeaveRequestDto {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeUsername: string;
  employeeRole: 'admin' | 'manager' | 'employee';
  departmentNames: string[];
  departmentName: string;
  startDate: string;
  endDate: string;
  note: string;
  status: LeaveStatus;
  createdAt: string;
  decisionAt: string | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidCalendarDate(dateStr: string): boolean {
  if (!ISO_DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

async function getDepartmentsByUserIds(userIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (userIds.length === 0) return map;

  const rows = await db
    .select({
      userId: userDepartments.userId,
      departmentName: departments.name,
    })
    .from(userDepartments)
    .innerJoin(departments, eq(userDepartments.departmentId, departments.id))
    .where(inArray(userDepartments.userId, userIds));

  for (const row of rows) {
    const existing = map.get(row.userId) ?? [];
    if (!existing.includes(row.departmentName)) {
      existing.push(row.departmentName);
    }
    map.set(row.userId, existing);
  }

  return map;
}

export async function createLeaveRequest(
  employeeId: string,
  input: { startDate: string; endDate: string; note: string }
): Promise<LeaveRequestDto> {
  const startDate = input.startDate.trim();
  const endDate = input.endDate.trim();
  const note = input.note.trim();

  if (!isValidCalendarDate(startDate) || !isValidCalendarDate(endDate)) {
    throw { status: 422, message: 'Please select valid From Date and To Date values.' };
  }

  if (endDate < startDate) {
    throw { status: 422, message: 'To Date cannot be earlier than From Date.' };
  }

  if (!note) {
    throw { status: 422, message: 'Please provide a short note or reason for your leave.' };
  }

  const [employee] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      username: users.username,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, employeeId))
    .limit(1);

  if (!employee) {
    throw { status: 404, message: 'Employee account not found.' };
  }

  // Prevent duplicate or overlapping pending/approved leave requests for the same employee
  const [overlapping] = await db
    .select({
      id: leaveRequests.id,
      startDate: leaveRequests.startDate,
      endDate: leaveRequests.endDate,
      status: leaveRequests.status,
    })
    .from(leaveRequests)
    .where(
      and(
        eq(leaveRequests.employeeId, employeeId),
        inArray(leaveRequests.status, ['pending', 'approved']),
        lte(leaveRequests.startDate, endDate),
        gte(leaveRequests.endDate, startDate)
      )
    )
    .limit(1);

  if (overlapping) {
    const rangeLabel =
      overlapping.startDate === overlapping.endDate
        ? overlapping.startDate
        : `${overlapping.startDate} to ${overlapping.endDate}`;
    throw {
      status: 409,
      message: `You already have a ${overlapping.status} leave request overlapping these dates (${rangeLabel}).`,
    };
  }

  const [created] = await db
    .insert(leaveRequests)
    .values({
      employeeId,
      startDate,
      endDate,
      note,
      status: 'pending',
    })
    .returning();

  const deptMap = await getDepartmentsByUserIds([employeeId]);
  const deptNames = deptMap.get(employeeId) ?? [];

  return {
    id: created.id,
    employeeId: created.employeeId,
    employeeName: employee.fullName,
    employeeUsername: employee.username,
    employeeRole: employee.role,
    departmentNames: deptNames,
    departmentName: deptNames.length > 0 ? deptNames.join(', ') : 'Unassigned',
    startDate: created.startDate,
    endDate: created.endDate,
    note: created.note,
    status: created.status,
    createdAt: created.createdAt.toISOString(),
    decisionAt: created.decisionAt ? created.decisionAt.toISOString() : null,
  };
}

export async function listMyLeaveRequests(employeeId: string): Promise<LeaveRequestDto[]> {
  const rows = await db
    .select({
      id: leaveRequests.id,
      employeeId: leaveRequests.employeeId,
      employeeName: users.fullName,
      employeeUsername: users.username,
      employeeRole: users.role,
      startDate: leaveRequests.startDate,
      endDate: leaveRequests.endDate,
      note: leaveRequests.note,
      status: leaveRequests.status,
      createdAt: leaveRequests.createdAt,
      decisionAt: leaveRequests.decisionAt,
    })
    .from(leaveRequests)
    .innerJoin(users, eq(leaveRequests.employeeId, users.id))
    .where(eq(leaveRequests.employeeId, employeeId))
    .orderBy(desc(leaveRequests.createdAt));

  const deptMap = await getDepartmentsByUserIds(rows.length > 0 ? [employeeId] : []);
  const deptNames = deptMap.get(employeeId) ?? [];

  return rows.map((r) => ({
    id: r.id,
    employeeId: r.employeeId,
    employeeName: r.employeeName,
    employeeUsername: r.employeeUsername,
    employeeRole: r.employeeRole,
    departmentNames: deptNames,
    departmentName: deptNames.length > 0 ? deptNames.join(', ') : 'Unassigned',
    startDate: r.startDate,
    endDate: r.endDate,
    note: r.note,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    decisionAt: r.decisionAt ? r.decisionAt.toISOString() : null,
  }));
}

export async function listAllLeaveRequests(statusFilter?: string): Promise<LeaveRequestDto[]> {
  const conditions = [];
  if (
    statusFilter &&
    statusFilter !== 'all' &&
    (statusFilter === 'pending' || statusFilter === 'approved' || statusFilter === 'rejected')
  ) {
    conditions.push(eq(leaveRequests.status, statusFilter));
  }

  const rows = await db
    .select({
      id: leaveRequests.id,
      employeeId: leaveRequests.employeeId,
      employeeName: users.fullName,
      employeeUsername: users.username,
      employeeRole: users.role,
      startDate: leaveRequests.startDate,
      endDate: leaveRequests.endDate,
      note: leaveRequests.note,
      status: leaveRequests.status,
      createdAt: leaveRequests.createdAt,
      decisionAt: leaveRequests.decisionAt,
    })
    .from(leaveRequests)
    .innerJoin(users, eq(leaveRequests.employeeId, users.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      sql`CASE WHEN ${leaveRequests.status} = 'pending' THEN 0 ELSE 1 END ASC`,
      desc(leaveRequests.createdAt)
    );

  const uniqueEmployeeIds = Array.from(new Set(rows.map((r) => r.employeeId)));
  const deptMap = await getDepartmentsByUserIds(uniqueEmployeeIds);

  return rows.map((r) => {
    const deptNames = deptMap.get(r.employeeId) ?? [];
    return {
      id: r.id,
      employeeId: r.employeeId,
      employeeName: r.employeeName,
      employeeUsername: r.employeeUsername,
      employeeRole: r.employeeRole,
      departmentNames: deptNames,
      departmentName: deptNames.length > 0 ? deptNames.join(', ') : 'Unassigned',
      startDate: r.startDate,
      endDate: r.endDate,
      note: r.note,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      decisionAt: r.decisionAt ? r.decisionAt.toISOString() : null,
    };
  });
}

export async function decideLeaveRequest(
  leaveId: string,
  decision: 'approved' | 'rejected'
): Promise<LeaveRequestDto> {
  if (!UUID_REGEX.test(leaveId)) {
    throw { status: 400, message: 'Invalid leave request ID.' };
  }

  const [existing] = await db
    .select({
      id: leaveRequests.id,
      employeeId: leaveRequests.employeeId,
      status: leaveRequests.status,
    })
    .from(leaveRequests)
    .where(eq(leaveRequests.id, leaveId))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Leave request not found.' };
  }

  if (existing.status !== 'pending') {
    throw {
      status: 409,
      message: `This leave request has already been ${existing.status} and cannot be decided again.`,
    };
  }

  const now = new Date();

  // Atomic guard against concurrent double-processing
  const [updated] = await db
    .update(leaveRequests)
    .set({
      status: decision,
      decisionAt: now,
    })
    .where(and(eq(leaveRequests.id, leaveId), eq(leaveRequests.status, 'pending')))
    .returning();

  if (!updated) {
    throw {
      status: 409,
      message: 'This leave request has already been processed.',
    };
  }

  const [employee] = await db
    .select({
      fullName: users.fullName,
      username: users.username,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, updated.employeeId))
    .limit(1);

  const deptMap = await getDepartmentsByUserIds([updated.employeeId]);
  const deptNames = deptMap.get(updated.employeeId) ?? [];

  return {
    id: updated.id,
    employeeId: updated.employeeId,
    employeeName: employee?.fullName ?? 'Unknown',
    employeeUsername: employee?.username ?? '',
    employeeRole: employee?.role ?? 'employee',
    departmentNames: deptNames,
    departmentName: deptNames.length > 0 ? deptNames.join(', ') : 'Unassigned',
    startDate: updated.startDate,
    endDate: updated.endDate,
    note: updated.note,
    status: updated.status,
    createdAt: updated.createdAt.toISOString(),
    decisionAt: updated.decisionAt ? updated.decisionAt.toISOString() : null,
  };
}

export async function deleteLeaveRequestById(leaveId: string): Promise<{ deletedId: string }> {
  if (!UUID_REGEX.test(leaveId)) {
    throw { status: 400, message: 'Invalid leave request ID.' };
  }

  const deleted = await db
    .delete(leaveRequests)
    .where(eq(leaveRequests.id, leaveId))
    .returning({ id: leaveRequests.id });

  if (deleted.length === 0) {
    throw { status: 404, message: 'Leave request not found.' };
  }

  return { deletedId: deleted[0].id };
}

export async function clearAllLeaveRequests(): Promise<{ deletedCount: number }> {
  const deleted = await db
    .delete(leaveRequests)
    .returning({ id: leaveRequests.id });

  return { deletedCount: deleted.length };
}
