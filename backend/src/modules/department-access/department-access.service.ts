import { db, sql as neonSql } from '../../db/index.js';
import {
  users,
  departments,
  userDepartments,
  departmentEmployeePermissions,
  bdaAssignmentConfigs,
} from '../../db/schema.js';
import { eq, and, inArray, asc, desc } from 'drizzle-orm';
import {
  BDA_PERMISSIONS,
  DEPARTMENT_PERMISSION_CATALOG,
  getCatalogForDepartment,
  getAccessManageKeyForDepartment,
  type DepartmentRole,
  type PermissionDefinition,
} from './permission.catalog.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EffectiveDepartmentAccess {
  departmentId: string;
  departmentName: string;
  departmentSlug: string;
  isMember: boolean;
  globalRole: 'admin' | 'manager' | 'employee';
  departmentRole: DepartmentRole;
  isGlobalManagerInDept: boolean;
  isDepartmentManager: boolean;
  permissions: Record<string, boolean>;
  explicitOverrides: Record<
    string,
    {
      isGranted: boolean;
      grantedBy: string | null;
      grantedByName: string | null;
      updatedAt: string;
    }
  >;
  departmentRoleGrantedBy: string | null;
  departmentRoleGrantedByName: string | null;
  departmentRoleUpdatedAt: string | null;
}

/**
 * Resolves a single user's effective department-scoped role and permissions
 * directly from PostgreSQL (never trusting frontend state or localStorage).
 */
