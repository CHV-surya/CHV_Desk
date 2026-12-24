import { db } from '../../db/index.js';
import { dailyActivities, departments, users, projects, userDepartments } from '../../db/schema.js';
import { eq, and, lt, isNull, sql, desc, or, inArray } from 'drizzle-orm';
import { getTodayDateString, calculateWorkingDuration, formatTime12h } from '../../utils/date.js';
import { reverseGeocodeCoordinates } from '../../utils/geocode.js';

export interface AttendanceLocationInput {
  latitude: number;
  longitude: number;
  locationAccuracy: number;
  locationCapturedAt?: string;
}

export type JoinLocationInput = AttendanceLocationInput;

function assertValidAttendanceLocation(location: AttendanceLocationInput | undefined): void {
  if (
    !location ||
    typeof location.latitude !== 'number' ||
    typeof location.longitude !== 'number' ||
    typeof location.locationAccuracy !== 'number' ||
    !Number.isFinite(location.latitude) ||
    !Number.isFinite(location.longitude) ||
    !Number.isFinite(location.locationAccuracy) ||
    location.latitude < -90 ||
    location.latitude > 90 ||
    location.longitude < -180 ||
    location.longitude > 180 ||
    location.locationAccuracy < 0
  ) {
    throw {
      status: 422,
      message: 'Valid location coordinates are required to mark attendance.',
    };
  }
}

function resolveCapturedTimestamp(locationCapturedAt: string | undefined, now: Date): Date {
  if (locationCapturedAt) {
    const parsed = new Date(locationCapturedAt);
    if (!isNaN(parsed.getTime()) && Math.abs(now.getTime() - parsed.getTime()) <= 10 * 60 * 1000) {
      return parsed;
    }
  }
  return now;
}

export interface ActivityFilters {
  date?: string;
  month?: string; // YYYY-MM
  departmentId?: string;
  employeeId?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
  currentUserId: string;
  isAdmin: boolean;
  userRole?: 'admin' | 'manager' | 'employee';
}

let lastAutoEndCheckDateIST: string | null = null;
let autoEndInFlight: Promise<number> | null = null;

/**
 * Automatically ends any unclosed shift from a previous calendar day (work_date < today IST)
 * by setting end_time to 11:59 PM IST of that work_date, calculating working_minutes,
 * and marking status as 'completed'. Preserves join_time, notes, and location fields.
 */
export async function autoEndUnclosedPreviousShifts(): Promise<{
  closedCount: number;
  todayIST: string;
}> {
  const todayIST = getTodayDateString();

  const openPrevious = await db
    .select({
      id: dailyActivities.id,
      workDate: dailyActivities.workDate,
      joinTime: dailyActivities.joinTime,
    })
    .from(dailyActivities)
    .where(
      and(
        lt(dailyActivities.workDate, todayIST),
        eq(dailyActivities.status, 'working'),
        isNull(dailyActivities.endTime)
      )
    );

  if (openPrevious.length === 0) {
    lastAutoEndCheckDateIST = todayIST;
    return { closedCount: 0, todayIST };
  }

  const now = new Date();
  let closedCount = 0;

  for (const row of openPrevious) {
    if (!row.joinTime) continue;
    const endOfDayIST = new Date(`${row.workDate}T23:59:00+05:30`);
    const joinDate = new Date(row.joinTime);
    const effectiveEnd = endOfDayIST.getTime() >= joinDate.getTime() ? endOfDayIST : joinDate;
    const workingMinutes = Math.max(
      0,
      Math.floor((effectiveEnd.getTime() - joinDate.getTime()) / 60000)
    );

    await db
      .update(dailyActivities)
      .set({
        endTime: effectiveEnd,
        workingMinutes,
        status: 'completed',
        updatedAt: now,
      })
      .where(and(eq(dailyActivities.id, row.id), isNull(dailyActivities.endTime)));

    closedCount += 1;
  }

  lastAutoEndCheckDateIST = todayIST;
  return { closedCount, todayIST };
}

/**
 * Lightweight, once-per-IST-day safeguard so unclosed previous-day shifts are closed
 * even in local dev or if a cron run was delayed.
 */
