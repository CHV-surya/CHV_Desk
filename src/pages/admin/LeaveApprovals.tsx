import React, { useState, useEffect, useCallback } from 'react';
import {
  CalendarCheck2,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RefreshCw,
  Check,
  X,
  ClipboardList,
  Trash2,
} from 'lucide-react';
import { LeaveRequest, LeaveStatus } from '../../types';
import {
  fetchAllLeaves,
  decideLeaveRequest,
  deleteLeaveRequest,
  getLeaveDayCount,
  formatLeaveTimestampIST,
  LEAVES_UPDATED_EVENT,
} from '../../lib/leaves';
import { StatCard } from '../../components/dashboard/StatCard';
import { Badge } from '../../components/common/Badge';
import { Avatar } from '../../components/common/Avatar';
import { Button } from '../../components/common/Button';

type FilterStatus = 'all' | LeaveStatus;

const STATUS_BADGE_MAP: Record<LeaveStatus, { variant: 'warning' | 'success' | 'danger'; label: string }> = {
  pending: { variant: 'warning', label: 'Pending' },
  approved: { variant: 'success', label: 'Approved' },
  rejected: { variant: 'danger', label: 'Rejected' },
};

export const LeaveApprovals: React.FC = () => {
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadLeaves = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) setIsLoading(true);
      const data = await fetchAllLeaves();
      setLeaves(data || []);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to load leave requests.',
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLeaves(true);

    const handleUpdated = () => {
      loadLeaves(false);
    };
    window.addEventListener(LEAVES_UPDATED_EVENT, handleUpdated);
    return () => window.removeEventListener(LEAVES_UPDATED_EVENT, handleUpdated);
  }, [loadLeaves]);

  const handleDecision = async (leaveId: string, decision: 'approved' | 'rejected') => {
    if (processingId) return;
    setProcessingId(leaveId);
    setFeedback(null);

    try {
      const updated = await decideLeaveRequest(leaveId, decision);
      setLeaves((prev) => {
        const next = prev.map((item) => (item.id === leaveId ? updated : item));
        // Keep pending requests ordered first, then newest createdAt
        return next.sort((a, b) => {
          const aPending = a.status === 'pending' ? 0 : 1;
          const bPending = b.status === 'pending' ? 0 : 1;
          if (aPending !== bPending) return aPending - bPending;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });
      });

      setFeedback({
        type: 'success',
        message:
          decision === 'approved'
            ? `Approved leave request for ${updated.employeeName}.`
            : `Rejected leave request for ${updated.employeeName}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Unable to process leave decision.',
      });
      loadLeaves(false);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteRow = async (req: LeaveRequest) => {
    if (processingId) return;
    setProcessingId(req.id);
    setFeedback(null);

    try {
      await deleteLeaveRequest(req.id);
      setLeaves((prev) => prev.filter((item) => item.id !== req.id));
      setConfirmDeleteId(null);
      setFeedback({
        type: 'success',
        message: `Deleted leave request for ${req.employeeName}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Unable to delete leave request.',
      });
    } finally {
      setProcessingId(null);
    }
  };

  const pendingCount = leaves.filter((l) => l.status === 'pending').length;
  const approvedCount = leaves.filter((l) => l.status === 'approved').length;
  const rejectedCount = leaves.filter((l) => l.status === 'rejected').length;

  const filteredLeaves =
    statusFilter === 'all' ? leaves : leaves.filter((l) => l.status === statusFilter);

  const filterTabs: { key: FilterStatus; label: string; count: number }[] = [
    { key: 'all', label: 'All Requests', count: leaves.length },
    { key: 'pending', label: 'Pending', count: pendingCount },
    { key: 'approved', label: 'Approved', count: approvedCount },
    { key: 'rejected', label: 'Rejected', count: rejectedCount },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200/80">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
              <CalendarCheck2 className="w-7 h-7 text-blue-600" />
              Leave Approvals
            </h1>
            {pendingCount > 0 && (
              <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                {pendingCount} Pending
              </span>
            )}
          </div>
          <p className="text-sm sm:text-base text-slate-500 font-medium mt-1">
            Review employee and manager leave requests and record approval decisions
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => loadLeaves(true)}
          icon={<RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />}
        >
          Refresh
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          title="Pending Review"
          value={pendingCount}
          icon={Clock}
          color="orange"
          subtitle="Awaiting decision"
        />
        <StatCard
          title="Approved"
          value={approvedCount}
          icon={CheckCircle2}
          color="green"
          subtitle="Approved leave records"
        />
        <StatCard
          title="Rejected"
          value={rejectedCount}
          icon={XCircle}
          color="red"
          subtitle="Declined requests"
        />
        <StatCard
          title="Total Requests"
          value={leaves.length}
          icon={ClipboardList}
          color="slate"
          subtitle="All submitted history"
        />
      </div>

      {/* Status Filter Bar */}
      <div className="glass-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {filterTabs.map((tab) => {
            const isActive = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/80'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono ${
                    isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <span className="text-xs text-slate-400 font-medium px-2">
          Pending requests are prioritized at the top
        </span>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="alert"
          className={`p-3.5 rounded-xl text-sm flex items-center gap-2.5 font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Leave Requests Table */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200/70 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3.5 px-4 font-bold">Employee</th>
                <th className="py-3.5 px-3.5 font-bold">Department</th>
                <th className="py-3.5 px-3.5 font-bold">From Date</th>
                <th className="py-3.5 px-3.5 font-bold">To Date</th>
                <th className="py-3.5 px-4 font-bold">Note</th>
                <th className="py-3.5 px-3.5 font-bold">Requested On</th>
                <th className="py-3.5 px-3.5 font-bold">Status</th>
                <th className="py-3.5 px-4 text-right font-bold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/90">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400 text-sm">
                    <span className="inline-flex items-center gap-2">
                      <Clock className="w-4 h-4 animate-spin" />
                      Loading leave requests...
                    </span>
                  </td>
                </tr>
              ) : filteredLeaves.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400 text-sm">
                    No leave requests found for this filter.
                  </td>
                </tr>
              ) : (
                filteredLeaves.map((req) => {
                  const badge = STATUS_BADGE_MAP[req.status];
                  const isPending = req.status === 'pending';
                  const isRowProcessing = processingId === req.id;
                  const days = getLeaveDayCount(req.startDate, req.endDate);

                  return (
                    <tr
                      key={req.id}
                      className={`transition-colors ${
                        isPending
                          ? 'bg-amber-50/35 hover:bg-amber-50/70'
                          : 'hover:bg-blue-50/30'
                      }`}
                    >
                      {/* Employee */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar
                            name={req.employeeName}
                            size="sm"
                            className="w-8 h-8 border border-slate-200 flex-shrink-0 shadow-sm"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 text-sm truncate">
                              {req.employeeName}
                            </div>
                            <div className="text-xs text-slate-400 font-mono">
                              @{req.employeeUsername}
                              {req.employeeRole === 'manager' && (
                                <span className="ml-1.5 font-sans text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  Manager
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Department */}
                      <td className="py-3.5 px-3.5">
                        <div className="flex flex-wrap gap-1">
                          {req.departmentNames.length > 0 ? (
                            req.departmentNames.map((dept) => (
                              <span
                                key={dept}
                                className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 shadow-sm"
                              >
                                {dept}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-slate-400 italic">Unassigned</span>
                          )}
                        </div>
                      </td>

                      {/* From Date */}
                      <td className="py-3.5 px-3.5 font-mono text-xs sm:text-[13px] font-semibold text-slate-800 whitespace-nowrap">
                        {req.startDate}
                      </td>

                      {/* To Date */}
                      <td className="py-3.5 px-3.5 font-mono text-xs sm:text-[13px] font-semibold text-slate-800 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{req.endDate}</span>
                          {days > 0 && (
                            <span className="text-[11px] font-sans font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                              {days}d
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Note */}
                      <td className="py-3.5 px-4 text-xs sm:text-[13px] text-slate-700 font-medium max-w-xs">
                        <p className="whitespace-pre-wrap break-words">{req.note}</p>
                      </td>

                      {/* Requested On */}
                      <td className="py-3.5 px-3.5 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {formatLeaveTimestampIST(req.createdAt)}
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-3.5 whitespace-nowrap">
                        <Badge variant={badge.variant} dot size="md">
                          {badge.label}
                        </Badge>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {isPending ? (
                            <>
                              <button
                                type="button"
                                disabled={Boolean(processingId)}
                                onClick={() => handleDecision(req.id, 'approved')}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                {isRowProcessing ? '...' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(processingId)}
                                onClick={() => handleDecision(req.id, 'rejected')}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors disabled:opacity-50"
                              >
                                <X className="w-3.5 h-3.5" />
                                {isRowProcessing ? '...' : 'Reject'}
                              </button>
                            </>
                          ) : (
                            <span className="text-xs font-mono text-slate-400">
                              {req.decisionAt
                                ? `Decided ${formatLeaveTimestampIST(req.decisionAt)}`
                                : 'Processed'}
                            </span>
                          )}

                          {confirmDeleteId === req.id ? (
                            <div className="inline-flex items-center gap-1 ml-1">
                              <button
                                type="button"
                                disabled={Boolean(processingId)}
                                onClick={() => handleDeleteRow(req)}
                                className="px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                              >
                                {isRowProcessing ? '...' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(processingId)}
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(processingId)}
                              onClick={() => setConfirmDeleteId(req.id)}
                              title="Delete leave request"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors disabled:opacity-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
