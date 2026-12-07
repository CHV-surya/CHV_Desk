import { api } from './api';
import {
  ChatRoom,
  ChatMessage,
  ChatMessagesResponse,
  UnreadCountsResponse,
  ChatSettings,
  ChatRetentionDays,
  BulkDeletePreview,
  BulkDeleteResult,
  ChatDeletionAudit,
} from '../types/chat';

export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export const chatApi = {
  getRooms: async (): Promise<ChatRoom[]> => {
    const res = await api.get<{ rooms: ChatRoom[] }>('/chat/rooms');
    return res.rooms || [];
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

  deleteMessage: async (messageId: string): Promise<{ id: string; roomId: string; deletedAt: string }> => {
    return api.delete<{ id: string; roomId: string; deletedAt: string }>(
      `/chat/messages/${messageId}`
    );
  },

  markRoomAsRead: async (roomId: string): Promise<{ roomId: string; lastReadAt: string }> => {
    return api.post<{ roomId: string; lastReadAt: string }>(`/chat/rooms/${roomId}/read`);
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
