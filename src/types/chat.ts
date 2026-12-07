export type ChatSenderRole = 'admin' | 'manager' | 'employee';

export interface ChatLastMessagePreview {
  id: string;
  message: string;
  senderName: string;
  createdAt: string;
}

export interface ChatRoom {
  id: string;
  departmentId: string;
  departmentName: string;
  departmentSlug: string;
  departmentColor: string;
  isActive: boolean;
  createdAt: string;
  memberCount: number;
  unreadCount: number;
  lastMessage: ChatLastMessagePreview | null;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderRole: ChatSenderRole;
  message: string;
  createdAt: string;
  updatedAt: string | null;
  canDelete: boolean;
}

export interface ChatMessagesResponse {
  messages: ChatMessage[];
  deletedMessageIds: string[];
  hasMore: boolean;
  nextCursor: string | null;
  serverTime: string;
}

export interface UnreadCountsResponse {
  totalUnread: number;
  rooms: Record<string, number>;
}

export type ChatRetentionDays = 1 | 2 | 7;

export interface ChatSettings {
  id: string;
  autoDeleteEnabled: boolean;
  retentionDays: ChatRetentionDays;
  updatedBy: string | null;
  updatedByName: string | null;
  updatedAt: string;
}

export interface BulkDeletePreview {
  departmentId: string;
  departmentName: string;
  roomId: string | null;
  startDate: string;
  endDate: string;
  matchingMessageCount: number;
}

export interface BulkDeleteResult {
  auditId: string;
  departmentId: string;
  departmentName: string;
  roomId: string;
  startDate: string;
  endDate: string;
  deletedMessageCount: number;
  deletedAt: string;
}

export interface ChatDeletionAudit {
  id: string;
  roomId: string;
  departmentId: string;
  departmentName: string;
  departmentColor: string;
  startDate: string;
  endDate: string;
  deletedMessageCount: number;
  deletedAt: string;
  adminUserId: string;
  adminName: string;
  adminUsername: string;
}
