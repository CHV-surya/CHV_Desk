import crypto from 'node:crypto';
import { db, sql as neonSql } from '../../db/index.js';
import {
  chatRooms,
  chatRoomMembers,
  chatMessages,
  chatReadStates,
  chatSettings,
  chatDeletionAudits,
  departments,
  userDepartments,
  users,
} from '../../db/schema.js';
import { eq, and, ne, isNull, desc, asc, lt, gt, or, inArray, ilike, sql } from 'drizzle-orm';
import { getTodayDateString } from '../../utils/date.js';
import { ALLOWED_RETENTION_DAYS, uuidSchema } from './chat.validation.js';

export type UserRole = 'admin' | 'manager' | 'employee';
export type ChatRoomType = 'department' | 'direct' | 'group';

export interface ChatPeerUser {
  id: string;
  fullName: string;
  username: string;
  role: UserRole;
  isActive: boolean;
}

export interface ChatMemberDTO {
  userId: string;
  fullName: string;
  username: string;
  role: UserRole;
  memberRole: 'owner' | 'member';
  isActive: boolean;
  joinedAt: string;
}

export interface AuthorizedRoom {
  id: string;
  roomType: ChatRoomType;
  displayName: string;
  // Department fields (populated for department rooms; kept for full backward compatibility)
  departmentId: string | null;
  departmentName: string;
  departmentSlug: string | null;
  departmentColor: string;
  // Group fields
  name: string | null;
  description: string | null;
  createdBy: string | null;
  isGroupOwner: boolean;
  // Direct (1-to-1) fields
  peerUser: ChatPeerUser | null;
  // Shared metadata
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

export interface AuthorizedChatUserDTO {
  id: string;
  fullName: string;
  username: string;
  role: UserRole;
  departmentNames: string[];
}

// ─── HELPERS ───

export function makeDirectPairKey(userA: string, userB: string): string {
  return [userA, userB].sort().join(':');
}

/**
 * Ensures a single chat room exists for a department.
 * Safe under concurrency via UNIQUE(department_id) + ON CONFLICT DO NOTHING.
 */
export async function ensureDepartmentChatRoom(departmentId: string) {
  await db
    .insert(chatRooms)
    .values({ roomType: 'department', departmentId, isActive: true })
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
    .values(
      departmentIds.map((departmentId) => ({
        roomType: 'department',
        departmentId,
        isActive: true,
      }))
    )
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
 * - Department room: Admin has all active departments; Manager/Employee must be in user_departments.
 * - Direct / Group room: STRICTLY requires an active chat_room_members row (Admin is NOT exempt!).
 */
export async function assertRoomAccess(roomId: string, userId: string, role: UserRole) {
  if (!uuidSchema.safeParse(roomId).success) {
    throw { status: 400, message: 'Invalid chat room ID format' };
  }

  const [roomRow] = await db
    .select({
      roomId: chatRooms.id,
      roomType: chatRooms.roomType,
      roomIsActive: chatRooms.isActive,
      name: chatRooms.name,
      description: chatRooms.description,
      createdBy: chatRooms.createdBy,
      departmentId: chatRooms.departmentId,
      departmentName: departments.name,
      departmentIsActive: departments.isActive,
    })
    .from(chatRooms)
    .leftJoin(departments, eq(chatRooms.departmentId, departments.id))
    .where(eq(chatRooms.id, roomId))
    .limit(1);

  if (!roomRow) {
    throw { status: 404, message: 'Chat room not found' };
  }

  if (!roomRow.roomIsActive) {
    throw { status: 403, message: 'This chat conversation is currently inactive' };
  }

  const roomType = roomRow.roomType as ChatRoomType;

  if (roomType === 'department') {
    if (!roomRow.departmentId || !roomRow.departmentIsActive) {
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

    return {
      ...roomRow,
      roomType,
      memberRole: null as 'owner' | 'member' | null,
    };
  }

  // Direct or Group room: STRICT active participant verification (no Admin bypass)
  const [member] = await db
    .select({
      id: chatRoomMembers.id,
      memberRole: chatRoomMembers.memberRole,
      isActive: chatRoomMembers.isActive,
    })
    .from(chatRoomMembers)
    .where(
      and(
        eq(chatRoomMembers.roomId, roomId),
        eq(chatRoomMembers.userId, userId),
        eq(chatRoomMembers.isActive, true)
      )
    )
    .limit(1);

  if (!member) {
    throw {
      status: 403,
      message: 'Access denied. You are not a participant in this conversation.',
    };
  }

  return {
    ...roomRow,
    roomType,
    memberRole: member.memberRole as 'owner' | 'member',
  };
}

/**
 * Verifies the caller is authorized to manage a group chat (rename, add/remove members).
 * Only the group owner/creator (non-employee) may manage the group.
 */
async function assertGroupManagementAccess(roomId: string, userId: string, role: UserRole) {
  if (role === 'employee') {
    throw {
      status: 403,
      message: 'Access denied. Employees cannot manage group chats.',
    };
  }

  const access = await assertRoomAccess(roomId, userId, role);

  if (access.roomType !== 'group') {
    throw { status: 400, message: 'This action is only supported for group conversations.' };
  }

  const isOwner = access.memberRole === 'owner' || access.createdBy === userId;
  if (!isOwner) {
    throw {
      status: 403,
      message: 'Access denied. Only the group creator/manager can modify this group.',
    };
  }

  return access;
}

/**
 * Computes unread message counts per room for a given user across a list of room IDs
 * in a single indexed SQL query using chat_read_states.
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
 * Lists all authorized chat rooms (department, direct, and group) for the authenticated user.
 */
export async function listAuthorizedRooms(
  userId: string,
  role: UserRole,
  typeFilter: 'all' | ChatRoomType = 'all'
): Promise<AuthorizedRoom[]> {
  const includeDept = typeFilter === 'all' || typeFilter === 'department';
  const includeDirect = typeFilter === 'all' || typeFilter === 'direct';
  const includeGroup = typeFilter === 'all' || typeFilter === 'group';

  // 1. Department Rooms
  let deptRoomRows: Array<{
    id: string;
    departmentId: string;
    departmentName: string;
    departmentSlug: string;
    departmentColor: string;
    isActive: boolean;
    createdAt: Date;
  }> = [];
  let authorizedDeptIds: string[] = [];

  if (includeDept) {
    authorizedDeptIds = await getAuthorizedActiveDepartmentIds(userId, role);
    if (authorizedDeptIds.length > 0) {
      await ensureRoomsForDepartments(authorizedDeptIds);

      deptRoomRows = await db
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
            eq(chatRooms.roomType, 'department'),
            inArray(chatRooms.departmentId, authorizedDeptIds),
            eq(chatRooms.isActive, true),
            eq(departments.isActive, true)
          )
        )
        .orderBy(asc(departments.name));
    }
  }

  // 2. Direct & Group Rooms (Strictly where user has an active chat_room_members row)
  const wantedMemberTypes: ChatRoomType[] = [];
  if (includeDirect) wantedMemberTypes.push('direct');
  if (includeGroup) wantedMemberTypes.push('group');

  let memberRoomRows: Array<{
    id: string;
    roomType: string;
    name: string | null;
    description: string | null;
    createdBy: string | null;
    isActive: boolean;
    createdAt: Date;
    myMemberRole: string;
  }> = [];

  if (wantedMemberTypes.length > 0) {
    memberRoomRows = await db
      .select({
        id: chatRooms.id,
        roomType: chatRooms.roomType,
        name: chatRooms.name,
        description: chatRooms.description,
        createdBy: chatRooms.createdBy,
        isActive: chatRooms.isActive,
        createdAt: chatRooms.createdAt,
        myMemberRole: chatRoomMembers.memberRole,
      })
      .from(chatRoomMembers)
      .innerJoin(chatRooms, eq(chatRoomMembers.roomId, chatRooms.id))
      .where(
        and(
          eq(chatRoomMembers.userId, userId),
          eq(chatRoomMembers.isActive, true),
          eq(chatRooms.isActive, true),
          inArray(chatRooms.roomType, wantedMemberTypes)
        )
      )
      .orderBy(desc(chatRooms.updatedAt));
  }

  const allRoomIds = [...deptRoomRows.map((r) => r.id), ...memberRoomRows.map((r) => r.id)];
  if (allRoomIds.length === 0) return [];

  const directRoomIds = memberRoomRows.filter((r) => r.roomType === 'direct').map((r) => r.id);
  const groupRoomIds = memberRoomRows.filter((r) => r.roomType === 'group').map((r) => r.id);

  // Batch-fetch unread counts, last messages, department counts, group counts, and direct peer info in parallel
  const [unreadMap, lastMessageRows, deptMemberCountRows, groupMemberCountRows, directPeerRows] =
    await Promise.all([
      fetchUnreadCountsForRooms(userId, allRoomIds),
      neonSql`
        SELECT DISTINCT ON (m.room_id)
          m.room_id,
          m.id,
          m.message,
          m.created_at,
          u.full_name AS sender_name
        FROM chat_messages m
        INNER JOIN users u ON u.id = m.sender_id
        WHERE m.room_id = ANY(${allRoomIds}::uuid[])
          AND m.deleted_at IS NULL
        ORDER BY m.room_id, m.created_at DESC, m.id DESC
      `,
      authorizedDeptIds.length > 0
        ? db
            .select({
              departmentId: userDepartments.departmentId,
              count: sql<number>`count(distinct ${userDepartments.userId})::int`,
            })
            .from(userDepartments)
            .where(inArray(userDepartments.departmentId, authorizedDeptIds))
            .groupBy(userDepartments.departmentId)
        : Promise.resolve([]),
      groupRoomIds.length > 0
        ? db
            .select({
              roomId: chatRoomMembers.roomId,
              count: sql<number>`count(*)::int`,
            })
            .from(chatRoomMembers)
            .where(
              and(
                inArray(chatRoomMembers.roomId, groupRoomIds),
                eq(chatRoomMembers.isActive, true)
              )
            )
            .groupBy(chatRoomMembers.roomId)
        : Promise.resolve([]),
      directRoomIds.length > 0
        ? db
            .select({
              roomId: chatRoomMembers.roomId,
              id: users.id,
              fullName: users.fullName,
              username: users.username,
              role: users.role,
              isActive: users.isActive,
            })
            .from(chatRoomMembers)
            .innerJoin(users, eq(chatRoomMembers.userId, users.id))
            .where(
              and(
                inArray(chatRoomMembers.roomId, directRoomIds),
                ne(chatRoomMembers.userId, userId),
                eq(chatRoomMembers.isActive, true)
              )
            )
        : Promise.resolve([]),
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

  const deptMemberCountMap = new Map<string, number>();
  for (const row of deptMemberCountRows) {
    deptMemberCountMap.set(row.departmentId, Number(row.count) || 0);
  }

  const groupMemberCountMap = new Map<string, number>();
  for (const row of groupMemberCountRows) {
    groupMemberCountMap.set(row.roomId, Number(row.count) || 0);
  }

  const directPeerMap = new Map<string, ChatPeerUser>();
  for (const row of directPeerRows) {
    directPeerMap.set(row.roomId, {
      id: row.id,
      fullName: row.fullName,
      username: row.username,
      role: row.role as UserRole,
      isActive: row.isActive,
    });
  }

  const formatted: AuthorizedRoom[] = [
    ...deptRoomRows.map((r) => ({
      id: r.id,
      roomType: 'department' as const,
      displayName: r.departmentName,
      departmentId: r.departmentId,
      departmentName: r.departmentName,
      departmentSlug: r.departmentSlug,
      departmentColor: r.departmentColor,
      name: null,
      description: null,
      createdBy: null,
      isGroupOwner: false,
      peerUser: null,
      isActive: r.isActive,
      createdAt: r.createdAt.toISOString(),
      memberCount: deptMemberCountMap.get(r.departmentId) || 0,
      unreadCount: unreadMap[r.id] || 0,
      lastMessage: lastMessageMap.get(r.id) || null,
    })),
    ...memberRoomRows.map((r) => {
      const rType = r.roomType as 'direct' | 'group';
      const peer = rType === 'direct' ? directPeerMap.get(r.id) || null : null;
      const displayName =
        rType === 'direct'
          ? peer?.fullName || 'Private Chat'
          : r.name || 'Unnamed Group';

      return {
        id: r.id,
        roomType: rType,
        displayName,
        departmentId: null,
        departmentName: displayName,
        departmentSlug: null,
        departmentColor: rType === 'direct' ? '#2563EB' : '#6366F1',
        name: r.name,
        description: r.description,
        createdBy: r.createdBy,
        isGroupOwner:
          rType === 'group' &&
          role !== 'employee' &&
          (r.myMemberRole === 'owner' || r.createdBy === userId),
        peerUser: peer,
        isActive: r.isActive,
        createdAt: r.createdAt.toISOString(),
        memberCount: rType === 'direct' ? 2 : groupMemberCountMap.get(r.id) || 0,
        unreadCount: unreadMap[r.id] || 0,
        lastMessage: lastMessageMap.get(r.id) || null,
      };
    }),
  ];

  // Sort by most recent activity first, then alphabetically by display name
  formatted.sort((a, b) => {
    if (a.lastMessage && b.lastMessage) {
      return (
        new Date(b.lastMessage.createdAt).getTime() -
        new Date(a.lastMessage.createdAt).getTime()
      );
    }
    if (a.lastMessage) return -1;
    if (b.lastMessage) return 1;
    return a.displayName.localeCompare(b.displayName);
  });

  return formatted;
}

// ═══════════════════════════════════════════════════════════════
// AUTHORIZED EMPLOYEE LOOKUP (PAGINATED & DEPARTMENT-SCOPED)
// ═══════════════════════════════════════════════════════════════

export async function searchAuthorizedChatUsers(
  userId: string,
  role: UserRole,
  options: {
    search?: string;
    departmentId?: string;
    purpose?: 'direct' | 'group';
    page?: number;
    limit?: number;
  }
) {
  const purpose = options.purpose || 'direct';
  if (purpose === 'group' && role === 'employee') {
    throw { status: 403, message: 'Employees cannot create or manage group chats.' };
  }

  const page = Math.max(1, options.page || 1);
  const limit = Math.min(Math.max(options.limit || 20, 1), 50);
  const offset = (page - 1) * limit;

  // Determine which user IDs the caller is authorized to contact
  let allowedUserIds: string[] | null = null;

  if (role === 'admin') {
    if (options.departmentId) {
      const deptMembers = await db
        .select({ userId: userDepartments.userId })
        .from(userDepartments)
        .where(eq(userDepartments.departmentId, options.departmentId));
      allowedUserIds = Array.from(new Set(deptMembers.map((m) => m.userId)));
      if (allowedUserIds.length === 0) {
        return {
          users: [] as AuthorizedChatUserDTO[],
          pagination: { page, limit, totalCount: 0, totalPages: 1 },
        };
      }
    }
  } else {
    // Manager & Employee: strictly scoped to active departments they belong to
    const myDeptIds = await getAuthorizedActiveDepartmentIds(userId, role);
    if (myDeptIds.length === 0) {
      return {
        users: [] as AuthorizedChatUserDTO[],
        pagination: { page, limit, totalCount: 0, totalPages: 1 },
      };
    }

    let targetDeptIds = myDeptIds;
    if (options.departmentId) {
      if (!myDeptIds.includes(options.departmentId)) {
        throw {
          status: 403,
          message: 'Access denied. You are not assigned to this department.',
        };
      }
      targetDeptIds = [options.departmentId];
    }

    const peerRows = await db
      .select({ userId: userDepartments.userId })
      .from(userDepartments)
      .where(inArray(userDepartments.departmentId, targetDeptIds));

    allowedUserIds = Array.from(new Set(peerRows.map((p) => p.userId))).filter(
      (id) => id !== userId
    );
    if (allowedUserIds.length === 0) {
      return {
        users: [] as AuthorizedChatUserDTO[],
        pagination: { page, limit, totalCount: 0, totalPages: 1 },
      };
    }
  }

  const conditions: any[] = [
    eq(users.isActive, true),
    ne(users.id, userId),
    // Non-admins can only initiate direct/group chats with non-admin peers/managers in their departments
    ...(role !== 'admin' ? [ne(users.role, 'admin')] : [ne(users.role, 'admin')]),
  ];

  if (allowedUserIds !== null) {
    conditions.push(inArray(users.id, allowedUserIds));
  }

  if (options.search && options.search.trim()) {
    const term = `%${options.search.trim()}%`;
    conditions.push(or(ilike(users.fullName, term), ilike(users.username, term)));
  }

  const whereClause = and(...conditions);

  const [[countRow], userRows] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(users).where(whereClause),
    db
      .select({
        id: users.id,
        fullName: users.fullName,
        username: users.username,
        role: users.role,
      })
      .from(users)
      .where(whereClause)
      .orderBy(asc(users.fullName))
      .limit(limit)
      .offset(offset),
  ]);

  const totalCount = Number(countRow?.count || 0);
  const fetchedIds = userRows.map((u) => u.id);

  const deptNamesByUser = new Map<string, string[]>();
  if (fetchedIds.length > 0) {
    const userDeptRows = await db
      .select({
        userId: userDepartments.userId,
        departmentName: departments.name,
      })
      .from(userDepartments)
      .innerJoin(departments, eq(userDepartments.departmentId, departments.id))
      .where(and(inArray(userDepartments.userId, fetchedIds), eq(departments.isActive, true)))
      .orderBy(asc(departments.name));

    for (const r of userDeptRows) {
      const list = deptNamesByUser.get(r.userId) || [];
      if (!list.includes(r.departmentName)) list.push(r.departmentName);
      deptNamesByUser.set(r.userId, list);
    }
  }

  return {
    users: userRows.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      username: u.username,
      role: u.role as UserRole,
      departmentNames: deptNamesByUser.get(u.id) || [],
    })),
    pagination: {
      page,
      limit,
      totalCount,
      totalPages: Math.ceil(totalCount / limit) || 1,
    },
  };
}

