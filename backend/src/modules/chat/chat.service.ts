import { db, sql as neonSql } from '../../db/index.js';
import {
  chatRooms,
  chatMessages,
  chatReadStates,
  chatSettings,
  chatDeletionAudits,
  departments,
  userDepartments,
  users,
} from '../../db/schema.js';
import { eq, and, isNull, desc, asc, lt, gt, or, inArray, sql } from 'drizzle-orm';
import { getTodayDateString } from '../../utils/date.js';
import { ALLOWED_RETENTION_DAYS, uuidSchema } from './chat.validation.js';

export type UserRole = 'admin' | 'manager' | 'employee';

export interface AuthorizedRoom {
  id: string;
  departmentId: string;
  departmentName: string;
  departmentSlug: string;
  departmentColor: string;
  isActive: boolean;
  createdAt: string;
  memberCount: number;
  unreadCount: number;
  lastMessage: {
    id: string;
    message: string;
    senderName: string;
    createdAt: string;
  } | null;
}

export interface ChatMessageDTO {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  message: string;
  createdAt: string;
  updatedAt: string | null;
  canDelete: boolean;
}

/**
 * Ensures a single chat room exists for a department.
 * Safe under concurrency via UNIQUE(department_id) + ON CONFLICT DO NOTHING.
 */
export async function ensureDepartmentChatRoom(departmentId: string) {
  await db
    .insert(chatRooms)
    .values({ departmentId, isActive: true })
    .onConflictDoNothing({ target: chatRooms.departmentId });

  const [room] = await db
    .select()
    .from(chatRooms)
    .where(eq(chatRooms.departmentId, departmentId))
    .limit(1);

  return room;
}

/**
 * Ensures chat rooms exist for a list of department IDs without duplicates.
 */
async function ensureRoomsForDepartments(departmentIds: string[]): Promise<void> {
  if (departmentIds.length === 0) return;
  await db
    .insert(chatRooms)
    .values(departmentIds.map((departmentId) => ({ departmentId, isActive: true })))
    .onConflictDoNothing({ target: chatRooms.departmentId });
}

/**
 * Returns active department IDs that the user is authorized to access.
 * Admin: all active departments.
 * Manager / Employee: only active departments assigned via user_departments.
 */
async function getAuthorizedActiveDepartmentIds(
  userId: string,
  role: UserRole
): Promise<string[]> {
  if (role === 'admin') {
    const activeDepts = await db
      .select({ id: departments.id })
      .from(departments)
      .where(eq(departments.isActive, true));
    return activeDepts.map((d) => d.id);
  }

  const assignedDepts = await db
    .select({ id: departments.id })
    .from(userDepartments)
    .innerJoin(departments, eq(userDepartments.departmentId, departments.id))
    .where(and(eq(userDepartments.userId, userId), eq(departments.isActive, true)));

  return assignedDepts.map((d) => d.id);
}

/**
 * Strictly verifies that a chat room exists and that the authenticated user has access.
 * Throws 400 (invalid UUID), 404 (room not found), or 403 (unauthorized department).
 */
export async function assertRoomAccess(roomId: string, userId: string, role: UserRole) {
  if (!uuidSchema.safeParse(roomId).success) {
    throw { status: 400, message: 'Invalid chat room ID format' };
  }

  const [roomRow] = await db
    .select({
      roomId: chatRooms.id,
      roomIsActive: chatRooms.isActive,
      departmentId: departments.id,
      departmentName: departments.name,
      departmentIsActive: departments.isActive,
    })
    .from(chatRooms)
    .innerJoin(departments, eq(chatRooms.departmentId, departments.id))
    .where(eq(chatRooms.id, roomId))
    .limit(1);

  if (!roomRow) {
    throw { status: 404, message: 'Chat room not found' };
  }

  if (!roomRow.roomIsActive || !roomRow.departmentIsActive) {
    throw { status: 403, message: 'This department chat is currently inactive' };
  }

  if (role !== 'admin') {
    const [membership] = await db
      .select({ id: userDepartments.id })
      .from(userDepartments)
      .where(
        and(
          eq(userDepartments.userId, userId),
          eq(userDepartments.departmentId, roomRow.departmentId)
        )
      )
      .limit(1);

    if (!membership) {
      throw {
        status: 403,
        message: 'Access denied. You do not belong to this department.',
      };
    }
  }

  return roomRow;
}