export async function ensurePreviousShiftsAutoEnded(): Promise<void> {
  const todayIST = getTodayDateString();
  if (lastAutoEndCheckDateIST === todayIST) return;
  if (!autoEndInFlight) {
    autoEndInFlight = autoEndUnclosedPreviousShifts()
      .then((res) => res.closedCount)
      .catch(() => 0)
      .finally(() => {
        autoEndInFlight = null;
      });
  }
  await autoEndInFlight;
}

export async function listActivities(filters: ActivityFilters) {
  await ensurePreviousShiftsAutoEnded();

  const {
    date,
    month,
    departmentId,
    employeeId,
    status,
    search,
    page = 1,
    limit = 100,
    currentUserId,
    isAdmin,
    userRole,
  } = filters;

  const offset = (page - 1) * limit;
  const conditions = [];

  // Role-based visibility scoping
  if (userRole === 'manager' && !isAdmin) {
    // Manager: scoped to assigned departments
    const managerDepts = await db
      .select({ departmentId: userDepartments.departmentId })
      .from(userDepartments)
      .where(eq(userDepartments.userId, currentUserId));
    const managerDeptIds = managerDepts.map((d) => d.departmentId);

    if (managerDeptIds.length === 0) {
      return [];
    }

    if (departmentId && departmentId !== 'all') {
      if (!managerDeptIds.includes(departmentId)) {
        throw { status: 403, message: 'Access denied: You are not assigned to this department' };
      }
      conditions.push(eq(dailyActivities.departmentId, departmentId));
    } else {
      conditions.push(inArray(dailyActivities.departmentId, managerDeptIds)!);
    }

    if (employeeId && employeeId !== 'all') {
      conditions.push(eq(dailyActivities.employeeId, employeeId));
    }
  } else if (!isAdmin) {
    // Regular employee can only view their own activities
    conditions.push(eq(dailyActivities.employeeId, currentUserId));
    if (departmentId && departmentId !== 'all') {
      conditions.push(eq(dailyActivities.departmentId, departmentId));
    }
  } else {
    // Admin: full access
    if (employeeId && employeeId !== 'all') {
      conditions.push(eq(dailyActivities.employeeId, employeeId));
    }
    if (departmentId && departmentId !== 'all') {
      conditions.push(eq(dailyActivities.departmentId, departmentId));
    }
  }

  if (status && status !== 'all') {
    conditions.push(eq(dailyActivities.status, status as any));
  }

  if (search && search.trim()) {
    const term = `%${search.trim().toLowerCase()}%`;
    conditions.push(
      or(
        sql`LOWER(${users.fullName}) LIKE ${term}`,
        sql`LOWER(${dailyActivities.notes}) LIKE ${term}`,
        sql`LOWER(${departments.name}) LIKE ${term}`
      )
    );
  }

  const rows = await db
    .select({
      id: dailyActivities.id,
      employeeId: dailyActivities.employeeId,
      employeeName: users.fullName,
      employeeUsername: users.username,
      departmentId: dailyActivities.departmentId,
      departmentName: departments.name,
      departmentColor: departments.accentColor,
      projectId: dailyActivities.projectId,
      projectName: projects.name,
      workDate: dailyActivities.workDate,
      joinTime: dailyActivities.joinTime,
      endTime: dailyActivities.endTime,
      workingMinutes: dailyActivities.workingMinutes,
      notes: dailyActivities.notes,
      status: dailyActivities.status,
      latitude: dailyActivities.latitude,
      longitude: dailyActivities.longitude,
      locationAccuracy: dailyActivities.locationAccuracy,
      locationCapturedAt: dailyActivities.locationCapturedAt,
      locationLabel: dailyActivities.locationLabel,
      locationAddress: dailyActivities.locationAddress,
      endLatitude: dailyActivities.endLatitude,
      endLongitude: dailyActivities.endLongitude,
      endLocationAccuracy: dailyActivities.endLocationAccuracy,
      endLocationCapturedAt: dailyActivities.endLocationCapturedAt,
      endLocationLabel: dailyActivities.endLocationLabel,
      endLocationAddress: dailyActivities.endLocationAddress,
      createdAt: dailyActivities.createdAt,
      updatedAt: dailyActivities.updatedAt,
    })
    .from(dailyActivities)
    .innerJoin(users, eq(dailyActivities.employeeId, users.id))
    .innerJoin(departments, eq(dailyActivities.departmentId, departments.id))
    .leftJoin(projects, eq(dailyActivities.projectId, projects.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(dailyActivities.workDate), desc(dailyActivities.joinTime))
    .limit(limit)
    .offset(offset);

  const canViewLocations = isAdmin || userRole === 'manager';

  return rows.map((r) => {
    const duration = calculateWorkingDuration(r.joinTime, r.endTime, r.status);
    return {
      id: r.id,
      employeeId: r.employeeId,
      employeeName: r.employeeName,
      employeeUsername: r.employeeUsername,
      departmentId: r.departmentId,
      departmentName: r.departmentName,
      departmentColor: r.departmentColor,
      projectId: r.projectId,
      projectName: r.projectName || 'General Task',
      date: r.workDate,
      joinTime: formatTime12h(r.joinTime),
      endTime: formatTime12h(r.endTime),
      joinTimestamp: r.joinTime?.toISOString() || null,
      endTimestamp: r.endTime?.toISOString() || null,
      workingMinutes: duration.minutes,
      workingHours: duration.formatted,
      status: r.status,
      notes: r.notes || '',
      updatedAt: r.updatedAt.toISOString(),
      ...(canViewLocations
        ? {
            latitude: r.latitude ?? null,
            longitude: r.longitude ?? null,
            locationAccuracy: r.locationAccuracy ?? null,
            locationCapturedAt: r.locationCapturedAt?.toISOString() ?? null,
            locationLabel: r.locationLabel ?? null,
            locationAddress: r.locationAddress ?? null,
            endLatitude: r.endLatitude ?? null,
            endLongitude: r.endLongitude ?? null,
            endLocationAccuracy: r.endLocationAccuracy ?? null,
            endLocationCapturedAt: r.endLocationCapturedAt?.toISOString() ?? null,
            endLocationLabel: r.endLocationLabel ?? null,
            endLocationAddress: r.endLocationAddress ?? null,
          }
        : {}),
    };
  });
}

export async function getTodayActivityForEmployee(employeeId: string, departmentId?: string) {
  const today = getTodayDateString();

  const conditions = [
    eq(dailyActivities.employeeId, employeeId),
    eq(dailyActivities.workDate, today),
  ];
  if (departmentId) {
    conditions.push(eq(dailyActivities.departmentId, departmentId));
  }

  let [act] = await db
    .select({
      id: dailyActivities.id,
      employeeId: dailyActivities.employeeId,
      employeeName: users.fullName,
      departmentId: dailyActivities.departmentId,
      departmentName: departments.name,
      projectId: dailyActivities.projectId,
      workDate: dailyActivities.workDate,
      joinTime: dailyActivities.joinTime,
      endTime: dailyActivities.endTime,
      workingMinutes: dailyActivities.workingMinutes,
      notes: dailyActivities.notes,
      status: dailyActivities.status,
      createdAt: dailyActivities.createdAt,
      updatedAt: dailyActivities.updatedAt,
    })
    .from(dailyActivities)
    .innerJoin(users, eq(dailyActivities.employeeId, users.id))
    .innerJoin(departments, eq(dailyActivities.departmentId, departments.id))
    .where(and(...conditions))
    .limit(1);

  // Fallback: If no activity for today's date yet, check if there is an active session from right before midnight that is still 'working'
  if (!act) {
    const activeConditions = [
      eq(dailyActivities.employeeId, employeeId),
      eq(dailyActivities.status, 'working'),
    ];
    if (departmentId) {
      activeConditions.push(eq(dailyActivities.departmentId, departmentId));
    }

    const [activeShift] = await db
      .select({
        id: dailyActivities.id,
        employeeId: dailyActivities.employeeId,
        employeeName: users.fullName,
        departmentId: dailyActivities.departmentId,
        departmentName: departments.name,
        projectId: dailyActivities.projectId,
        workDate: dailyActivities.workDate,
        joinTime: dailyActivities.joinTime,
        endTime: dailyActivities.endTime,
        workingMinutes: dailyActivities.workingMinutes,
        notes: dailyActivities.notes,
        status: dailyActivities.status,
        createdAt: dailyActivities.createdAt,
        updatedAt: dailyActivities.updatedAt,
      })
      .from(dailyActivities)
      .innerJoin(users, eq(dailyActivities.employeeId, users.id))
      .innerJoin(departments, eq(dailyActivities.departmentId, departments.id))
      .where(and(...activeConditions))
      .orderBy(desc(dailyActivities.workDate), desc(dailyActivities.joinTime))
      .limit(1);

    if (activeShift) {
      act = activeShift;
    }
  }

  if (!act) {
    return null;
  }

  const duration = calculateWorkingDuration(act.joinTime, act.endTime, act.status);

  return {
    id: act.id,
    employeeId: act.employeeId,
    employeeName: act.employeeName,
    departmentId: act.departmentId,
    departmentName: act.departmentName,
    projectId: act.projectId,
    date: act.workDate,
    joinTime: formatTime12h(act.joinTime),
    endTime: formatTime12h(act.endTime),
    joinTimestamp: act.joinTime?.toISOString() || null,
    endTimestamp: act.endTime?.toISOString() || null,
    workingMinutes: duration.minutes,
    workingHours: duration.formatted,
    status: act.status,
    notes: act.notes || '',
    updatedAt: act.updatedAt.toISOString(),
  };
}

export async function joinToday(
  employeeId: string,
  departmentId: string,
  location: AttendanceLocationInput
) {
  assertValidAttendanceLocation(location);

  const today = getTodayDateString();
  const now = new Date();

  // Validate employee belongs to department (or admin)
  const [assignment] = await db
    .select()
    .from(userDepartments)
    .where(
      and(
        eq(userDepartments.userId, employeeId),
        eq(userDepartments.departmentId, departmentId)
      )
    )
    .limit(1);

  const [user] = await db.select().from(users).where(eq(users.id, employeeId)).limit(1);
  if (!user) {
    throw { status: 404, message: 'Employee not found' };
  }

  if (user.role !== 'admin' && !assignment) {
    throw { status: 403, message: 'You are not assigned to this department' };
  }

  // Check if today's activity already exists
  const [existing] = await db
    .select()
    .from(dailyActivities)
    .where(
      and(
        eq(dailyActivities.employeeId, employeeId),
        eq(dailyActivities.workDate, today)
      )
    )
    .limit(1);

  if (existing && existing.joinTime) {
    throw {
      status: 400,
      message: `You have already joined today at ${formatTime12h(existing.joinTime)}. JOIN is permitted only once per day.`,
    };
  }

  // Validate locationCapturedAt within a sensible ±10 minute window of server time, else default to server time
  const capturedAt = resolveCapturedTimestamp(location.locationCapturedAt, now);

  // Best-effort reverse geocoding; never blocks or fails JOIN
  const geocoded = await reverseGeocodeCoordinates(location.latitude, location.longitude);

  let activityId: string;

  if (existing) {
    const [updated] = await db
      .update(dailyActivities)
      .set({
        departmentId,
        joinTime: now,
        status: 'working',
        latitude: location.latitude,
        longitude: location.longitude,
        locationAccuracy: location.locationAccuracy,
        locationCapturedAt: capturedAt,
        locationLabel: geocoded.label,
        locationAddress: geocoded.address,
        updatedAt: now,
      })
      .where(eq(dailyActivities.id, existing.id))
      .returning();
    activityId = updated.id;
  } else {
    const [created] = await db
      .insert(dailyActivities)
      .values({
        employeeId,
        departmentId,
        workDate: today,
        joinTime: now,
        status: 'working',
        workingMinutes: 0,
        notes: '',
        latitude: location.latitude,
        longitude: location.longitude,
        locationAccuracy: location.locationAccuracy,
        locationCapturedAt: capturedAt,
        locationLabel: geocoded.label,
        locationAddress: geocoded.address,
      })
      .returning();
    activityId = created.id;
  }

  void activityId;
  return getTodayActivityForEmployee(employeeId);
}

export async function endToday(
  employeeId: string,
  departmentId: string | undefined,
  location: AttendanceLocationInput
) {
  assertValidAttendanceLocation(location);

  const today = getTodayDateString();
  const now = new Date();

  const conditions = [
    eq(dailyActivities.employeeId, employeeId),
    eq(dailyActivities.workDate, today),
  ];
  if (departmentId) {
    conditions.push(eq(dailyActivities.departmentId, departmentId));
  }

  let [existing] = await db
    .select()
    .from(dailyActivities)
    .where(and(...conditions))
    .limit(1);

  // If no record found for today's date, check if there is an active 'working' session that crossed midnight
  if (!existing || !existing.joinTime) {
    const activeConditions = [
      eq(dailyActivities.employeeId, employeeId),
      eq(dailyActivities.status, 'working'),
    ];
    if (departmentId) {
      activeConditions.push(eq(dailyActivities.departmentId, departmentId));
    }

    const [activeSession] = await db
      .select()
      .from(dailyActivities)
      .where(and(...activeConditions))
      .orderBy(desc(dailyActivities.workDate), desc(dailyActivities.joinTime))
      .limit(1);

    if (activeSession && activeSession.joinTime) {
      existing = activeSession;
    }
  }

  if (!existing || !existing.joinTime) {
    throw {
      status: 400,
      message: 'You have not joined today yet. Please click JOIN first.',
    };
  }

  const capturedAt = resolveCapturedTimestamp(location.locationCapturedAt, now);

  // Best-effort reverse geocoding for END location; never blocks or fails END
  const geocoded = await reverseGeocodeCoordinates(location.latitude, location.longitude);

  // Calculate working minutes from joinTime to current end timestamp
  const duration = calculateWorkingDuration(existing.joinTime, now, 'completed');

  // Update END fields only — strictly preserves JOIN location columns and notes
  await db
    .update(dailyActivities)
    .set({
      endTime: now,
      status: 'completed',
      workingMinutes: duration.minutes,
      endLatitude: location.latitude,
      endLongitude: location.longitude,
      endLocationAccuracy: location.locationAccuracy,
      endLocationCapturedAt: capturedAt,
      endLocationLabel: geocoded.label,
      endLocationAddress: geocoded.address,
      updatedAt: now,
    })
    .where(eq(dailyActivities.id, existing.id));

  return getTodayActivityForEmployee(employeeId, departmentId);
}

export async function updateDailyNotes(
  activityId: string,
  notes: string,
  userId: string,
  isAdmin: boolean
) {
  const [existing] = await db
    .select()
    .from(dailyActivities)
    .where(eq(dailyActivities.id, activityId))
    .limit(1);

  if (!existing) {
    throw { status: 404, message: 'Activity record not found' };
  }

  if (!isAdmin && existing.employeeId !== userId) {
    throw { status: 403, message: 'You are not allowed to edit another employee’s notes' };
  }

  const [updated] = await db
    .update(dailyActivities)
    .set({
      notes: notes.trim(),
      updatedAt: new Date(),
    })
    .where(eq(dailyActivities.id, activityId))
    .returning();

  return {
    id: updated.id,
    notes: updated.notes,
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export async function saveNotesForToday(
  employeeId: string,
  departmentId: string,
  notes: string
) {
  const today = getTodayDateString();
  const now = new Date();

  const [existing] = await db
    .select()
    .from(dailyActivities)
    .where(
      and(
        eq(dailyActivities.employeeId, employeeId),
        eq(dailyActivities.workDate, today)
      )
    )
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(dailyActivities)
      .set({
        notes: notes.trim(),
        updatedAt: now,
      })
      .where(eq(dailyActivities.id, existing.id))
      .returning();

    return {
      id: updated.id,
      notes: updated.notes,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  // Create record if not joined yet
  const [created] = await db
    .insert(dailyActivities)
    .values({
      employeeId,
      departmentId,
      workDate: today,
      status: 'not_joined',
      workingMinutes: 0,
      notes: notes.trim(),
    })
    .returning();

  return {
    id: created.id,
    notes: created.notes,
    updatedAt: created.updatedAt.toISOString(),
  };
}

