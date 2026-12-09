export type ChatSenderRole = 'admin' | 'manager' | 'employee';
export type ChatRoomType = 'department' | 'direct' | 'group';

export interface ChatLastMessagePreview {
  id: string;
  message: string;
  senderName: string;
  createdAt: string;
}

export interface ChatPeerUser {
  id: string;
  fullName: string;
  username: string;
  role: ChatSenderRole;
  isActive: boolean;
}

export interface ChatMember {
  userId: string;
  fullName: string;
  username: string;
  role: ChatSenderRole;
  memberRole: 'owner' | 'member';
  isActive: boolean;
  joinedAt: string;
}

export interface ChatRoom {
  id: string;
  roomType: ChatRoomType;
  displayName: string;
  departmentId: string | null;
  departmentName: string;
  departmentSlug: string | null;
  departmentColor: string;
  name: string | null;
  description: string | null;
  createdBy: string | null;
  isGroupOwner: boolean;
  peerUser: ChatPeerUser | null;
  isActive: boolean;
  createdAt: string;
  memberCount: number;
  unreadCount: number;
  lastMessage: ChatLastMessagePreview | null;
}

export interface AuthorizedChatUser {
  id: string;
  fullName: string;
  username: string;
  role: ChatSenderRole;
  departmentNames: string[];
}

export interface SearchChatUsersResponse {
  users: AuthorizedChatUser[];
  pagination: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
  };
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
  byType: {
    department: number;
    direct: number;
    group: number;
  };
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