// ═══════════════════════════════════════════════════════════════
// ONE-TO-ONE PRIVATE CHAT (DIRECT CONVERSATIONS)
// ═══════════════════════════════════════════════════════════════

/**
 * Verifies whether `initiator` is permitted to start a brand-new 1-to-1 private chat with `target`.
 */
async function assertCanInitiateDirectChat(
  initiatorId: string,
  initiatorRole: UserRole,
  targetUser: { id: string; role: UserRole; isActive: boolean }
) {
  if (!targetUser.isActive) {
    throw { status: 400, message: 'Cannot start a conversation with an inactive user.' };
  }

  if (initiatorRole === 'admin') {
    return;
  }

  // Employees & Managers can initiate private chats ONLY with active employees & managers in their assigned departments
  if (targetUser.role === 'admin') {
    throw {
      status: 403,
      message:
        'You can reply to an existing conversation with an Admin, or initiate private chats with colleagues in your assigned department.',
    };
  }

  const myDeptIds = await getAuthorizedActiveDepartmentIds(initiatorId, initiatorRole);
  if (myDeptIds.length === 0) {
    throw { status: 403, message: 'You are not assigned to any active department.' };
  }

  const [sharedDept] = await db
    .select({ id: userDepartments.id })
    .from(userDepartments)
    .where(
      and(
        eq(userDepartments.userId, targetUser.id),
        inArray(userDepartments.departmentId, myDeptIds)
      )
    )
    .limit(1);

  if (!sharedDept) {
    throw {
      status: 403,
      message: 'Access denied. You can only message colleagues within your assigned departments.',
    };
  }
}

