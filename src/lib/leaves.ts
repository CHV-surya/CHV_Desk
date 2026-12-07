import { api } from './api';
import { LeaveRequest, LeaveStatus } from '../types';

export const LEAVES_UPDATED_EVENT = 'worktrack:leaves-updated';

export function emitLeavesUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(LEAVES_UPDATED_EVENT));
  }
}

export async function fetchMyLeaves(): Promise<LeaveRequest[]> {
  return api.get<LeaveRequest[]>('/leaves/my');
}

export async function submitLeaveRequest(payload: {
  startDate: string;
  endDate: string;
  note: string;
}): Promise<LeaveRequest> {
  const created = await api.post<LeaveRequest>('/leaves', payload);
  emitLeavesUpdated();
  return created;
}

export async function fetchAllLeaves(status?: LeaveStatus | 'all'): Promise<LeaveRequest[]> {
  const query = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  return api.get<LeaveRequest[]>(`/leaves${query}`);
}

export async function decideLeaveRequest(
  id: string,
  decision: 'approved' | 'rejected'
): Promise<LeaveRequest> {
  const updated = await api.patch<LeaveRequest>(`/leaves/${id}/decision`, { decision });
  emitLeavesUpdated();
  return updated;
}

export async function deleteLeaveRequest(id: string): Promise<{ deletedId: string }> {
  const result = await api.delete<{ deletedId: string }>(`/leaves/${id}`);
  emitLeavesUpdated();
  return result;
}

export async function clearAllLeaveRequests(): Promise<{ deletedCount: number }> {
  const result = await api.delete<{ deletedCount: number }>('/leaves');
  emitLeavesUpdated();
  return result;
}

export function formatLeaveDateRange(startDate: string, endDate: string): string {
  if (!startDate) return '';
  if (!endDate || startDate === endDate) return startDate;
  return `${startDate} to ${endDate}`;
}

export function getLeaveDayCount(startDate: string, endDate: string): number {
  if (!startDate || !endDate || endDate < startDate) return 0;
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
  return Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;
}

export function formatLeaveTimestampIST(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  });
}