/**
 * Computes unread message counts per room for a given user across a list of room IDs.
 */
async function fetchUnreadCountsForRooms(
  userId: string,
  roomIds: string[]
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  if (roomIds.length === 0) return counts;

  const rows = await neonSql`
    SELECT
      r.id AS room_id,
      COUNT(m.id)::int AS unread_count
    FROM chat_rooms r
    LEFT JOIN chat_read_states rs
      ON rs.room_id = r.id AND rs.user_id = ${userId}::uuid
    LEFT JOIN chat_messages m
      ON m.room_id = r.id
      AND m.deleted_at IS NULL
      AND m.sender_id <> ${userId}::uuid
      AND (rs.last_read_at IS NULL OR m.created_at > rs.last_read_at)
    WHERE r.id = ANY(${roomIds}::uuid[])
    GROUP BY r.id
  `;

  for (const roomId of roomIds) {
    counts[roomId] = 0;
  }
  for (const row of rows as Array<{ room_id: string; unread_count: number }>) {
    counts[row.room_id] = Number(row.unread_count) || 0;
  }

  return counts;
}

/**
 * Lists all department chat rooms the authenticated user is authorized to access.
 * Automatically provisions missing chat rooms for active authorized departments.
 */
export async function listAuthorizedRooms(
  userId: string,
  role: UserRole
): Promise<AuthorizedRoom[]> {
  const authorizedDeptIds = await getAuthorizedActiveDepartmentIds(userId, role);
  if (authorizedDeptIds.length === 0) {
    return [];
  }

  // Ensure every authorized active department has a chat room
  await ensureRoomsForDepartments(authorizedDeptIds);

  const roomRows = await db
    .select({
      id: chatRooms.id,
      departmentId: departments.id,
      departmentName: departments.name,
      departmentSlug: departments.slug,
      departmentColor: departments.accentColor,
      isActive: chatRooms.isActive,
      createdAt: chatRooms.createdAt,
    })
    .from(chatRooms)
    .innerJoin(departments, eq(chatRooms.departmentId, departments.id))
    .where(
      and(
        inArray(chatRooms.departmentId, authorizedDeptIds),
        eq(chatRooms.isActive, true),
        eq(departments.isActive, true)
      )
    )
    .orderBy(asc(departments.name));

  if (roomRows.length === 0) return [];

  const roomIds = roomRows.map((r) => r.id);

  // Batch fetch unread counts, last messages, and member counts in parallel
  const [unreadMap, lastMessageRows, memberCountRows] = await Promise.all([
    fetchUnreadCountsForRooms(userId, roomIds),
    neonSql`
      SELECT DISTINCT ON (m.room_id)
        m.room_id,
        m.id,
        m.message,
        m.created_at,
        u.full_name AS sender_name
      FROM chat_messages m
      INNER JOIN users u ON u.id = m.sender_id
      WHERE m.room_id = ANY(${roomIds}::uuid[])
        AND m.deleted_at IS NULL
      ORDER BY m.room_id, m.created_at DESC, m.id DESC
    `,
    db
      .select({
        departmentId: userDepartments.departmentId,
        count: sql<number>`count(distinct ${userDepartments.userId})::int`,
      })
      .from(userDepartments)
      .where(inArray(userDepartments.departmentId, authorizedDeptIds))
      .groupBy(userDepartments.departmentId),
  ]);

  const lastMessageMap = new Map<
    string,
    { id: string; message: string; senderName: string; createdAt: string }
  >();
  for (const row of lastMessageRows as Array<{
    room_id: string;
    id: string;
    message: string;
    created_at: Date | string;
    sender_name: string;
  }>) {
    lastMessageMap.set(row.room_id, {
      id: row.id,
      message: row.message,
      senderName: row.sender_name,
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : new Date(row.created_at).toISOString(),
    });
  }

  const memberCountMap = new Map<string, number>();
  for (const row of memberCountRows) {
    memberCountMap.set(row.departmentId, Number(row.count) || 0);
  }

  const formatted: AuthorizedRoom[] = roomRows.map((r) => ({
    id: r.id,
    departmentId: r.departmentId,
    departmentName: r.departmentName,
    departmentSlug: r.departmentSlug,
    departmentColor: r.departmentColor,
    isActive: r.isActive,
    createdAt: r.createdAt.toISOString(),
    memberCount: memberCountMap.get(r.departmentId) || 0,
    unreadCount: unreadMap[r.id] || 0,
    lastMessage: lastMessageMap.get(r.id) || null,
  }));

  // Sort by most recent activity first, then alphabetically by department name
  formatted.sort((a, b) => {
    if (a.lastMessage && b.lastMessage) {
      return (
        new Date(b.lastMessage.createdAt).getTime() -
        new Date(a.lastMessage.createdAt).getTime()
      );
    }
    if (a.lastMessage) return -1;
    if (b.lastMessage) return 1;
    return a.departmentName.localeCompare(b.departmentName);
  });

  return formatted;
}