/**
 * Creates or returns an existing 1-to-1 private conversation between the authenticated user and targetUserId.
 * Enforces canonical participant-pair uniqueness via UNIQUE(direct_pair_key) + atomic transaction.
 */
export async function createOrGetDirectRoom(
  userId: string,
  role: UserRole,
  targetUserId: string
): Promise<AuthorizedRoom> {
  if (!uuidSchema.safeParse(targetUserId).success) {
    throw { status: 400, message: 'Invalid recipient user ID format.' };
  }
  if (targetUserId === userId) {
    throw { status: 400, message: 'You cannot start a private chat with yourself.' };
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
    .where(eq(users.id, targetUserId))
    .limit(1);

  if (!target) {
    throw { status: 404, message: 'Recipient user not found.' };
  }

  const pairKey = makeDirectPairKey(userId, targetUserId);

  // 1. Check if a direct conversation already exists for this exact user pair
  const [existingRoom] = await db
    .select({ id: chatRooms.id, isActive: chatRooms.isActive })
    .from(chatRooms)
    .where(and(eq(chatRooms.roomType, 'direct'), eq(chatRooms.directPairKey, pairKey)))
    .limit(1);

  if (existingRoom) {
    // Verify active membership (permits replying to existing Admin-initiated direct conversations)
    const [myMembership] = await db
      .select({ id: chatRoomMembers.id })
      .from(chatRoomMembers)
      .where(
        and(
          eq(chatRoomMembers.roomId, existingRoom.id),
          eq(chatRoomMembers.userId, userId),
          eq(chatRoomMembers.isActive, true)
        )
      )
      .limit(1);

    if (myMembership && existingRoom.isActive) {
      const rooms = await listAuthorizedRooms(userId, role, 'direct');
      const found = rooms.find((r) => r.id === existingRoom.id);
      if (found) return found;
    }
  }

  // 2. New conversation: enforce initiation rules & active recipient
  await assertCanInitiateDirectChat(userId, role, {
    id: target.id,
    role: target.role as UserRole,
    isActive: target.isActive,
  });

  // 3. Atomically create the direct room & both participant memberships
  const newRoomId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  await neonSql.transaction((txn) => [
    txn`
      INSERT INTO chat_rooms (
        id, room_type, department_id, direct_pair_key, created_by, created_at, updated_at, is_active
      )
      VALUES (
        ${newRoomId}::uuid,
        'direct',
        NULL,
        ${pairKey},
        ${userId}::uuid,
        ${nowIso}::timestamptz,
        ${nowIso}::timestamptz,
        true
      )
      ON CONFLICT (direct_pair_key) WHERE direct_pair_key IS NOT NULL DO NOTHING
    `,
    txn`
      INSERT INTO chat_room_members (room_id, user_id, member_role, joined_at, is_active)
      SELECT id, ${userId}::uuid, 'member', ${nowIso}::timestamptz, true
      FROM chat_rooms
      WHERE direct_pair_key = ${pairKey}
      ON CONFLICT (room_id, user_id) DO NOTHING
    `,
    txn`
      INSERT INTO chat_room_members (room_id, user_id, member_role, joined_at, is_active)
      SELECT id, ${targetUserId}::uuid, 'member', ${nowIso}::timestamptz, true
      FROM chat_rooms
      WHERE direct_pair_key = ${pairKey}
      ON CONFLICT (room_id, user_id) DO NOTHING
    `,
  ]);

  const [canonicalRoom] = await db
    .select({ id: chatRooms.id })
    .from(chatRooms)
    .where(and(eq(chatRooms.roomType, 'direct'), eq(chatRooms.directPairKey, pairKey)))
    .limit(1);

  if (!canonicalRoom) {
    throw { status: 500, message: 'Failed to initialize direct conversation.' };
  }

  const rooms = await listAuthorizedRooms(userId, role, 'direct');
  const room = rooms.find((r) => r.id === canonicalRoom.id);
  if (!room) {
    throw { status: 500, message: 'Direct conversation could not be loaded.' };
  }
  return room;
}

// ═══════════════════════════════════════════════════════════════
// MANAGER-CREATED GROUP CHATS & PARTICIPANT MANAGEMENT
// ═══════════════════════════════════════════════════════════════

/**
 * Validates that every candidate user ID is active and belongs to the manager's assigned departments.
 */
async function validateGroupMemberCandidates(
  actorId: string,
  actorRole: UserRole,
  candidateUserIds: string[]
): Promise<string[]> {
  const uniqueIds = Array.from(new Set(candidateUserIds)).filter((id) => id !== actorId);
  if (uniqueIds.length === 0) {
    throw { status: 422, message: 'Please select at least one other active employee.' };
  }

  const targetUsers = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(inArray(users.id, uniqueIds));

  if (targetUsers.length !== uniqueIds.length) {
    throw { status: 404, message: 'One or more selected employees were not found.' };
  }

  const inactive = targetUsers.filter((u) => !u.isActive);
  if (inactive.length > 0) {
    throw {
      status: 400,
      message: `Inactive user(s) cannot be added to a group: ${inactive.map((u) => u.fullName).join(', ')}`,
    };
  }

  if (actorRole === 'manager') {
    const adminSelected = targetUsers.filter((u) => u.role === 'admin');
    if (adminSelected.length > 0) {
      throw {
        status: 403,
        message: 'Managers cannot automatically add Admin accounts to group chats.',
      };
    }

    const managerDeptIds = await getAuthorizedActiveDepartmentIds(actorId, actorRole);
    if (managerDeptIds.length === 0) {
      throw { status: 403, message: 'You are not assigned to any active department.' };
    }

    const allowedLinks = await db
      .select({ userId: userDepartments.userId })
      .from(userDepartments)
      .where(
        and(
          inArray(userDepartments.userId, uniqueIds),
          inArray(userDepartments.departmentId, managerDeptIds)
        )
      );

    const allowedSet = new Set(allowedLinks.map((l) => l.userId));
    const unauthorized = targetUsers.filter((u) => !allowedSet.has(u.id));
    if (unauthorized.length > 0) {
      throw {
        status: 403,
        message: `Access denied. You can only add employees from your assigned departments (unauthorized: ${unauthorized.map((u) => u.fullName).join(', ')}).`,
      };
    }
  }

  return uniqueIds;
}

/**
 * Creates a new group chat atomically with its creator (as 'owner') and initial validated members.
 */
export async function createGroupRoom(
  creatorId: string,
  creatorRole: UserRole,
  input: { name: string; description?: string | null; memberIds: string[] }
) {
  if (creatorRole === 'employee') {
    throw {
      status: 403,
      message: 'Access denied. Only Managers or Admins can create group chats.',
    };
  }

  const validMemberIds = await validateGroupMemberCandidates(
    creatorId,
    creatorRole,
    input.memberIds
  );

  const newRoomId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  await neonSql.transaction((txn) => [
    txn`
      INSERT INTO chat_rooms (
        id, room_type, department_id, name, description, created_by, created_at, updated_at, is_active
      )
      VALUES (
        ${newRoomId}::uuid,
        'group',
        NULL,
        ${input.name},
        ${input.description ?? null},
        ${creatorId}::uuid,
        ${nowIso}::timestamptz,
        ${nowIso}::timestamptz,
        true
      )
    `,
    txn`
      INSERT INTO chat_room_members (room_id, user_id, member_role, joined_at, is_active)
      VALUES (${newRoomId}::uuid, ${creatorId}::uuid, 'owner', ${nowIso}::timestamptz, true)
    `,
    ...validMemberIds.map(
      (memberId) => txn`
        INSERT INTO chat_room_members (room_id, user_id, member_role, joined_at, is_active)
        VALUES (${newRoomId}::uuid, ${memberId}::uuid, 'member', ${nowIso}::timestamptz, true)
        ON CONFLICT (room_id, user_id) DO NOTHING
      `
    ),
  ]);

  const [rooms, members] = await Promise.all([
    listAuthorizedRooms(creatorId, creatorRole, 'group'),
    getRoomMembers(newRoomId, creatorId, creatorRole),
  ]);

  const room = rooms.find((r) => r.id === newRoomId);
  return { room: room!, members };
}

/**
 * Returns room details and active participants for any authorized room.
 */
export async function getRoomDetails(roomId: string, userId: string, role: UserRole) {
  const access = await assertRoomAccess(roomId, userId, role);
  const [rooms, members] = await Promise.all([
    listAuthorizedRooms(userId, role, access.roomType),
    getRoomMembers(roomId, userId, role),
  ]);
  const room = rooms.find((r) => r.id === roomId) || null;
  return { room, members };
}

/**
 * Lists active participants of an authorized conversation.
 */
export async function getRoomMembers(
  roomId: string,
  userId: string,
  role: UserRole
): Promise<ChatMemberDTO[]> {
  const access = await assertRoomAccess(roomId, userId, role);

  if (access.roomType === 'department' && access.departmentId) {
    const deptUsers = await db
      .select({
        userId: users.id,
        fullName: users.fullName,
        username: users.username,
        role: users.role,
        isActive: users.isActive,
        joinedAt: userDepartments.assignedAt,
      })
      .from(userDepartments)
      .innerJoin(users, eq(userDepartments.userId, users.id))
      .where(and(eq(userDepartments.departmentId, access.departmentId), eq(users.isActive, true)))
      .orderBy(asc(users.fullName));

    return deptUsers.map((u) => ({
      userId: u.userId,
      fullName: u.fullName,
      username: u.username,
      role: u.role as UserRole,
      memberRole: 'member',
      isActive: u.isActive,
      joinedAt: u.joinedAt.toISOString(),
    }));
  }

  const rows = await db
    .select({
      userId: users.id,
      fullName: users.fullName,
      username: users.username,
      role: users.role,
      memberRole: chatRoomMembers.memberRole,
      isActive: users.isActive,
      joinedAt: chatRoomMembers.joinedAt,
    })
    .from(chatRoomMembers)
    .innerJoin(users, eq(chatRoomMembers.userId, users.id))
    .where(and(eq(chatRoomMembers.roomId, roomId), eq(chatRoomMembers.isActive, true)))
    .orderBy(desc(chatRoomMembers.memberRole), asc(users.fullName));

  return rows.map((r) => ({
    userId: r.userId,
    fullName: r.fullName,
    username: r.username,
    role: r.role as UserRole,
    memberRole: r.memberRole as 'owner' | 'member',
    isActive: r.isActive,
    joinedAt: r.joinedAt.toISOString(),
  }));
}

/**
 * Updates a group's name and/or description (group owner/creator only).
 */
export async function updateGroupRoom(
  roomId: string,
  userId: string,
  role: UserRole,
  input: { name?: string; description?: string | null }
) {
  await assertGroupManagementAccess(roomId, userId, role);

  const updateFields: Partial<typeof chatRooms.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.name !== undefined) updateFields.name = input.name;
  if (input.description !== undefined) updateFields.description = input.description;

  await db.update(chatRooms).set(updateFields).where(eq(chatRooms.id, roomId));

  return getRoomDetails(roomId, userId, role);
}

