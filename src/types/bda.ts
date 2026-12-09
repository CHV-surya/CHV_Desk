export const BDA_STATUSES = [
  'New',
  'Pending',
  'Interested',
  'Quotation Sent',
  'Call Back Requested',
  'In Discussion',
  'Converted',
  'Not Interested',
] as const;

export type BdaStatus = (typeof BDA_STATUSES)[number];

export interface BdaPermissions {
  canAccessEnquiries: boolean;
  canViewAllCustomers?: boolean;
  canAddCustomers?: boolean;
  canEditCustomers?: boolean;
  canDeleteCustomers?: boolean;
  canAccessMeetings: boolean;
  canCreateMeetings?: boolean;
  canManageMeetings?: boolean;
  canUploadExcel: boolean;
  canExportExcel?: boolean;
  canReviewDuplicates?: boolean;
  canManageConfig: boolean;
  canManageAccess?: boolean;
  canAssignCustomers: boolean;
  canReassignCustomers?: boolean;
  isBdaManager: boolean;
  isAdminMeetingOnly: boolean;
  departmentRole?: 'employee' | 'department_manager';
  bdaDepartmentId?: string | null;
  effectivePermissions?: Record<string, boolean>;
}

export interface BdaCustomerProfilePermissions {
  canEditCustomer: boolean;
  canAddFollowUp: boolean;
  canManageAssignment: boolean;
  canDeleteCustomer: boolean;
}

export interface BdaCustomer {
  id: string;
  customerName: string;
  companyName: string | null;
  phoneNumber: string;
  email: string | null;
  location: string | null;
  projectId: string | null;
  projectName?: string | null;
  projectDepartmentId?: string | null;
  projectDepartmentName?: string | null;
  requiredSoftware: string;
  requirements: string | null;
  leadSource: string | null;
  enquiryDate: string;
  followUpStatus: BdaStatus;
  remarks: string | null;
  nextFollowUpDate: string | null;
  assignedTo?: string | null;
  assignedToName?: string | null;
  assignedToUsername?: string | null;
  uploadBatchId?: string | null;
  sourceType?: 'manual' | 'excel_import' | string;
  createdBy: string;
  creatorName?: string | null;
  creatorUsername?: string | null;
  updatedBy: string | null;
  updaterName?: string | null;
  updaterUsername?: string | null;
  createdAt: string;
  updatedAt: string;
  profilePermissions?: BdaCustomerProfilePermissions;
}

export interface BdaSummary {
  total: number;
  newEnquiries: number;
  pendingFollowUps: number;
  interested: number;
  quotationsSent: number;
  converted: number;
  notInterested: number;
  inDiscussion: number;
}

export interface BdaProject {
  id: string;
  name: string;
  status: string;
  departmentId: string;
  departmentName: string;
  departmentSlug: string;
}

export interface CreateCustomerPayload {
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
  followUpStatus?: BdaStatus;
  remarks?: string | null;
  nextFollowUpDate?: string | null;
  assignedTo?: string | null;
  allowPotentialDuplicate?: boolean;
}

export interface UpdateCustomerPayload {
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
  followUpStatus?: BdaStatus;
  remarks?: string | null;
  nextFollowUpDate?: string | null;
  assignedTo?: string | null;
}

export interface BdaTeamMemberConfig {
  userId: string;
  fullName: string;
  username: string;
  role: 'manager' | 'employee' | string;
  isInRotation: boolean;
  rotationOrder: number;
  canUploadExcel: boolean;
  updatedAt: string;
}

export interface RotationEmployee {
  userId: string;
  fullName: string;
  username: string;
  role: string;
  rotationOrder: number;
}

export interface BdaConfigResponse {
  members: BdaTeamMemberConfig[];
  activeRotation: RotationEmployee[];
  nextStartIndex: number;
  canManageConfig: boolean;
}

export interface BdaAvailableEmployee {
  userId: string;
  fullName: string;
  username: string;
  email: string | null;
  role: 'manager' | 'employee' | string;
  departmentNames: string[];
}

export interface BdaAccessMember extends BdaTeamMemberConfig {
  email?: string | null;
}

export interface BdaAccessDirectoryResponse {
  members: BdaAccessMember[];
  availableEmployees: BdaAvailableEmployee[];
  canCreateManager: boolean;
}