/**
 * Parses a cursor of format "<ISO_TIMESTAMP>|<UUID>"
 */
function parseCursor(cursor: string): { timestamp: Date; id: string } {
  const sepIdx = cursor.lastIndexOf('|');
  if (sepIdx <= 0) {
    throw { status: 400, message: 'Invalid pagination cursor format' };
  }
  const isoStr = cursor.slice(0, sepIdx);
  const id = cursor.slice(sepIdx + 1);
  const timestamp = new Date(isoStr);
  if (isNaN(timestamp.getTime()) || !uuidSchema.safeParse(id).success) {
    throw { status: 400, message: 'Invalid pagination cursor values' };
  }
  return { timestamp, id };
}

/**
 * Fetches messages for a room.
 * - With `after`: incremental polling mode (fetches only messages newer than `after` / `afterId`
 *   plus IDs of messages soft-deleted since `syncSince` without exposing deleted content).
 * - Without `after`: cursor-based pagination (initial load or older messages via `before`).
 * Always returns messages in chronological order (oldest -> newest).
 */
export async function getRoomMessages(
  roomId: string,
  userId: string,
  role: UserRole,
  options: {
    limit?: number;
    before?: string;
    after?: string;
    afterId?: string;
    syncSince?: string;
  }
) {
  await assertRoomAccess(roomId, userId, role);

  const limit = Math.min(Math.max(options.limit || 30, 1), 100);
  const serverTime = new Date().toISOString();

  // Incremental Polling Mode
  if (options.after) {
    const afterDate = new Date(options.after);
    if (isNaN(afterDate.getTime())) {
      throw { status: 400, message: 'Invalid "after" timestamp format' };
    }

    const afterCondition = options.afterId
      ? or(
          gt(chatMessages.createdAt, afterDate),
          and(eq(chatMessages.createdAt, afterDate), gt(chatMessages.id, options.afterId))
        )
      : gt(chatMessages.createdAt, afterDate);

    const newRows = await db
      .select({
        id: chatMessages.id,
        roomId: chatMessages.roomId,
        senderId: chatMessages.senderId,
        senderName: users.fullName,
        senderRole: users.role,
        message: chatMessages.message,
        createdAt: chatMessages.createdAt,
        updatedAt: chatMessages.updatedAt,
      })
      .from(chatMessages)
      .innerJoin(users, eq(chatMessages.senderId, users.id))
      .where(
        and(
          eq(chatMessages.roomId, roomId),
          isNull(chatMessages.deletedAt),
          afterCondition
        )
      )
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id))
      .limit(limit);

    // Fetch IDs only of messages soft-deleted since syncSince (or afterDate) so open clients remove them
    let deletedMessageIds: string[] = [];
    const deletedCutoff = options.syncSince ? new Date(options.syncSince) : afterDate;
    if (!isNaN(deletedCutoff.getTime())) {
      const deletedRows = await db
        .select({ id: chatMessages.id })
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.roomId, roomId),
            gt(chatMessages.deletedAt, deletedCutoff)
          )
        );
      deletedMessageIds = deletedRows.map((r) => r.id);
    }

    const messages: ChatMessageDTO[] = newRows.map((row) => ({
      id: row.id,
      roomId: row.roomId,
      senderId: row.senderId,
      senderName: row.senderName,
      senderRole: row.senderRole as UserRole,
      message: row.message,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
      canDelete: role === 'admin' || row.senderId === userId,
    }));

    return {
      messages,
      deletedMessageIds,
      hasMore: false,
      nextCursor: null,
      serverTime,
    };
  }

  // Initial Load / Older Messages Cursor Pagination Mode
  const conditions = [eq(chatMessages.roomId, roomId), isNull(chatMessages.deletedAt)];

  if (options.before) {
    const cursor = parseCursor(options.before);
    conditions.push(
      or(
        lt(chatMessages.createdAt, cursor.timestamp),
        and(eq(chatMessages.createdAt, cursor.timestamp), lt(chatMessages.id, cursor.id))
      )!
    );
  }

  const rowsDesc = await db
    .select({
      id: chatMessages.id,
      roomId: chatMessages.roomId,
      senderId: chatMessages.senderId,
      senderName: users.fullName,
      senderRole: users.role,
      message: chatMessages.message,
      createdAt: chatMessages.createdAt,
      updatedAt: chatMessages.updatedAt,
    })
    .from(chatMessages)
    .innerJoin(users, eq(chatMessages.senderId, users.id))
    .where(and(...conditions))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(limit + 1);

  const hasMore = rowsDesc.length > limit;
  const pageDesc = hasMore ? rowsDesc.slice(0, limit) : rowsDesc;
  const chronological = pageDesc.reverse();

  const nextCursor =
    hasMore && chronological.length > 0
      ? `${chronological[0].createdAt.toISOString()}|${chronological[0].id}`
      : null;

  const messages: ChatMessageDTO[] = chronological.map((row) => ({
    id: row.id,
    roomId: row.roomId,
    senderId: row.senderId,
    senderName: row.senderName,
    senderRole: row.senderRole as UserRole,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
    canDelete: role === 'admin' || row.senderId === userId,
  }));

  return {
    messages,
    deletedMessageIds: [] as string[],
    hasMore,
    nextCursor,
    serverTime,
  };
}