/**
 * Adds one or more authorized active employees to an existing group chat atomically.
 * Prevents duplicate memberships via UNIQUE(room_id, user_id); cleanly reactivates previously removed members.
 */
export async function addGroupMembers(
  roomId: string,
  actorId: string,
  actorRole: UserRole,
  userIds: string[]
) {
  await assertGroupManagementAccess(roomId, actorId, actorRole);

  const validIds = await validateGroupMemberCandidates(actorId, actorRole, userIds);
  const nowIso = new Date().toISOString();

  await neonSql.transaction((txn) => [
    ...validIds.map(
      (targetId) => txn`
        INSERT INTO chat_room_members (room_id, user_id, member_role, joined_at, is_active, removed_at)
        VALUES (${roomId}::uuid, ${targetId}::uuid, 'member', ${nowIso}::timestamptz, true, NULL)
        ON CONFLICT (room_id, user_id) DO UPDATE SET
          is_active = true,
          removed_at = NULL
      `
    ),
    txn`
      UPDATE chat_rooms
      SET updated_at = ${nowIso}::timestamptz
      WHERE id = ${roomId}::uuid
    `,
  ]);

  return getRoomDetails(roomId, actorId, actorRole);
}

/**
 * Removes a member from a group chat (soft-removes membership so historical messages remain intact
 * for remaining members while immediately revoking access for the removed user).
 */
