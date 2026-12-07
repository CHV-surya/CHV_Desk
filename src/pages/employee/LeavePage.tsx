import React, { useState, useEffect, useCallback } from 'react';
import {
  CalendarOff,
  Send,
  CheckCircle2,
  AlertCircle,
  Clock,
  CalendarDays,
  RefreshCw,
} from 'lucide-react';
import { LeaveRequest, LeaveStatus } from '../../types';
import {
  fetchMyLeaves,
  submitLeaveRequest,
  getLeaveDayCount,
  LEAVES_UPDATED_EVENT,
} from '../../lib/leaves';
import { getFormattedDate } from '../../lib/date';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';

const STATUS_BADGE_MAP: Record<LeaveStatus, { variant: 'warning' | 'success' | 'danger'; label: string }> = {
  pending: { variant: 'warning', label: 'Pending' },
  approved: { variant: 'success', label: 'Approved' },
  rejected: { variant: 'danger', label: 'Rejected' },
};

export const LeavePage: React.FC = () => {
  const today = getFormattedDate();

  const [startDate, setStartDate] = useState<string>(today);
  const [endDate, setEndDate] = useState<string>(today);
  const [note, setNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadMyLeaves = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) setIsLoading(true);
      setLoadError(null);
      const data = await fetchMyLeaves();
      setLeaves(data || []);
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load leave request history.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMyLeaves(true);

    const handleUpdated = () => {
      loadMyLeaves(false);
    };
    window.addEventListener(LEAVES_UPDATED_EVENT, handleUpdated);
    return () => window.removeEventListener(LEAVES_UPDATED_EVENT, handleUpdated);
  }, [loadMyLeaves]);

  const handleStartDateChange = (newStart: string) => {
    setStartDate(newStart);
    if (newStart && (!endDate || endDate < newStart)) {
      setEndDate(newStart);
    }
  };

  const dayCount = getLeaveDayCount(startDate, endDate);
  const isInvalidRange = Boolean(startDate && endDate && endDate < startDate);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!startDate || !endDate) {
      setFeedback({ type: 'error', message: 'Please select both From Date and To Date.' });
      return;
    }

    if (endDate < startDate) {
      setFeedback({ type: 'error', message: 'To Date cannot be earlier than From Date.' });
      return;
    }

    const trimmedNote = note.trim();
    if (!trimmedNote) {
      setFeedback({ type: 'error', message: 'Please enter a short note or reason for leave.' });
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await submitLeaveRequest({
        startDate,
        endDate,
        note: trimmedNote,
      });

      setLeaves((prev) => [created, ...prev]);
      setNote('');
      setStartDate(today);
      setEndDate(today);
      setFeedback({
        type: 'success',
        message: 'Leave request submitted successfully. Admin has been notified.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Unable to submit leave request. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200/80">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <CalendarOff className="w-7 h-7 text-blue-600" />
            Leave Requests
          </h1>
          <p className="text-sm sm:text-base text-slate-500 font-medium mt-1">
            Apply for single-day or multi-day leave and track your approval status
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => loadMyLeaves(true)}
          icon={<RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />}
        >
          Refresh
        </Button>
      </div>

      {/* Apply for Leave Card */}
      <div className="glass-card rounded-2xl p-6 sm:p-7">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 uppercase tracking-wide">
              Apply for Leave
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5">
              For a single day of leave, set From Date and To Date to the same date.
            </p>
          </div>
          {dayCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold flex-shrink-0">
              <CalendarDays className="w-3.5 h-3.5" />
              {dayCount === 1 ? '1 Day' : `${dayCount} Days`}
            </span>
          )}
        </div>

        {feedback && (
          <div
            role="alert"
            className={`mt-4 p-3.5 rounded-xl text-sm flex items-center gap-2.5 font-medium ${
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="leave-start-date"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5"
              >
                From Date <span className="text-rose-500">*</span>
              </label>
              <input
                id="leave-start-date"
                type="date"
                required
                value={startDate}
                onChange={(e) => handleStartDateChange(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-medium bg-slate-50 hover:bg-white focus:bg-white text-slate-900 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="leave-end-date"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5"
              >
                To Date <span className="text-rose-500">*</span>
              </label>
              <input
                id="leave-end-date"
                type="date"
                required
                min={startDate || undefined}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={`w-full px-3.5 py-2.5 text-sm font-medium bg-slate-50 hover:bg-white focus:bg-white text-slate-900 border rounded-xl focus:outline-none focus:ring-2 transition-colors ${
                  isInvalidRange
                    ? 'border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
                    : 'border-slate-200 focus:ring-blue-500/20 focus:border-blue-500'
                }`}
              />
              {isInvalidRange && (
                <p className="text-xs text-rose-600 font-semibold mt-1">
                  To Date cannot be earlier than From Date.
                </p>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="leave-note"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider"
              >
                Short Note / Reason <span className="text-rose-500">*</span>
              </label>
              <span className="text-xs text-slate-400 font-mono">{note.length}/500</span>
            </div>
            <textarea
              id="leave-note"
              required
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Briefly explain the reason for your leave request..."
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 hover:bg-white focus:bg-white text-slate-900 placeholder-slate-400 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors resize-none"
            />
          </div>

          <div className="flex items-center justify-end pt-2">
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isSubmitting || isInvalidRange}
              isLoading={isSubmitting}
              icon={<Send className="w-4 h-4" />}
              className="px-6"
            >
              Submit Request
            </Button>
          </div>
        </form>
      </div>

      {/* Leave Request History Table */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/70">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 uppercase tracking-wide">
              Leave Request History
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Your submitted leave requests and current approval status
            </p>
          </div>
          <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200">
            {leaves.length} {leaves.length === 1 ? 'Request' : 'Requests'}
          </span>
        </div>

        {loadError && (
          <div className="p-4 bg-rose-50 border-b border-rose-200 text-rose-800 text-sm flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200/70 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3.5 px-5 font-bold">From Date</th>
                <th className="py-3.5 px-5 font-bold">To Date</th>
                <th className="py-3.5 px-5 font-bold">Note</th>
                <th className="py-3.5 px-5 font-bold text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/90">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-slate-400 text-sm">
                    <span className="inline-flex items-center gap-2">
                      <Clock className="w-4 h-4 animate-spin" />
                      Loading leave requests...
                    </span>
                  </td>
                </tr>
              ) : leaves.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-slate-400 text-sm">
                    You have not submitted any leave requests yet.
                  </td>
                </tr>
              ) : (
                leaves.map((req) => {
                  const badge = STATUS_BADGE_MAP[req.status];
                  const days = getLeaveDayCount(req.startDate, req.endDate);
                  return (
                    <tr key={req.id} className="hover:bg-blue-50/30 transition-colors">
                      <td className="py-3.5 px-5 font-mono text-xs sm:text-sm font-semibold text-slate-800 whitespace-nowrap">
                        {req.startDate}
                      </td>
                      <td className="py-3.5 px-5 font-mono text-xs sm:text-sm font-semibold text-slate-800 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span>{req.endDate}</span>
                          {days > 0 && (
                            <span className="text-[11px] font-sans font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                              {days}d
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-xs sm:text-sm text-slate-700 font-medium max-w-md">
                        <p className="whitespace-pre-wrap break-words">{req.note}</p>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <Badge variant={badge.variant} dot size="md">
                          {badge.label}
                        </Badge>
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