export async function resolveUserDepartmentAccess(
  userId: string,
  globalRole: 'admin' | 'manager' | 'employee',
  departmentId: string
): Promise<EffectiveDepartmentAccess> {
  const [dept] = await db
    .select({
      id: departments.id,
      name: departments.name,
      slug: departments.slug,
    })
    .from(departments)
    .where(eq(departments.id, departmentId))
    .limit(1);

  if (!dept) {
    throw { status: 404, message: 'Department not found' };
  }

  const catalog = getCatalogForDepartment(dept.slug);

  const [membership] = await db
    .select({
      departmentRole: userDepartments.departmentRole,
      departmentRoleGrantedBy: userDepartments.departmentRoleGrantedBy,
      departmentRoleUpdatedAt: userDepartments.departmentRoleUpdatedAt,
    })
    .from(userDepartments)
    .where(
      and(
        eq(userDepartments.userId, userId),
        eq(userDepartments.departmentId, departmentId)
      )
    )
    .limit(1);

  if (!membership) {
    const emptyPerms: Record<string, boolean> = {};
    for (const def of catalog) emptyPerms[def.key] = false;
    return {
      departmentId: dept.id,
      departmentName: dept.name,
      departmentSlug: dept.slug,
      isMember: false,
      globalRole,
      departmentRole: 'employee',
      isGlobalManagerInDept: false,
      isDepartmentManager: false,
      permissions: emptyPerms,
      explicitOverrides: {},
      departmentRoleGrantedBy: null,
      departmentRoleGrantedByName: null,
      departmentRoleUpdatedAt: null,
    };
  }

  const isGlobalManagerInDept = globalRole === 'manager';
  const storedDeptRole: DepartmentRole =
    membership.departmentRole === 'department_manager' ? 'department_manager' : 'employee';
  const isDepartmentManager = isGlobalManagerInDept || storedDeptRole === 'department_manager';

  // Load explicit permission rows for this (user, department)
  const permRows = await db
    .select({
      permissionKey: departmentEmployeePermissions.permissionKey,
      isGranted: departmentEmployeePermissions.isGranted,
      grantedBy: departmentEmployeePermissions.grantedBy,
      updatedAt: departmentEmployeePermissions.updatedAt,
    })
    .from(departmentEmployeePermissions)
    .where(
      and(
        eq(departmentEmployeePermissions.userId, userId),
        eq(departmentEmployeePermissions.departmentId, departmentId)
      )
    );

  const granterIds = Array.from(
    new Set(
      [
        membership.departmentRoleGrantedBy,
        ...permRows.map((p) => p.grantedBy),
      ].filter((id): id is string => Boolean(id))
    )
  );

  const granterNameMap = new Map<string, string>();
  if (granterIds.length > 0) {
    const granters = await db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(inArray(users.id, granterIds));
    for (const g of granters) granterNameMap.set(g.id, g.fullName);
  }

  const explicitOverrides: EffectiveDepartmentAccess['explicitOverrides'] = {};
  for (const row of permRows) {
    explicitOverrides[row.permissionKey] = {
      isGranted: row.isGranted,
      grantedBy: row.grantedBy,
      grantedByName: row.grantedBy ? granterNameMap.get(row.grantedBy) ?? null : null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  // Legacy BDA Excel upload flag compatibility (preserves existing Naveen uploader config)
  let legacyBdaCanUpload = false;
  if (dept.slug === 'bda' && !isGlobalManagerInDept) {
    const [bdaCfg] = await db
      .select({ canUploadExcel: bdaAssignmentConfigs.canUploadExcel })
      .from(bdaAssignmentConfigs)
      .where(eq(bdaAssignmentConfigs.userId, userId))
      .limit(1);
    legacyBdaCanUpload = Boolean(bdaCfg?.canUploadExcel);
  }

  const permissions: Record<string, boolean> = {};
  for (const def of catalog) {
    if (isGlobalManagerInDept) {
      // Existing global Managers (e.g., Sanjay, Navya) retain full departmental permissions
      permissions[def.key] = true;
    } else if (Object.prototype.hasOwnProperty.call(explicitOverrides, def.key)) {
      // Explicit delegation/revocation always takes precedence (for both Employee and Department Manager)
      permissions[def.key] = explicitOverrides[def.key].isGranted;
    } else if (dept.slug === 'bda' && def.key === BDA_PERMISSIONS.EXCEL_IMPORT) {
      // Preserve legacy BDA uploader config (e.g., Naveen) unless explicitly overridden
      permissions[def.key] = legacyBdaCanUpload;
    } else {
      // Preserve baseline employee capabilities for untouched employees
      permissions[def.key] = def.defaultForEmployee;
    }
  }

  return {
    departmentId: dept.id,
    departmentName: dept.name,
    departmentSlug: dept.slug,
    isMember: true,
    globalRole,
    departmentRole: isGlobalManagerInDept ? 'department_manager' : storedDeptRole,
    isGlobalManagerInDept,
    isDepartmentManager,
    permissions,
    explicitOverrides,
    departmentRoleGrantedBy: membership.departmentRoleGrantedBy,
    departmentRoleGrantedByName: membership.departmentRoleGrantedBy
      ? granterNameMap.get(membership.departmentRoleGrantedBy) ?? null
      : null,
    departmentRoleUpdatedAt: membership.departmentRoleUpdatedAt
      ? membership.departmentRoleUpdatedAt.toISOString()
      : null,
  };
}

/**
 * Convenience helper: resolves effective BDA access by department slug.
 */
export async function resolveUserBdaAccess(
  userId: string,
  globalRole: 'admin' | 'manager' | 'employee'
): Promise<EffectiveDepartmentAccess | null> {
  const [bdaDept] = await db
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.slug, 'bda'))
    .limit(1);
  if (!bdaDept) return null;
  return resolveUserDepartmentAccess(userId, globalRole, bdaDept.id);
}

/**
 * Verifies whether the authenticated actor is authorized to manage employee access
 * inside the specified department, returning the set of permissions they may delegate.
 */