export async function removeGroupMember(
  roomId: string,
  actorId: string,
  actorRole: UserRole,
  targetUserId: string
) {
  if (!uuidSchema.safeParse(targetUserId).success) {
    throw { status: 400, message: 'Invalid member user ID format.' };
  }

  const access = await assertGroupManagementAccess(roomId, actorId, actorRole);

  if (targetUserId === actorId || targetUserId === access.createdBy) {
    throw { status: 400, message: 'The group creator/owner cannot be removed from the group.' };
  }

  const [existingMember] = await db
    .select({ id: chatRoomMembers.id, isActive: chatRoomMembers.isActive })
    .from(chatRoomMembers)
    .where(and(eq(chatRoomMembers.roomId, roomId), eq(chatRoomMembers.userId, targetUserId)))
    .limit(1);

  if (!existingMember || !existingMember.isActive) {
    throw { status: 404, message: 'User is not an active member of this group.' };
  }

  const nowIso = new Date().toISOString();
  await neonSql.transaction((txn) => [
    txn`
      UPDATE chat_room_members
      SET is_active = false, removed_at = ${nowIso}::timestamptz
      WHERE id = ${existingMember.id}::uuid
    `,
    txn`
      UPDATE chat_rooms
      SET updated_at = ${nowIso}::timestamptz
      WHERE id = ${roomId}::uuid
    `,
  ]);

  return getRoomDetails(roomId, actorId, actorRole);
}

