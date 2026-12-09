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

/**
 * Code-verified BDA permission catalog.
 * Every permission key corresponds directly to real, implemented BDA API routes and UI actions.
 */
export const BDA_PERMISSIONS = {
  CUSTOMERS_VIEW_ALL: 'bda.customers.view_all',
  CUSTOMERS_ADD: 'bda.customers.add',
  CUSTOMERS_EDIT: 'bda.customers.edit',
  CUSTOMERS_DELETE: 'bda.customers.delete',
  EXCEL_IMPORT: 'bda.excel.import',
  EXCEL_EXPORT: 'bda.excel.export',
  DUPLICATES_REVIEW: 'bda.duplicates.review',
  ASSIGNMENTS_MANAGE: 'bda.assignments.manage',
  ROTATION_CONFIGURE: 'bda.rotation.configure',
  MEETINGS_VIEW: 'bda.meetings.view',
  MEETINGS_CREATE: 'bda.meetings.create',
  MEETINGS_MANAGE: 'bda.meetings.manage',
  ACCESS_MANAGE: 'bda.access.manage',
} as const;

export type BdaPermissionKey = (typeof BDA_PERMISSIONS)[keyof typeof BDA_PERMISSIONS];

export const DEPARTMENT_PERMISSION_CATALOG: Record<string, PermissionDefinition[]> = {
  bda: [
    // Customer Management
    {
      key: BDA_PERMISSIONS.CUSTOMERS_VIEW_ALL,
      label: 'View All BDA Customer Enquiries',
      description: 'View all BDA department customer enquiries across all employees (not only own assigned leads)',
      group: 'Customer Management',
      departmentSlug: 'bda',
      defaultForEmployee: false,
      recommendedForDeptManager: true,
    },
    {
      key: BDA_PERMISSIONS.CUSTOMERS_ADD,
      label: 'Add Customers',
      description: 'Register new customer enquiries manually in the BDA workspace',
      group: 'Customer Management',
      departmentSlug: 'bda',
      defaultForEmployee: true,
      recommendedForDeptManager: true,
    },
    {
      key: BDA_PERMISSIONS.CUSTOMERS_EDIT,
      label: 'Edit Customer Records, Status & Follow-ups',
      description: 'Edit customer details, update follow-up status, remarks, and next follow-up dates',
      group: 'Customer Management',
      departmentSlug: 'bda',
      defaultForEmployee: true,
      recommendedForDeptManager: true,
    },
    {
      key: BDA_PERMISSIONS.CUSTOMERS_DELETE,
      label: 'Delete Customer Records',
      description: 'Delete accessible customer enquiry records from the BDA directory',
      group: 'Customer Management',
      departmentSlug: 'bda',
      defaultForEmployee: true,
      recommendedForDeptManager: true,
    },

    // Excel & Duplicate Management
    {
      key: BDA_PERMISSIONS.EXCEL_IMPORT,
      label: 'Import & Upload Excel',
      description: 'Upload customer Excel workbooks, preview rows, and confirm bulk imports',
      group: 'Excel & Duplicate Management',
      departmentSlug: 'bda',
      defaultForEmployee: false,
      recommendedForDeptManager: true,
    },
    {
      key: BDA_PERMISSIONS.EXCEL_EXPORT,
      label: 'Export Excel',
      description: 'Export accessible customer enquiries to Excel (.xlsx)',
      group: 'Excel & Duplicate Management',
      departmentSlug: 'bda',
      defaultForEmployee: true,
      recommendedForDeptManager: true,
    },
    {
      key: BDA_PERMISSIONS.DUPLICATES_REVIEW,
      label: 'Review Potential Duplicates',
      description: 'Review and approve potential duplicate matches during manual registration or Excel import',
      group: 'Excel & Duplicate Management',
      departmentSlug: 'bda',
      defaultForEmployee: true,
      recommendedForDeptManager: true,
    },

    // Assignment & Rotation Management
    {
      key: BDA_PERMISSIONS.ASSIGNMENTS_MANAGE,
      label: 'Manage Customer Assignments',
      description: 'Assign new customers to other BDA members and reassign existing customer records',
      group: 'Assignment & Rotation Management',
      departmentSlug: 'bda',
      defaultForEmployee: false,
      recommendedForDeptManager: true,
    },
    {
      key: BDA_PERMISSIONS.ROTATION_CONFIGURE,
      label: 'Configure Round-Robin & Upload Batches',
      description: 'Manage round-robin lead rotation order, Excel uploaders, and view upload batch history',
      group: 'Assignment & Rotation Management',
      departmentSlug: 'bda',
      defaultForEmployee: false,
      recommendedForDeptManager: true,
    },

    // Meeting Schedule
    {
      key: BDA_PERMISSIONS.MEETINGS_VIEW,
      label: 'View Meeting Schedule',
      description: 'View the shared BDA department meeting schedule',
      group: 'Meeting Schedule',
      departmentSlug: 'bda',
      defaultForEmployee: true,
      recommendedForDeptManager: true,
    },
    {
      key: BDA_PERMISSIONS.MEETINGS_CREATE,
      label: 'Create Meetings',
      description: 'Schedule one-time, multiple-date, and recurring client meetings',
      group: 'Meeting Schedule',
      departmentSlug: 'bda',
      defaultForEmployee: true,
      recommendedForDeptManager: true,
    },
    {
      key: BDA_PERMISSIONS.MEETINGS_MANAGE,
      label: 'Manage All Department Meetings',
      description: 'Delete any BDA department meeting in the shared schedule (not only own meetings)',
      group: 'Meeting Schedule',
      departmentSlug: 'bda',
      defaultForEmployee: false,
      recommendedForDeptManager: true,
    },

    // Department Team Access
    {
      key: BDA_PERMISSIONS.ACCESS_MANAGE,
      label: 'Manage BDA Employee Access',
      description: 'Add/remove BDA workspace members and delegate BDA permissions within this department',
      group: 'Department Access',
      departmentSlug: 'bda',
      defaultForEmployee: false,
      recommendedForDeptManager: true,
    },
  ],
};

export function getCatalogForDepartment(departmentSlug: string): PermissionDefinition[] {
  return DEPARTMENT_PERMISSION_CATALOG[departmentSlug.toLowerCase()] ?? [];
}

export function getAccessManageKeyForDepartment(departmentSlug: string): string | null {
  if (departmentSlug.toLowerCase() === 'bda') {
    return BDA_PERMISSIONS.ACCESS_MANAGE;
  }
  return null;
}