export interface DistributionCount {
  userId: string;
  fullName: string;
  username: string;
  count: number;
}

export interface DuplicateMatchInfo {
  source: 'database' | 'in_file';
  existingId?: string;
  existingRowNumber?: number;
  customerName: string;
  companyName?: string | null;
  phoneNumber: string;
  assignedToName?: string | null;
  matchedOn: 'phone_and_name' | 'phone_only' | 'name_only';
}

export type ExcelPreviewRowStatus =
  | 'unique'
  | 'exact_duplicate'
  | 'potential_match'
  | 'invalid'
  | 'sync_update';

export interface ExcelPreviewRow {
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
  status: ExcelPreviewRowStatus;
  validationErrors: string[];
  matches: DuplicateMatchInfo[];
  assignedPreviewUserId?: string | null;
  assignedPreviewName?: string | null;
}

export interface ExcelPreviewResponse {
  fileName: string;
  fileHash: string;
  idempotencyKey: string;
  summary: {
    totalRows: number;
    validCount: number;
    uniqueCount: number;
    exactDuplicateCount: number;
    potentialMatchCount: number;
    invalidCount: number;
    syncUpdateCount: number;
    readyToImportCount: number;
  };
  activeRotation: RotationEmployee[];
  nextStartIndex: number;
  expectedDistribution: DistributionCount[];
  rows: ExcelPreviewRow[];
}

export interface ExcelConfirmResult {
  alreadyProcessed: boolean;
  batchId: string;
  fileName: string;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  skippedDuplicatesCount: number;
  distribution: DistributionCount[];
}

export interface BdaUploadBatch {
  id: string;
  uploadedBy: string;
  uploaderName: string;
  uploaderUsername: string;
  fileName: string;
  totalRows: number;
  importedCount: number;
  exactDuplicateCount: number;
  potentialMatchCount: number;
  invalidCount: number;
  updatedCount: number;
  distributionSummary: DistributionCount[];
  createdAt: string;
}

export interface BdaAssignmentHistoryItem {
  id: string;
  customerId: string;
  previousAssigneeId: string | null;
  previousAssigneeName: string | null;
  newAssigneeId: string | null;
  newAssigneeName: string | null;
  assignedBy: string | null;
  assignedByName: string | null;
  assignmentType: 'round_robin' | 'manual' | 'reassignment' | string;
  uploadBatchId: string | null;
  notes: string | null;
  assignedAt: string;
}

export type FollowUpEntryType = 'follow_up' | 'progress_update';

export interface BdaCustomerFollowUpItem {
  id: string;
  customerId: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorRole: string;
  entryType: FollowUpEntryType;
  note: string;
  followUpStatus: BdaStatus | string | null;
  nextFollowUpDate: string | null;
  createdAt: string;
  isLegacyRemark?: boolean;
}

export interface AddFollowUpPayload {
  entryType: FollowUpEntryType;
  note: string;
  followUpStatus?: BdaStatus;
  nextFollowUpDate?: string | null;
}

export type MeetingScheduleMode = 'one_time' | 'multiple_dates' | 'recurring';
export type RecurrencePattern = 'daily' | 'weekly' | 'weekdays' | 'custom';

export interface BdaMeeting {
  id: string;
  customerId: string | null;
  clientName: string;
  clientPhone: string;
  meetingTitle: string;
  meetingDate: string;
  meetingTime: string;
  notes: string | null;
  scheduleMode: MeetingScheduleMode;
  seriesId: string | null;
  createdBy: string;
  creatorName: string;
  creatorUsername: string;
  creatorRole: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMeetingPayload {
  customerId?: string | null;
  clientName: string;
  clientPhone: string;
  meetingTitle: string;
  meetingTime: string;
  notes?: string | null;
  scheduleMode: MeetingScheduleMode;
  meetingDate?: string;
  dates?: string[];
  recurrencePattern?: RecurrencePattern;
  startDate?: string;
  endDate?: string;
  weekdays?: number[];
}

export interface CreateMeetingsResponse {
  createdCount: number;
  skippedDuplicateCount: number;
  skippedDuplicateDates: string[];
  seriesId: string | null;
  meetings: BdaMeeting[];
}