/**
 * Sends a text message in an authorized department chat room.
 * Sender ID is always derived from the authenticated user.
 */
export async function sendMessage(
  roomId: string,
  userId: string,
  userFullName: string,
  role: UserRole,
  messageText: string
): Promise<ChatMessageDTO> {
  await assertRoomAccess(roomId, userId, role);

  const now = new Date();
  const [inserted] = await db
    .insert(chatMessages)
    .values({
      roomId,
      senderId: userId,
      message: messageText,
      createdAt: now,
    })
    .returning();

  // Upsert sender's read state so their own room stays marked read
  await db
    .insert(chatReadStates)
    .values({
      userId,
      roomId,
      lastReadAt: inserted.createdAt,
      updatedAt: inserted.createdAt,
    })
    .onConflictDoUpdate({
      target: [chatReadStates.userId, chatReadStates.roomId],
      set: {
        lastReadAt: inserted.createdAt,
        updatedAt: inserted.createdAt,
      },
    });

  return {
    id: inserted.id,
    roomId: inserted.roomId,
    senderId: inserted.senderId,
    senderName: userFullName,
    senderRole: role,
    message: inserted.message,
    createdAt: inserted.createdAt.toISOString(),
    updatedAt: inserted.updatedAt ? inserted.updatedAt.toISOString() : null,
    canDelete: true,
  };
}