async function assertCanManageDepartmentAccess(
  actorUserId: string,
  actorRole: 'admin' | 'manager' | 'employee',
  departmentId: string
): Promise<{
  department: { id: string; name: string; slug: string };
  catalog: PermissionDefinition[];
  delegatableKeys: Set<string>;
  canPromoteDepartmentManager: boolean;
}> {
  if (!UUID_REGEX.test(departmentId)) {
    throw { status: 400, message: 'Invalid department ID format.' };
  }

  const [dept] = await db
    .select({
      id: departments.id,
      name: departments.name,
      slug: departments.slug,
    })
    .from(departments)
    .where(eq(departments.id, departmentId))
    .limit(1);

  if (!dept) {
    throw { status: 404, message: 'Department not found.' };
  }

  const catalog = getCatalogForDepartment(dept.slug);

  if (actorRole === 'admin') {
    return {
      department: dept,
      catalog,
      delegatableKeys: new Set(catalog.map((d) => d.key)),
      canPromoteDepartmentManager: true,
    };
  }

  const actorAccess = await resolveUserDepartmentAccess(actorUserId, actorRole, departmentId);

  if (!actorAccess.isMember) {
    throw {
      status: 403,
      message: 'Forbidden: You are not assigned to this department.',
    };
  }

  // Global Managers assigned to this department have full delegation authority inside it
  if (actorAccess.isGlobalManagerInDept) {
    return {
      department: dept,
      catalog,
      delegatableKeys: new Set(catalog.map((d) => d.key)),
      canPromoteDepartmentManager: true,
    };
  }

  // Department-level Manager with explicit access.manage permission can delegate only permissions they possess
  const accessManageKey = getAccessManageKeyForDepartment(dept.slug);
  if (
    actorAccess.departmentRole === 'department_manager' &&
    accessManageKey &&
    actorAccess.permissions[accessManageKey]
  ) {
    const possessed = new Set(
      catalog.filter((d) => actorAccess.permissions[d.key]).map((d) => d.key)
    );
    return {
      department: dept,
      catalog,
      delegatableKeys: possessed,
      canPromoteDepartmentManager: false, // Only Global Managers & Admin promote Department Managers
    };
  }

  throw {
    status: 403,
    message: 'Forbidden: You do not have authority to manage employee access for this department.',
  };
}

/**
 * Returns the list of departments where the authenticated user can manage Employee Access.
 */
export async function listManageableDepartments(
  actorUserId: string,
  actorRole: 'admin' | 'manager' | 'employee'
) {
  if (actorRole === 'admin') {
    const allDepts = await db
      .select({
        id: departments.id,
        name: departments.name,
        slug: departments.slug,
        accentColor: departments.accentColor,
        isActive: departments.isActive,
      })
      .from(departments)
      .where(eq(departments.isActive, true))
      .orderBy(asc(departments.name));

    return allDepts.map((d) => ({
      ...d,
      supportedPermissionsCount: getCatalogForDepartment(d.slug).length,
      canPromoteDepartmentManager: true,
    }));
  }

  const memberships = await db
    .select({
      id: departments.id,
      name: departments.name,
      slug: departments.slug,
      accentColor: departments.accentColor,
      isActive: departments.isActive,
      departmentRole: userDepartments.departmentRole,
    })
    .from(userDepartments)
    .innerJoin(departments, eq(userDepartments.departmentId, departments.id))
    .where(and(eq(userDepartments.userId, actorUserId), eq(departments.isActive, true)))
    .orderBy(asc(departments.name));

  const manageable = [];
  for (const m of memberships) {
    if (actorRole === 'manager') {
      manageable.push({
        id: m.id,
        name: m.name,
        slug: m.slug,
        accentColor: m.accentColor,
        isActive: m.isActive,
        supportedPermissionsCount: getCatalogForDepartment(m.slug).length,
        canPromoteDepartmentManager: true,
      });
    } else if (m.departmentRole === 'department_manager') {
      const access = await resolveUserDepartmentAccess(actorUserId, actorRole, m.id);
      const manageKey = getAccessManageKeyForDepartment(m.slug);
      if (manageKey && access.permissions[manageKey]) {
        manageable.push({
          id: m.id,
          name: m.name,
          slug: m.slug,
          accentColor: m.accentColor,
          isActive: m.isActive,
          supportedPermissionsCount: getCatalogForDepartment(m.slug).length,
          canPromoteDepartmentManager: false,
        });
      }
    }
  }

  return manageable;
}

/**
 * Lists all active non-admin employees inside a department along with their
 * department-scoped role and resolved permissions.
 */
