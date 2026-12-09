import { api } from './api';

export type DepartmentRole = 'employee' | 'department_manager';

export interface PermissionDefinition {
  key: string;
  label: string;
  description: string;
  group: string;
  departmentSlug: string;
  defaultForEmployee: boolean;
  recommendedForDeptManager: boolean;
}

export interface ManageableDepartment {
  id: string;
  name: string;
  slug: string;
  accentColor: string;
  isActive: boolean;
  supportedPermissionsCount: number;
  canPromoteDepartmentManager: boolean;
}

export interface DepartmentEmployeeAccessRow {
  userId: string;
  fullName: string;
  username: string;
  email: string | null;
  globalRole: 'admin' | 'manager' | 'employee';
  departmentId: string;
  departmentName: string;
  departmentSlug: string;
  departmentRole: DepartmentRole;
  isGlobalManagerInDept: boolean;
  isDepartmentManager: boolean;
  departmentRoleGrantedBy: string | null;
  departmentRoleGrantedByName: string | null;
  departmentRoleUpdatedAt: string | null;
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
  grantedCount: number;
  totalPermissionsCount: number;
  canBeManaged: boolean;
}

export interface DepartmentEmployeesAccessResponse {
  department: {
    id: string;
    name: string;
    slug: string;
  };
  catalog: PermissionDefinition[];
  delegatableKeys: string[];
  canPromoteDepartmentManager: boolean;
  employees: DepartmentEmployeeAccessRow[];
}

export interface AdminAccessOverviewRecord {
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

export interface AdminDepartmentAccessOverviewResponse {
  records: AdminAccessOverviewRecord[];
  catalogByDepartment: Record<string, PermissionDefinition[]>;
}

export async function fetchManageableDepartments(): Promise<ManageableDepartment[]> {
  return api.get<ManageableDepartment[]>('/department-access/manageable-departments');
}

export async function fetchDepartmentEmployeesAccess(
  departmentId: string
): Promise<DepartmentEmployeesAccessResponse> {
  return api.get<DepartmentEmployeesAccessResponse>(
    `/department-access/departments/${departmentId}/employees`
  );
}

export async function updateDepartmentEmployeeAccess(
  departmentId: string,
  userId: string,
  payload: {
    departmentRole: DepartmentRole;
    permissions: Record<string, boolean>;
  }
) {
  return api.put(
    `/department-access/departments/${departmentId}/employees/${userId}`,
    payload
  );
}

export async function fetchAdminDepartmentAccessOverview(): Promise<AdminDepartmentAccessOverviewResponse> {
  return api.get<AdminDepartmentAccessOverviewResponse>('/department-access/admin/overview');
}

export async function adminRevokeDepartmentAccess(payload: {
  userId: string;
  departmentId: string;
  permissionKey?: string;
  revokeDepartmentManager?: boolean;
}): Promise<AdminDepartmentAccessOverviewResponse> {
  return api.post<AdminDepartmentAccessOverviewResponse>('/department-access/admin/revoke', payload);
}