/**
 * Soft-deletes a message so it is removed from normal chat visibility.
 * - Admin: can delete any message.
 * - Manager / Employee: can delete ONLY their own message in an authorized room.
 */
export async function deleteMessage(
  messageId: string,
  userId: string,
  role: UserRole
) {
  if (!uuidSchema.safeParse(messageId).success) {
    throw { status: 400, message: 'Invalid message ID format' };
  }

  const [msg] = await db
    .select({
      id: chatMessages.id,
      roomId: chatMessages.roomId,
      senderId: chatMessages.senderId,
      deletedAt: chatMessages.deletedAt,
    })
    .from(chatMessages)
    .where(eq(chatMessages.id, messageId))
    .limit(1);

  if (!msg || msg.deletedAt !== null) {
    throw { status: 404, message: 'Message not found or already deleted' };
  }

  // Verify room access first (ensures non-admins cannot target messages in unauthorized rooms)
  if (role !== 'admin') {
    await assertRoomAccess(msg.roomId, userId, role);
    if (msg.senderId !== userId) {
      throw {
        status: 403,
        message: 'Access denied. You can only delete your own messages.',
      };
    }
  }

  const now = new Date();
  await db
    .update(chatMessages)
    .set({
      deletedAt: now,
      updatedAt: now,
    })
    .where(eq(chatMessages.id, messageId));

  return {
    id: msg.id,
    roomId: msg.roomId,
    deletedAt: now.toISOString(),
  };
}

/**
 * Updates the user's last_read_at cursor for an authorized room.
 */
export async function markRoomAsRead(
  roomId: string,
  userId: string,
  role: UserRole
) {
  await assertRoomAccess(roomId, userId, role);

  const now = new Date();
  await db
    .insert(chatReadStates)
    .values({
      userId,
      roomId,
      lastReadAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [chatReadStates.userId, chatReadStates.roomId],
      set: {
        lastReadAt: now,
        updatedAt: now,
      },
    });

  return {
    roomId,
    lastReadAt: now.toISOString(),
  };
}

/**
 * Returns unread counts for all rooms the authenticated user is authorized to access.
 */
export async function getUnreadCounts(userId: string, role: UserRole) {
  const authorizedDeptIds = await getAuthorizedActiveDepartmentIds(userId, role);
  if (authorizedDeptIds.length === 0) {
    return { totalUnread: 0, rooms: {} as Record<string, number> };
  }

  // Ensure rooms exist so new departments appear in unread counts cleanly
  await ensureRoomsForDepartments(authorizedDeptIds);

  const roomRows = await db
    .select({ id: chatRooms.id })
    .from(chatRooms)
    .innerJoin(departments, eq(chatRooms.departmentId, departments.id))
    .where(
      and(
        inArray(chatRooms.departmentId, authorizedDeptIds),
        eq(chatRooms.isActive, true),
        eq(departments.isActive, true)
      )
    );

  const roomIds = roomRows.map((r) => r.id);
  const rooms = await fetchUnreadCountsForRooms(userId, roomIds);
  const totalUnread = Object.values(rooms).reduce((acc, c) => acc + c, 0);

  return {
    totalUnread,
    rooms,
  };
}

// ═══════════════════════════════════════════════════════════════
// ADMIN CHAT SETTINGS, BULK DELETION & AUDIT LOGGING
// ═══════════════════════════════════════════════════════════════

/**
 * Gets or initializes the single active global chat_settings row.
 * Uses an atomic WHERE NOT EXISTS insert so concurrent requests (e.g. React StrictMode)
 * can never create duplicate settings rows.
 */