export async function listDepartmentEmployeesAccess(
  actorUserId: string,
  actorRole: 'admin' | 'manager' | 'employee',
  departmentId: string
) {
  const { department, catalog, delegatableKeys, canPromoteDepartmentManager } =
    await assertCanManageDepartmentAccess(actorUserId, actorRole, departmentId);

  const memberRows = await db
    .select({
      userId: users.id,
      fullName: users.fullName,
      username: users.username,
      email: users.email,
      globalRole: users.role,
      isActive: users.isActive,
      departmentRole: userDepartments.departmentRole,
      assignedAt: userDepartments.assignedAt,
    })
    .from(userDepartments)
    .innerJoin(users, eq(userDepartments.userId, users.id))
    .where(and(eq(userDepartments.departmentId, departmentId), eq(users.isActive, true)))
    .orderBy(asc(users.fullName));

  const nonAdminMembers = memberRows.filter((m) => m.globalRole !== 'admin');

  const employees = await Promise.all(
    nonAdminMembers.map(async (m) => {
      const access = await resolveUserDepartmentAccess(m.userId, m.globalRole, departmentId);
      const grantedCount = catalog.filter((def) => access.permissions[def.key]).length;
      const canBeManaged =
        m.userId !== actorUserId &&
        (actorRole === 'admin' ? m.globalRole !== 'manager' : m.globalRole === 'employee');

      return {
        userId: m.userId,
        fullName: m.fullName,
        username: m.username,
        email: m.email,
        globalRole: m.globalRole,
        departmentId: department.id,
        departmentName: department.name,
        departmentSlug: department.slug,
        departmentRole: access.departmentRole,
        isGlobalManagerInDept: access.isGlobalManagerInDept,
        isDepartmentManager: access.isDepartmentManager,
        departmentRoleGrantedBy: access.departmentRoleGrantedBy,
        departmentRoleGrantedByName: access.departmentRoleGrantedByName,
        departmentRoleUpdatedAt: access.departmentRoleUpdatedAt,
        permissions: access.permissions,
        explicitOverrides: access.explicitOverrides,
        grantedCount,
        totalPermissionsCount: catalog.length,
        canBeManaged,
      };
    })
  );

  return {
    department,
    catalog,
    delegatableKeys: Array.from(delegatableKeys),
    canPromoteDepartmentManager,
    employees,
  };
}

/**
 * Updates an employee's department-scoped role and permissions inside a specific department.
 * Never modifies global users.role. Enforces strict department isolation and delegation rules.
 */
