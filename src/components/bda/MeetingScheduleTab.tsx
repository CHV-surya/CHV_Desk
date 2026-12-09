import React, { useState, useEffect, useCallback } from 'react';
import {
  Calendar,
  Clock,
  Search,
  Plus,
  Phone,
  Eye,
  Trash2,
  X,
  Repeat,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  User,
  FileText,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import type {
  BdaMeeting,
  BdaCustomer,
  CreateMeetingsResponse,
} from '../../types/bda';
import { ScheduleMeetingModal } from './ScheduleMeetingModal';

interface MeetingScheduleTabProps {
  isAdminMeetingOnly: boolean;
  isBdaManager: boolean;
  canCreateMeetings?: boolean;
  canManageMeetings?: boolean;
  linkableCustomers?: BdaCustomer[];
  onNotify: (type: 'success' | 'error', message: string) => void;
}

function formatTime12h(hhmm: string): string {
  const parts = hhmm.split(':').map(Number);
  if (parts.length < 2 || isNaN(parts[0]) || isNaN(parts[1])) return hhmm;
  const h = parts[0];
  const m = String(parts[1]).padStart(2, '0');
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${m} ${suffix} IST`;
}

function getTodayIST(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const MeetingScheduleTab: React.FC<MeetingScheduleTabProps> = ({
  isAdminMeetingOnly,
  isBdaManager,
  canCreateMeetings = true,
  canManageMeetings,
  linkableCustomers = [],
  onNotify,
}) => {
  const { currentUser } = useAuth();
  const todayIST = getTodayIST();

  const [meetings, setMeetings] = useState<BdaMeeting[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [modeFilter, setModeFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    totalCount: 0,
    totalPages: 1,
  });

  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [viewingMeeting, setViewingMeeting] = useState<BdaMeeting | null>(null);
  const [deletingMeetingId, setDeletingMeetingId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [startDate, endDate, modeFilter]);

  const fetchMeetings = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get<{ items: BdaMeeting[]; pagination: any }>('/bda/meetings', {
        search: debouncedSearch,
        startDate,
        endDate,
        scheduleMode: modeFilter,
        page,
        limit: 50,
      });
      setMeetings(res.items || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to load shared meeting schedule');
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, startDate, endDate, modeFilter, page, onNotify]);

  useEffect(() => {
    fetchMeetings();
  }, [fetchMeetings]);

  const handleScheduleSuccess = (res: CreateMeetingsResponse) => {
    const skippedNote =
      res.skippedDuplicateCount > 0
        ? ` (${res.skippedDuplicateCount} duplicate date(s) skipped)`
        : '';
    onNotify(
      'success',
      `Scheduled ${res.createdCount} meeting${res.createdCount === 1 ? '' : 's'}${skippedNote}.`
    );
    fetchMeetings();
  };

  const handleDeleteMeeting = async (meeting: BdaMeeting) => {
    if (!window.confirm(`Delete meeting "${meeting.meetingTitle}" on ${meeting.meetingDate}?`)) {
      return;
    }
    setDeletingMeetingId(meeting.id);
    try {
      await api.delete(`/bda/meetings/${meeting.id}`);
      onNotify('success', 'Meeting removed from schedule');
      if (viewingMeeting?.id === meeting.id) setViewingMeeting(null);
      fetchMeetings();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to delete meeting');
    } finally {
      setDeletingMeetingId(null);
    }
  };

  const todayCount = meetings.filter((m) => m.meetingDate === todayIST).length;
  const upcomingCount = meetings.filter((m) => m.meetingDate >= todayIST).length;

  const getModeBadge = (mode: string) => {
    if (mode === 'recurring') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
          <Repeat className="w-2.5 h-2.5" /> Recurring
        </span>
      );
    }
    if (mode === 'multiple_dates') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
          <CalendarDays className="w-2.5 h-2.5" /> Multi-Date
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
        <Calendar className="w-2.5 h-2.5" /> One-time
      </span>
    );
  };

  const canDeleteMeeting = (m: BdaMeeting) => {
    if (m.createdBy === currentUser?.id) return true;
    if (canManageMeetings !== undefined) return canManageMeetings;
    if (isBdaManager) return true;
    return false;
  };

  const hasFilters = Boolean(search || startDate || endDate || modeFilter !== 'all');

  return (
    <div className="space-y-5">
      {/* Compact Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-4 rounded-xl bg-white border border-blue-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Total Meetings
            </span>
            <p className="text-2xl font-bold text-[#0F172A] mt-1">{pagination.totalCount}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600">
            <Calendar className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-amber-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Today ({todayIST})
            </span>
            <p className="text-2xl font-bold text-[#0F172A] mt-1">{todayCount}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-emerald-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Upcoming (This View)
            </span>
            <p className="text-2xl font-bold text-[#0F172A] mt-1">{upcomingCount}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
            <CalendarDays className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client, phone, title, notes, creator..."
              className="w-full pl-10 pr-8 py-2 text-sm bg-white border border-[#E2E8F0] rounded-xl text-[#0F172A] placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            title="From Date"
            className="px-3 py-2 text-xs font-medium bg-white border border-[#E2E8F0] rounded-xl text-[#0F172A]"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            title="To Date"
            className="px-3 py-2 text-xs font-medium bg-white border border-[#E2E8F0] rounded-xl text-[#0F172A]"
          />
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium bg-white border border-[#E2E8F0] rounded-xl text-[#0F172A]"
          >
            <option value="all">All Modes</option>
            <option value="one_time">One-time</option>
            <option value="multiple_dates">Multiple Dates</option>
            <option value="recurring">Recurring</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStartDate('');
                setEndDate('');
                setModeFilter('all');
              }}
              className="px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg"
            >
              Reset
            </button>
          )}
        </div>

        {canCreateMeetings && (
          <button
            type="button"
            onClick={() => setIsScheduleModalOpen(true)}
            className="flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-md hover:shadow-lg transition-all shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Schedule Meeting</span>
          </button>
        )}
      </div>

      {/* Shared Meetings Table (Matching WorkTrack Navy Header) */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#0F2A4A] text-white">
                <th className="py-3 px-4 font-semibold uppercase tracking-wider text-[11px]">
                  Client Name
                </th>
                <th className="py-3 px-4 font-semibold uppercase tracking-wider text-[11px]">
                  Meeting Title
                </th>
                <th className="py-3 px-4 font-semibold uppercase tracking-wider text-[11px]">
                  Date (IST)
                </th>
                <th className="py-3 px-4 font-semibold uppercase tracking-wider text-[11px]">
                  Time
                </th>
                <th className="py-3 px-4 font-semibold uppercase tracking-wider text-[11px]">
                  Notes
                </th>
                <th className="py-3 px-4 font-semibold uppercase tracking-wider text-[11px]">
                  Created By
                </th>
                <th className="py-3 px-4 font-semibold uppercase tracking-wider text-[11px] text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-6 h-6 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin" />
                      <span>Loading shared meeting schedule...</span>
                    </div>
                  </td>
                </tr>
              ) : meetings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-14 text-center">
                    <div className="flex flex-col items-center max-w-sm mx-auto">
                      <div className="p-3 bg-blue-50 text-[#2563EB] rounded-2xl mb-3">
                        <Calendar className="w-7 h-7" />
                      </div>
                      <h3 className="font-bold text-[#0F172A] text-base">
                        No Scheduled Meetings Found
                      </h3>
                      <p className="text-xs text-[#64748B] mt-1 mb-4">
                        Schedule a one-time, multi-date, or recurring BDA client meeting to share it with the department.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsScheduleModalOpen(true)}
                        className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl"
                      >
                        <Plus className="w-4 h-4" />
                        Schedule First Meeting
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                meetings.map((m, idx) => (
                  <tr
                    key={m.id}
                    className={`transition-colors hover:bg-blue-50/50 ${
                      idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div
                        className="font-bold text-[#0F172A] hover:text-[#2563EB] cursor-pointer"
                        onClick={() => setViewingMeeting(m)}
                      >
                        {m.clientName}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] font-mono text-[#64748B] mt-0.5">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{m.clientPhone}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#0F172A]">{m.meetingTitle}</div>
                      <div className="mt-1">{getModeBadge(m.scheduleMode)}</div>
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          m.meetingDate === todayIST
                            ? 'text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200'
                            : 'text-[#0F172A]'
                        }`}
                      >
                        {m.meetingDate}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap text-[#0F172A] font-semibold">
                      {formatTime12h(m.meetingTime)}
                    </td>
                    <td className="py-3 px-4 max-w-[220px]">
                      <div className="text-[#64748B] truncate" title={m.notes || ''}>
                        {m.notes || <span className="italic text-slate-400">No notes</span>}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-semibold text-[#0F172A]">{m.creatorName}</div>
                      <div className="text-[10px] uppercase font-bold text-[#64748B]">
                        {m.creatorRole}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setViewingMeeting(m)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-[#2563EB] hover:bg-blue-50"
                          title="View meeting details"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canDeleteMeeting(m) && (
                          <button
                            type="button"
                            disabled={deletingMeetingId === m.id}
                            onClick={() => handleDeleteMeeting(m)}
                            className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                            title="Delete meeting"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-[#E2E8F0] bg-slate-50/70 text-xs text-[#64748B]">
          <div>
            Showing <strong className="text-[#0F172A]">{meetings.length}</strong> of{' '}
            <strong className="text-[#0F172A]">{pagination.totalCount}</strong> meetings
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 font-semibold text-[#0F172A]">
              {pagination.page} / {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Schedule Meeting Modal */}
      <ScheduleMeetingModal
        isOpen={isScheduleModalOpen}
        onClose={() => setIsScheduleModalOpen(false)}
        onSuccess={handleScheduleSuccess}
        canLinkCustomer={!isAdminMeetingOnly}
        linkableCustomers={linkableCustomers}
      />

      {/* Meeting Details Modal */}
      {viewingMeeting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-[#0F2A4A] text-white">
              <div>
                <h3 className="text-base font-bold">{viewingMeeting.meetingTitle}</h3>
                <p className="text-xs text-blue-200/80 mt-0.5">
                  Scheduled Meeting Details (Asia/Kolkata)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingMeeting(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-[#E2E8F0]">
                  <span className="text-[10px] uppercase font-bold text-slate-400">Client Name</span>
                  <div className="font-bold text-[#0F172A] text-sm mt-0.5 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#2563EB]" />
                    {viewingMeeting.clientName}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-[#E2E8F0]">
                  <span className="text-[10px] uppercase font-bold text-slate-400">Client Phone</span>
                  <div className="font-mono font-bold text-[#0F172A] text-sm mt-0.5 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-emerald-600" />
                    {viewingMeeting.clientPhone}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
                  <span className="text-[10px] uppercase font-bold text-slate-400">Meeting Date</span>
                  <div className="font-mono font-bold text-[#0F172A] text-sm mt-0.5">
                    {viewingMeeting.meetingDate}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
                  <span className="text-[10px] uppercase font-bold text-slate-400">Meeting Time</span>
                  <div className="font-mono font-bold text-[#0F172A] text-sm mt-0.5">
                    {formatTime12h(viewingMeeting.meetingTime)}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
                <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                  <FileText className="w-3 h-3" /> Notes / Agenda
                </span>
                <p className="text-xs text-[#0F172A] mt-1 whitespace-pre-line leading-relaxed">
                  {viewingMeeting.notes || 'No notes provided.'}
                </p>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-[#E2E8F0] text-[11px] text-[#64748B]">
                <div>
                  Created by <strong className="text-[#0F172A]">{viewingMeeting.creatorName}</strong> ({viewingMeeting.creatorRole})
                </div>
                <div>{getModeBadge(viewingMeeting.scheduleMode)}</div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-6 py-3 border-t border-[#E2E8F0] bg-slate-50">
              <button
                type="button"
                onClick={() => setViewingMeeting(null)}
                className="px-4 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-200 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