export async function getChatSettings() {
  const fetchCanonical = async () =>
    db
      .select({
        id: chatSettings.id,
        autoDeleteEnabled: chatSettings.autoDeleteEnabled,
        retentionDays: chatSettings.retentionDays,
        updatedBy: chatSettings.updatedBy,
        updatedAt: chatSettings.updatedAt,
        updatedByName: users.fullName,
      })
      .from(chatSettings)
      .leftJoin(users, eq(chatSettings.updatedBy, users.id))
      .orderBy(desc(chatSettings.updatedAt))
      .limit(1);

  let existing = await fetchCanonical();

  if (existing.length === 0) {
    await neonSql`
      INSERT INTO chat_settings (auto_delete_enabled, retention_days, updated_by, updated_at)
      SELECT false, 7, NULL, NOW()
      WHERE NOT EXISTS (SELECT 1 FROM chat_settings)
    `;
    existing = await fetchCanonical();
  }

  const row = existing[0];
  return {
    id: row.id,
    autoDeleteEnabled: row.autoDeleteEnabled,
    retentionDays: row.retentionDays as 1 | 2 | 7,
    updatedBy: row.updatedBy,
    updatedByName: row.updatedByName || null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Updates the single global chat retention configuration (Admin only).
 * Also self-heals by removing any stray duplicate rows if they ever existed.
 */
export async function updateChatSettings(
  adminUserId: string,
  payload: { autoDeleteEnabled: boolean; retentionDays: 1 | 2 | 7 }
) {
  if (!(ALLOWED_RETENTION_DAYS as readonly number[]).includes(payload.retentionDays)) {
    throw { status: 422, message: 'retentionDays must be one of: 1, 2, or 7' };
  }

  const current = await getChatSettings();
  const now = new Date();

  await neonSql.transaction((txn) => [
    txn`
      UPDATE chat_settings
      SET
        auto_delete_enabled = ${payload.autoDeleteEnabled},
        retention_days = ${payload.retentionDays},
        updated_by = ${adminUserId}::uuid,
        updated_at = ${now.toISOString()}::timestamptz
      WHERE id = ${current.id}::uuid
    `,
    txn`
      DELETE FROM chat_settings
      WHERE id <> ${current.id}::uuid
    `,
  ]);

  return getChatSettings();
}

/**
 * Converts YYYY-MM-DD start/end dates into exact Asia/Kolkata timezone boundaries.
 */
function getISTDateRangeBounds(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T00:00:00.000+05:30`);
  const end = new Date(`${endDate}T23:59:59.999+05:30`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    throw { status: 400, message: 'Invalid date range' };
  }
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/**
 * Previews how many visible chat messages match a department + IST date range.
 */
export async function previewBulkDeleteByDate(
  departmentId: string,
  startDate: string,
  endDate: string
) {
  const [dept] = await db
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.id, departmentId))
    .limit(1);

  if (!dept) {
    throw { status: 404, message: 'Department not found' };
  }

  const { startIso, endIso } = getISTDateRangeBounds(startDate, endDate);

  const [room] = await db
    .select({ id: chatRooms.id })
    .from(chatRooms)
    .where(eq(chatRooms.departmentId, departmentId))
    .limit(1);

  if (!room) {
    return {
      departmentId: dept.id,
      departmentName: dept.name,
      roomId: null,
      startDate,
      endDate,
      matchingMessageCount: 0,
    };
  }

  const countRows = await neonSql`
    SELECT COUNT(*)::int AS matching_count
    FROM chat_messages
    WHERE room_id = ${room.id}::uuid
      AND deleted_at IS NULL
      AND created_at >= ${startIso}::timestamptz
      AND created_at <= ${endIso}::timestamptz
  `;

  const matchingMessageCount = Number(
    (countRows as Array<{ matching_count: number }>)[0]?.matching_count || 0
  );

  return {
    departmentId: dept.id,
    departmentName: dept.name,
    roomId: room.id,
    startDate,
    endDate,
    matchingMessageCount,
  };
}

/**
 * Deletes messages in a department chat within a date range (Asia/Kolkata)
 * and logs an audit record atomically in a PostgreSQL transaction.
 * Never deletes chat rooms, departments, or user records.
 */
export async function bulkDeleteMessagesByDate(
  adminUserId: string,
  departmentId: string,
  startDate: string,
  endDate: string
) {
  const [dept] = await db
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.id, departmentId))
    .limit(1);

  if (!dept) {
    throw { status: 404, message: 'Department not found' };
  }

  const { startIso, endIso } = getISTDateRangeBounds(startDate, endDate);

  // Ensure the department room exists so the audit entry always references a valid room_id
  const room = await ensureDepartmentChatRoom(dept.id);

  // Execute deletion and audit insert atomically in a single PostgreSQL transaction
  const [auditRows] = await neonSql.transaction((txn) => [
    txn`
      WITH deleted_rows AS (
        DELETE FROM chat_messages
        WHERE room_id = ${room.id}::uuid
          AND created_at >= ${startIso}::timestamptz
          AND created_at <= ${endIso}::timestamptz
        RETURNING deleted_at
      )
      INSERT INTO chat_deletion_audits (
        admin_user_id,
        room_id,
        start_date,
        end_date,
        deleted_message_count,
        deleted_at
      )
      SELECT
        ${adminUserId}::uuid,
        ${room.id}::uuid,
        ${startDate}::date,
        ${endDate}::date,
        COUNT(*) FILTER (WHERE deleted_at IS NULL)::int,
        NOW()
      FROM deleted_rows
      RETURNING id, admin_user_id, room_id, start_date, end_date, deleted_message_count, deleted_at
    `,
  ]);

  const audit = (
    auditRows as Array<{
      id: string;
      admin_user_id: string;
      room_id: string;
      start_date: string;
      end_date: string;
      deleted_message_count: number;
      deleted_at: Date | string;
    }>
  )[0];

  return {
    auditId: audit.id,
    departmentId: dept.id,
    departmentName: dept.name,
    roomId: room.id,
    startDate: String(audit.start_date).slice(0, 10),
    endDate: String(audit.end_date).slice(0, 10),
    deletedMessageCount: Number(audit.deleted_message_count) || 0,
    deletedAt:
      audit.deleted_at instanceof Date
        ? audit.deleted_at.toISOString()
        : new Date(audit.deleted_at).toISOString(),
  };
}

/**
 * Returns administrative bulk deletion history (without any deleted message content).
 */
export async function listDeletionHistory(limit: number = 50) {
  const safeLimit = Math.min(Math.max(limit, 1), 200);

  const rows = await db
    .select({
      id: chatDeletionAudits.id,
      roomId: chatDeletionAudits.roomId,
      departmentId: departments.id,
      departmentName: departments.name,
      departmentColor: departments.accentColor,
      startDate: chatDeletionAudits.startDate,
      endDate: chatDeletionAudits.endDate,
      deletedMessageCount: chatDeletionAudits.deletedMessageCount,
      deletedAt: chatDeletionAudits.deletedAt,
      adminUserId: users.id,
      adminName: users.fullName,
      adminUsername: users.username,
    })
    .from(chatDeletionAudits)
    .innerJoin(chatRooms, eq(chatDeletionAudits.roomId, chatRooms.id))
    .innerJoin(departments, eq(chatRooms.departmentId, departments.id))
    .innerJoin(users, eq(chatDeletionAudits.adminUserId, users.id))
    .orderBy(desc(chatDeletionAudits.deletedAt))
    .limit(safeLimit);

  return rows.map((r) => ({
    id: r.id,
    roomId: r.roomId,
    departmentId: r.departmentId,
    departmentName: r.departmentName,
    departmentColor: r.departmentColor,
    startDate: r.startDate,
    endDate: r.endDate,
    deletedMessageCount: r.deletedMessageCount,
    deletedAt: r.deletedAt.toISOString(),
    adminUserId: r.adminUserId,
    adminName: r.adminName,
    adminUsername: r.adminUsername,
  }));
}

// ═══════════════════════════════════════════════════════════════
// AUTOMATIC CHAT RETENTION CLEANUP (VERCEL CRON / ASIA/KOLKATA)
// ═══════════════════════════════════════════════════════════════

/**
 * Computes the retention cutoff timestamp in Asia/Kolkata timezone.
 * Retains messages from (todayIST - retentionDays) 00:00:00+05:30 onward,
 * deleting messages strictly older than that cutoff.
 */
export function computeChatRetentionCutoffIST(
  retentionDays: number,
  referenceDate: Date = new Date()
): { todayIST: string; cutoffDateIST: string; cutoffTimestamp: Date } {
  const todayIST = getTodayDateString(referenceDate);
  const [year, month, day] = todayIST.split('-').map(Number);

  const cutoffUtc = new Date(Date.UTC(year, month - 1, day - retentionDays));
  const cYear = cutoffUtc.getUTCFullYear();
  const cMonth = String(cutoffUtc.getUTCMonth() + 1).padStart(2, '0');
  const cDay = String(cutoffUtc.getUTCDate()).padStart(2, '0');
  const cutoffDateIST = `${cYear}-${cMonth}-${cDay}`;
  const cutoffTimestamp = new Date(`${cutoffDateIST}T00:00:00.000+05:30`);

  return { todayIST, cutoffDateIST, cutoffTimestamp };
}

/**
 * Executes automatic chat message cleanup based on global chat_settings.
 * Deletes ONLY chat_messages older than the retention policy in manageable batches.
 * Never deletes chat_rooms, departments, users, or projects.
 */
export async function runChatAutoRetentionCleanup(referenceDate: Date = new Date()) {
  const settings = await getChatSettings();

  if (!settings.autoDeleteEnabled) {
    return {
      executed: false,
      skipped: true,
      autoDeleteEnabled: false,
      retentionDays: settings.retentionDays,
      deletedCount: 0,
      batchesProcessed: 0,
      reason: 'Automatic chat message deletion is disabled in Admin Settings.',
    };
  }

  if (!(ALLOWED_RETENTION_DAYS as readonly number[]).includes(settings.retentionDays)) {
    throw {
      status: 500,
      message: `Invalid retention_days configuration: ${settings.retentionDays}`,
    };
  }

  const { todayIST, cutoffDateIST, cutoffTimestamp } = computeChatRetentionCutoffIST(
    settings.retentionDays,
    referenceDate
  );

  const BATCH_SIZE = 500;
  const MAX_BATCHES = 200;
  let totalDeleted = 0;
  let batchesProcessed = 0;
  const cutoffIso = cutoffTimestamp.toISOString();

  while (batchesProcessed < MAX_BATCHES) {
    const deletedRows = await neonSql`
      DELETE FROM chat_messages
      WHERE id IN (
        SELECT id
        FROM chat_messages
        WHERE created_at < ${cutoffIso}::timestamptz
        ORDER BY created_at ASC
        LIMIT ${BATCH_SIZE}
      )
      RETURNING id
    `;

    const count = (deletedRows as Array<{ id: string }>).length;
    totalDeleted += count;
    batchesProcessed += 1;

    if (count < BATCH_SIZE) {
      break;
    }
  }

  return {
    executed: true,
    skipped: false,
    autoDeleteEnabled: true,
    retentionDays: settings.retentionDays,
    timezone: 'Asia/Kolkata',
    todayIST,
    cutoffDateIST,
    cutoffTimestampUTC: cutoffIso,
    deletedCount: totalDeleted,
    batchesProcessed,
    message: `Chat auto-retention cleanup completed. ${totalDeleted} message(s) older than ${cutoffDateIST} 00:00 IST deleted.`,
  };
}