export async function updateEmployeeDepartmentAccess(
  actorUserId: string,
  actorRole: 'admin' | 'manager' | 'employee',
  departmentId: string,
  targetUserId: string,
  input: {
    departmentRole: DepartmentRole;
    permissions: Record<string, boolean>;
  }
) {
  if (!UUID_REGEX.test(targetUserId)) {
    throw { status: 400, message: 'Invalid employee ID format.' };
  }

  if (targetUserId === actorUserId) {
    throw {
      status: 403,
      message: 'Forbidden: You cannot modify your own department permissions.',
    };
  }

  const { department, catalog, delegatableKeys, canPromoteDepartmentManager } =
    await assertCanManageDepartmentAccess(actorUserId, actorRole, departmentId);

  const [targetUser] = await db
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

  if (!targetUser) {
    throw { status: 404, message: 'Target employee not found.' };
  }

  if (!targetUser.isActive) {
    throw { status: 400, message: 'Cannot modify permissions for an inactive account.' };
  }

  if (targetUser.role === 'admin') {
    throw { status: 403, message: 'Forbidden: Admin accounts cannot be modified here.' };
  }

  if (targetUser.role === 'manager') {
    throw {
      status: 403,
      message:
        'Forbidden: Existing global Managers retain their full department permissions and cannot be downgraded via department access settings.',
    };
  }

  // Verify target employee belongs to this exact department
  const [targetMembership] = await db
    .select({
      id: userDepartments.id,
      departmentRole: userDepartments.departmentRole,
    })
    .from(userDepartments)
    .where(
      and(
        eq(userDepartments.userId, targetUserId),
        eq(userDepartments.departmentId, departmentId)
      )
    )
    .limit(1);

  if (!targetMembership) {
    throw {
      status: 403,
      message: `Forbidden: ${targetUser.fullName} does not belong to the ${department.name} department.`,
    };
  }

  // Verify department manager promotion authority
  const desiredDeptRole: DepartmentRole =
    input.departmentRole === 'department_manager' ? 'department_manager' : 'employee';

  if (
    desiredDeptRole !== targetMembership.departmentRole &&
    !canPromoteDepartmentManager
  ) {
    throw {
      status: 403,
      message:
        'Forbidden: Only a global Department Manager or Admin can promote or demote Department Manager status.',
    };
  }

  // Validate every supplied permission key against department catalog & actor delegation authority
  const validKeys = new Set(catalog.map((d) => d.key));
  const entries = Object.entries(input.permissions || {});

  for (const [key, isGranted] of entries) {
    if (!validKeys.has(key)) {
      throw {
        status: 422,
        message: `Invalid permission key "${key}" for the ${department.name} department.`,
      };
    }
    if (isGranted && !delegatableKeys.has(key)) {
      throw {
        status: 403,
        message: `Forbidden: You are not authorized to delegate permission "${key}".`,
      };
    }
  }

  const now = new Date();
  const nowIso = now.toISOString();

  // 1. Update department-scoped role on user_departments (NEVER touching users.role)
  if (desiredDeptRole !== targetMembership.departmentRole) {
    await db
      .update(userDepartments)
      .set({
        departmentRole: desiredDeptRole,
        departmentRoleGrantedBy: actorUserId,
        departmentRoleUpdatedAt: now,
      })
      .where(eq(userDepartments.id, targetMembership.id));
  }

  // 2. Upsert explicit department_employee_permissions atomically
  if (entries.length > 0) {
    await neonSql.transaction((txn) =>
      entries.map(([key, isGranted]) =>
        txn`
          INSERT INTO department_employee_permissions (
            user_id, department_id, permission_key, is_granted, granted_by, created_at, updated_at
          )
          VALUES (
            ${targetUserId}::uuid,
            ${departmentId}::uuid,
            ${key},
            ${Boolean(isGranted)},
            ${actorUserId}::uuid,
            ${nowIso}::timestamptz,
            ${nowIso}::timestamptz
          )
          ON CONFLICT (user_id, department_id, permission_key) DO UPDATE SET
            is_granted = EXCLUDED.is_granted,
            granted_by = EXCLUDED.granted_by,
            updated_at = EXCLUDED.updated_at
        `
      )
    );
  }

  // 3. Keep legacy bda_assignment_configs.can_upload_excel synchronized for BDA
  if (
    department.slug === 'bda' &&
    Object.prototype.hasOwnProperty.call(input.permissions, BDA_PERMISSIONS.EXCEL_IMPORT)
  ) {
    const canUpload = Boolean(input.permissions[BDA_PERMISSIONS.EXCEL_IMPORT]);
    await neonSql`
      INSERT INTO bda_assignment_configs (
        user_id, is_in_rotation, rotation_order, can_upload_excel, updated_by, updated_at
      )
      VALUES (
        ${targetUserId}::uuid,
        false,
        999,
        ${canUpload},
        ${actorUserId}::uuid,
        ${nowIso}::timestamptz
      )
      ON CONFLICT (user_id) DO UPDATE SET
        can_upload_excel = EXCLUDED.can_upload_excel,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at
    `;
  }

  return resolveUserDepartmentAccess(targetUserId, targetUser.role, departmentId);
}

/**
 * Returns the authenticated user's own effective access across all their assigned departments.
 */
export async function getMyDepartmentAccessSummary(
  userId: string,
  globalRole: 'admin' | 'manager' | 'employee'
) {
  const memberships = await db
    .select({
      departmentId: departments.id,
    })
    .from(userDepartments)
    .innerJoin(departments, eq(userDepartments.departmentId, departments.id))
    .where(and(eq(userDepartments.userId, userId), eq(departments.isActive, true)))
    .orderBy(asc(departments.name));

  const results = await Promise.all(
    memberships.map((m) => resolveUserDepartmentAccess(userId, globalRole, m.departmentId))
  );

  return results;
}

/**
 * Admin-only oversight overview: lists all department-level Manager promotions
 * and explicit delegated permissions across all departments, including who granted them.
 */
