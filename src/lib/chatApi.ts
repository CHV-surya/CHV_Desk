import { api } from './api';
import {
  ChatRoom,
  ChatRoomType,
  ChatMember,
  ChatMessage,
  ChatMessagesResponse,
  UnreadCountsResponse,
  SearchChatUsersResponse,
  ChatSettings,
  ChatRetentionDays,
  BulkDeletePreview,
  BulkDeleteResult,
  ChatDeletionAudit,
} from '../types/chat';

export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export const chatApi = {
  getRooms: async (type: 'all' | ChatRoomType = 'all'): Promise<ChatRoom[]> => {
    const res = await api.get<{ rooms: ChatRoom[] }>(
      '/chat/rooms',
      type === 'all' ? undefined : { type }
    );
    return res.rooms || [];
  },

  getRoomDetails: async (
    roomId: string
  ): Promise<{ room: ChatRoom | null; members: ChatMember[] }> => {
    return api.get<{ room: ChatRoom | null; members: ChatMember[] }>(`/chat/rooms/${roomId}`);
  },

  getRoomMembers: async (roomId: string): Promise<ChatMember[]> => {
    const res = await api.get<{ members: ChatMember[] }>(`/chat/rooms/${roomId}/members`);
    return res.members || [];
  },

  searchUsers: async (params?: {
    search?: string;
    departmentId?: string;
    purpose?: 'direct' | 'group';
    page?: number;
    limit?: number;
  }): Promise<SearchChatUsersResponse> => {
    return api.get<SearchChatUsersResponse>('/chat/users', params);
  },

  createOrGetDirectRoom: async (targetUserId: string): Promise<ChatRoom> => {
    const res = await api.post<{ room: ChatRoom }>('/chat/direct', { targetUserId });
    return res.room;
  },

  createGroupRoom: async (payload: {
    name: string;
    description?: string | null;
    memberIds: string[];
  }): Promise<{ room: ChatRoom; members: ChatMember[] }> => {
    return api.post<{ room: ChatRoom; members: ChatMember[] }>('/chat/groups', payload);
  },

  updateGroupRoom: async (
    roomId: string,
    payload: { name?: string; description?: string | null }
  ): Promise<{ room: ChatRoom | null; members: ChatMember[] }> => {
    return api.patch<{ room: ChatRoom | null; members: ChatMember[] }>(
      `/chat/groups/${roomId}`,
      payload
    );
  },

  addGroupMembers: async (
    roomId: string,
    userIds: string[]
  ): Promise<{ room: ChatRoom | null; members: ChatMember[] }> => {
    return api.post<{ room: ChatRoom | null; members: ChatMember[] }>(
      `/chat/groups/${roomId}/members`,
      { userIds }
    );
  },

  removeGroupMember: async (
    roomId: string,
    userId: string
  ): Promise<{ room: ChatRoom | null; members: ChatMember[] }> => {
    return api.delete<{ room: ChatRoom | null; members: ChatMember[] }>(
      `/chat/groups/${roomId}/members/${userId}`
    );
  },

  getUnreadCounts: async (): Promise<UnreadCountsResponse> => {
    return api.get<UnreadCountsResponse>('/chat/unread-counts');
  },

  getMessages: async (
    roomId: string,
    params?: {
      limit?: number;
      before?: string;
      after?: string;
      afterId?: string;
      syncSince?: string;
    }
  ): Promise<ChatMessagesResponse> => {
    return api.get<ChatMessagesResponse>(`/chat/rooms/${roomId}/messages`, params);
  },

  sendMessage: async (roomId: string, message: string): Promise<ChatMessage> => {
    const res = await api.post<{ message: ChatMessage }>(`/chat/rooms/${roomId}/messages`, {
      message,
    });
    return res.message;
  },

  deleteMessage: async (
    messageId: string
  ): Promise<{ id: string; roomId: string; deletedAt: string }> => {
    return api.delete<{ id: string; roomId: string; deletedAt: string }>(
      `/chat/messages/${messageId}`
    );
  },

  markRoomAsRead: async (
    roomId: string
  ): Promise<{ roomId: string; lastReadMessageId: string | null; lastReadAt: string }> => {
    return api.post<{ roomId: string; lastReadMessageId: string | null; lastReadAt: string }>(
      `/chat/rooms/${roomId}/read`
    );
  },

  // Admin Chat Management
  getAdminSettings: async (): Promise<ChatSettings> => {
    const res = await api.get<{ settings: ChatSettings }>('/admin/chat/settings');
    return res.settings;
  },

  updateAdminSettings: async (payload: {
    autoDeleteEnabled: boolean;
    retentionDays: ChatRetentionDays;
  }): Promise<ChatSettings> => {
    const res = await api.patch<{ settings: ChatSettings }>('/admin/chat/settings', payload);
    return res.settings;
  },

  previewBulkDelete: async (params: {
    departmentId: string;
    startDate: string;
    endDate: string;
  }): Promise<BulkDeletePreview> => {
    return api.get<BulkDeletePreview>('/admin/chat/delete-by-date/preview', {
      department_id: params.departmentId,
      start_date: params.startDate,
      end_date: params.endDate,
    });
  },

  executeBulkDelete: async (payload: {
    departmentId: string;
    startDate: string;
    endDate: string;
  }): Promise<BulkDeleteResult> => {
    return api.post<BulkDeleteResult>('/admin/chat/delete-by-date', {
      department_id: payload.departmentId,
      start_date: payload.startDate,
      end_date: payload.endDate,
    });
  },

  getDeletionHistory: async (limit: number = 50): Promise<ChatDeletionAudit[]> => {
    const res = await api.get<{ history: ChatDeletionAudit[] }>('/admin/chat/deletion-history', {
      limit,
    });
    return res.history || [];
  },
};