// ═══════════════════════════════════════════════════════════════
// MESSAGES, CURSOR PAGINATION & READ STATES (ALL 3 ROOM TYPES)
// ═══════════════════════════════════════════════════════════════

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
 * Fetches messages for any authorized room (department, direct, or group).
 * - With `after`: incremental polling mode.
 * - Without `after`: cursor-based pagination (default 30 messages).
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
  const roomAccess = await assertRoomAccess(roomId, userId, role);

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
      canDelete:
        (roomAccess.roomType === 'department' && role === 'admin') || row.senderId === userId,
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
    canDelete:
      (roomAccess.roomType === 'department' && role === 'admin') || row.senderId === userId,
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
 * Sends a text message in any authorized room (department, direct, or group).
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

  // Upsert sender's read state (both timestamp & last_read_message_id) + room updated_at
  await Promise.all([
    db
      .insert(chatReadStates)
      .values({
        userId,
        roomId,
        lastReadMessageId: inserted.id,
        lastReadAt: inserted.createdAt,
        updatedAt: inserted.createdAt,
      })
      .onConflictDoUpdate({
        target: [chatReadStates.userId, chatReadStates.roomId],
        set: {
          lastReadMessageId: inserted.id,
          lastReadAt: inserted.createdAt,
          updatedAt: inserted.createdAt,
        },
      }),
    db.update(chatRooms).set({ updatedAt: inserted.createdAt }).where(eq(chatRooms.id, roomId)),
  ]);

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
 * - Department rooms: Admin can delete any message; Manager/Employee can delete own messages.
 * - Direct & Group rooms: Must be an active participant (including Admin); users delete only their own messages.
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

  // Always enforce room access first (prevents Admin or non-members from targeting private/group messages)
  const roomAccess = await assertRoomAccess(msg.roomId, userId, role);

  const canDeleteAnyInRoom = roomAccess.roomType === 'department' && role === 'admin';
  if (!canDeleteAnyInRoom && msg.senderId !== userId) {
    throw {
      status: 403,
      message: 'Access denied. You can only delete your own messages.',
    };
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
 * Updates the user's last_read_at and last_read_message_id cursor for an authorized room.
 */
export async function markRoomAsRead(
  roomId: string,
  userId: string,
  role: UserRole
) {
  await assertRoomAccess(roomId, userId, role);

  const [latestMsg] = await db
    .select({ id: chatMessages.id, createdAt: chatMessages.createdAt })
    .from(chatMessages)
    .where(and(eq(chatMessages.roomId, roomId), isNull(chatMessages.deletedAt)))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(1);

  const now = new Date();
  const readTimestamp = latestMsg && latestMsg.createdAt > now ? latestMsg.createdAt : now;

  await db
    .insert(chatReadStates)
    .values({
      userId,
      roomId,
      lastReadMessageId: latestMsg?.id ?? null,
      lastReadAt: readTimestamp,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [chatReadStates.userId, chatReadStates.roomId],
      set: {
        lastReadMessageId: latestMsg?.id ?? null,
        lastReadAt: readTimestamp,
        updatedAt: now,
      },
    });

  return {
    roomId,
    lastReadMessageId: latestMsg?.id ?? null,
    lastReadAt: readTimestamp.toISOString(),
  };
}

/**
 * Returns unread counts for ALL authorized rooms (department, direct, and group)
 * along with per-type totals.
 */
export async function getUnreadCounts(userId: string, role: UserRole) {
  const authorizedDeptIds = await getAuthorizedActiveDepartmentIds(userId, role);
  if (authorizedDeptIds.length > 0) {
    await ensureRoomsForDepartments(authorizedDeptIds);
  }

  const [deptRooms, memberRooms] = await Promise.all([
    authorizedDeptIds.length > 0
      ? db
          .select({ id: chatRooms.id })
          .from(chatRooms)
          .innerJoin(departments, eq(chatRooms.departmentId, departments.id))
          .where(
            and(
              eq(chatRooms.roomType, 'department'),
              inArray(chatRooms.departmentId, authorizedDeptIds),
              eq(chatRooms.isActive, true),
              eq(departments.isActive, true)
            )
          )
      : Promise.resolve([]),
    db
      .select({ id: chatRooms.id, roomType: chatRooms.roomType })
      .from(chatRoomMembers)
      .innerJoin(chatRooms, eq(chatRoomMembers.roomId, chatRooms.id))
      .where(
        and(
          eq(chatRoomMembers.userId, userId),
          eq(chatRoomMembers.isActive, true),
          eq(chatRooms.isActive, true),
          inArray(chatRooms.roomType, ['direct', 'group'])
        )
      ),
  ]);

  const roomTypeById = new Map<string, ChatRoomType>();
  for (const r of deptRooms) roomTypeById.set(r.id, 'department');
  for (const r of memberRooms) roomTypeById.set(r.id, r.roomType as 'direct' | 'group');

  const allRoomIds = Array.from(roomTypeById.keys());
  if (allRoomIds.length === 0) {
    return {
      totalUnread: 0,
      byType: { department: 0, direct: 0, group: 0 },
      rooms: {} as Record<string, number>,
    };
  }

  const rooms = await fetchUnreadCountsForRooms(userId, allRoomIds);
  const byType = { department: 0, direct: 0, group: 0 };
  let totalUnread = 0;

  for (const [roomId, count] of Object.entries(rooms)) {
    totalUnread += count;
    const t = roomTypeById.get(roomId);
    if (t) byType[t] += count;
  }

  return {
    totalUnread,
    byType,
    rooms,
  };
}

// ═══════════════════════════════════════════════════════════════
// ADMIN CHAT SETTINGS, BULK DELETION & AUDIT LOGGING (PRESERVED)
// ═══════════════════════════════════════════════════════════════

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

function getISTDateRangeBounds(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T00:00:00.000+05:30`);
  const end = new Date(`${endDate}T23:59:59.999+05:30`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    throw { status: 400, message: 'Invalid date range' };
  }
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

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
  const room = await ensureDepartmentChatRoom(dept.id);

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
// AUTOMATIC CHAT RETENTION CLEANUP (APPLIES CONSISTENTLY TO ALL CHAT MESSAGES)
// ═══════════════════════════════════════════════════════════════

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
 * Deletes ONLY expired chat_messages across department, direct, and group conversations
 * in manageable batches without ever deleting chat_rooms, chat_room_members, departments, or users.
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