export async function getAdminDepartmentAccessOverview() {
  // All department-level Manager promotions (where global role is employee)
  const promotedRows = await db
    .select({
      userId: users.id,
      fullName: users.fullName,
      username: users.username,
      globalRole: users.role,
      departmentId: departments.id,
      departmentName: departments.name,
      departmentSlug: departments.slug,
      departmentRole: userDepartments.departmentRole,
      grantedBy: userDepartments.departmentRoleGrantedBy,
      updatedAt: userDepartments.departmentRoleUpdatedAt,
    })
    .from(userDepartments)
    .innerJoin(users, eq(userDepartments.userId, users.id))
    .innerJoin(departments, eq(userDepartments.departmentId, departments.id))
    .where(
      and(
        eq(userDepartments.departmentRole, 'department_manager'),
        eq(users.role, 'employee')
      )
    )
    .orderBy(desc(userDepartments.departmentRoleUpdatedAt));

  // All explicit permission override rows
  const permRows = await db
    .select({
      id: departmentEmployeePermissions.id,
      userId: users.id,
      fullName: users.fullName,
      username: users.username,
      departmentId: departments.id,
      departmentName: departments.name,
      departmentSlug: departments.slug,
      permissionKey: departmentEmployeePermissions.permissionKey,
      isGranted: departmentEmployeePermissions.isGranted,
      grantedBy: departmentEmployeePermissions.grantedBy,
      updatedAt: departmentEmployeePermissions.updatedAt,
    })
    .from(departmentEmployeePermissions)
    .innerJoin(users, eq(departmentEmployeePermissions.userId, users.id))
    .innerJoin(departments, eq(departmentEmployeePermissions.departmentId, departments.id))
    .orderBy(desc(departmentEmployeePermissions.updatedAt));

  const granterIds = Array.from(
    new Set(
      [
        ...promotedRows.map((r) => r.grantedBy),
        ...permRows.map((r) => r.grantedBy),
      ].filter((id): id is string => Boolean(id))
    )
  );

  const granterMap = new Map<string, { fullName: string; username: string }>();
  if (granterIds.length > 0) {
    const granters = await db
      .select({ id: users.id, fullName: users.fullName, username: users.username })
      .from(users)
      .where(inArray(users.id, granterIds));
    for (const g of granters) {
      granterMap.set(g.id, { fullName: g.fullName, username: g.username });
    }
  }

  // Group overrides by (userId, departmentId) for clean Admin table rendering
  const byUserDept = new Map<
    string,
    {
      userId: string;
      fullName: string;
      username: string;
      departmentId: string;
      departmentName: string;
      departmentSlug: string;
      departmentRole: DepartmentRole;
      departmentRoleGrantedByName: string | null;
      departmentRoleUpdatedAt: string | null;
      permissions: Array<{
        key: string;
        label: string;
        isGranted: boolean;
        grantedByName: string | null;
        updatedAt: string;
      }>;
    }
  >();

  for (const p of promotedRows) {
    const key = `${p.userId}:${p.departmentId}`;
    byUserDept.set(key, {
      userId: p.userId,
      fullName: p.fullName,
      username: p.username,
      departmentId: p.departmentId,
      departmentName: p.departmentName,
      departmentSlug: p.departmentSlug,
      departmentRole: 'department_manager',
      departmentRoleGrantedByName: p.grantedBy ? granterMap.get(p.grantedBy)?.fullName ?? null : null,
      departmentRoleUpdatedAt: p.updatedAt ? p.updatedAt.toISOString() : null,
      permissions: [],
    });
  }

  for (const row of permRows) {
    const key = `${row.userId}:${row.departmentId}`;
    const catalog = getCatalogForDepartment(row.departmentSlug);
    const def = catalog.find((c) => c.key === row.permissionKey);

    if (!byUserDept.has(key)) {
      byUserDept.set(key, {
        userId: row.userId,
        fullName: row.fullName,
        username: row.username,
        departmentId: row.departmentId,
        departmentName: row.departmentName,
        departmentSlug: row.departmentSlug,
        departmentRole: 'employee',
        departmentRoleGrantedByName: null,
        departmentRoleUpdatedAt: null,
        permissions: [],
      });
    }

    byUserDept.get(key)!.permissions.push({
      key: row.permissionKey,
      label: def?.label ?? row.permissionKey,
      isGranted: row.isGranted,
      grantedByName: row.grantedBy ? granterMap.get(row.grantedBy)?.fullName ?? null : null,
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  return {
    records: Array.from(byUserDept.values()),
    catalogByDepartment: DEPARTMENT_PERMISSION_CATALOG,
  };
}

/**
 * Admin-only revocation endpoint:
 * - Revoke a single delegated permission, OR
 * - Revoke department-level Manager status (demoting back to 'employee' and resetting elevated permissions).
 */
export async function adminRevokeDepartmentAccess(
  adminUserId: string,
  input: {
    userId: string;
    departmentId: string;
    permissionKey?: string;
    revokeDepartmentManager?: boolean;
  }
) {
  if (!UUID_REGEX.test(input.userId) || !UUID_REGEX.test(input.departmentId)) {
    throw { status: 400, message: 'Invalid user ID or department ID.' };
  }

  const [dept] = await db
    .select({ id: departments.id, slug: departments.slug, name: departments.name })
    .from(departments)
    .where(eq(departments.id, input.departmentId))
    .limit(1);

  if (!dept) {
    throw { status: 404, message: 'Department not found.' };
  }

  const now = new Date();
  const nowIso = now.toISOString();

  if (input.revokeDepartmentManager) {
    await db
      .update(userDepartments)
      .set({
        departmentRole: 'employee',
        departmentRoleGrantedBy: adminUserId,
        departmentRoleUpdatedAt: now,
      })
      .where(
        and(
          eq(userDepartments.userId, input.userId),
          eq(userDepartments.departmentId, input.departmentId)
        )
      );

    // Revoke elevated (non-default) delegated permissions in this department
    const catalog = getCatalogForDepartment(dept.slug);
    const elevatedKeys = catalog.filter((c) => !c.defaultForEmployee).map((c) => c.key);

    if (elevatedKeys.length > 0) {
      await neonSql.transaction((txn) =>
        elevatedKeys.map((key) =>
          txn`
            INSERT INTO department_employee_permissions (
              user_id, department_id, permission_key, is_granted, granted_by, created_at, updated_at
            )
            VALUES (
              ${input.userId}::uuid,
              ${input.departmentId}::uuid,
              ${key},
              false,
              ${adminUserId}::uuid,
              ${nowIso}::timestamptz,
              ${nowIso}::timestamptz
            )
            ON CONFLICT (user_id, department_id, permission_key) DO UPDATE SET
              is_granted = false,
              granted_by = EXCLUDED.granted_by,
              updated_at = EXCLUDED.updated_at
          `
        )
      );
    }

    if (dept.slug === 'bda') {
      await db
        .update(bdaAssignmentConfigs)
        .set({ canUploadExcel: false, updatedBy: adminUserId, updatedAt: now })
        .where(eq(bdaAssignmentConfigs.userId, input.userId));
    }
  } else if (input.permissionKey) {
    const catalog = getCatalogForDepartment(dept.slug);
    if (!catalog.some((c) => c.key === input.permissionKey)) {
      throw { status: 422, message: `Invalid permission key "${input.permissionKey}".` };
    }

    await neonSql`
      INSERT INTO department_employee_permissions (
        user_id, department_id, permission_key, is_granted, granted_by, created_at, updated_at
      )
      VALUES (
        ${input.userId}::uuid,
        ${input.departmentId}::uuid,
        ${input.permissionKey},
        false,
        ${adminUserId}::uuid,
        ${nowIso}::timestamptz,
        ${nowIso}::timestamptz
      )
      ON CONFLICT (user_id, department_id, permission_key) DO UPDATE SET
        is_granted = false,
        granted_by = EXCLUDED.granted_by,
        updated_at = EXCLUDED.updated_at
    `;

    if (dept.slug === 'bda' && input.permissionKey === BDA_PERMISSIONS.EXCEL_IMPORT) {
      await db
        .update(bdaAssignmentConfigs)
        .set({ canUploadExcel: false, updatedBy: adminUserId, updatedAt: now })
        .where(eq(bdaAssignmentConfigs.userId, input.userId));
    }
  } else {
    throw {
      status: 422,
      message: 'Specify either permissionKey or revokeDepartmentManager.',
    };
  }

  return getAdminDepartmentAccessOverview();
}
