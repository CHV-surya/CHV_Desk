import React, { useState, useEffect, useCallback } from 'react';
import {
  CalendarOff,
  Trash2,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  fetchAllLeaves,
  clearAllLeaveRequests,
  LEAVES_UPDATED_EVENT,
} from '../../lib/leaves';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';

export const LeaveManagementSection: React.FC = () => {
  const [counts, setCounts] = useState({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [isClearing, setIsClearing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadCounts = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) setIsLoading(true);
      const leaves = await fetchAllLeaves();
      setCounts({
        total: leaves.length,
        pending: leaves.filter((l) => l.status === 'pending').length,
        approved: leaves.filter((l) => l.status === 'approved').length,
        rejected: leaves.filter((l) => l.status === 'rejected').length,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to load leave database statistics.',
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchAllLeaves()
      .then((leaves) => {
        if (!active) return;
        setCounts({
          total: leaves.length,
          pending: leaves.filter((l) => l.status === 'pending').length,
          approved: leaves.filter((l) => l.status === 'approved').length,
          rejected: leaves.filter((l) => l.status === 'rejected').length,
        });
      })
      .catch(() => {
        // Ignore initial error; user can refresh
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    const handleUpdated = () => {
      loadCounts(false);
    };
    window.addEventListener(LEAVES_UPDATED_EVENT, handleUpdated);
    return () => {
      active = false;
      window.removeEventListener(LEAVES_UPDATED_EVENT, handleUpdated);
    };
  }, [loadCounts]);

  const handleOpenClearModal = () => {
    setConfirmText('');
    setFeedback(null);
    setIsModalOpen(true);
  };

  const handleConfirmClearAll = async () => {
    if (confirmText.trim().toUpperCase() !== 'DELETE' || isClearing) return;
    setIsClearing(true);
    setFeedback(null);

    try {
      const result = await clearAllLeaveRequests();
      setCounts({ total: 0, pending: 0, approved: 0, rejected: 0 });
      setIsModalOpen(false);
      setConfirmText('');
      setFeedback({
        type: 'success',
        message:
          result.deletedCount === 0
            ? 'Leave requests database was already empty.'
            : `Permanently deleted ${result.deletedCount} leave request record(s) from the database.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to clear leave requests database.',
      });
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div className="glass-card rounded-2xl p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-2">
            <CalendarOff className="w-4 h-4 text-rose-600" />
            Leave Data Management
          </h2>
          <p className="text-xs sm:text-[13px] text-slate-500 mt-1 font-medium">
            Inspect stored leave request records or permanently clear the entire leave requests database
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => loadCounts(true)}
          icon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
        >
          Refresh
        </Button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="alert"
          className={`p-3.5 rounded-xl text-xs sm:text-sm flex items-center gap-2.5 font-medium ${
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

      {/* Current Leave Counts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
            Total Records
          </span>
          <span className="text-xl font-extrabold font-mono text-slate-900 mt-1 block">
            {isLoading ? '—' : counts.total}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80">
          <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider block">
            Pending
          </span>
          <span className="text-xl font-extrabold font-mono text-amber-800 mt-1 block">
            {isLoading ? '—' : counts.pending}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
          <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider block">
            Approved
          </span>
          <span className="text-xl font-extrabold font-mono text-emerald-800 mt-1 block">
            {isLoading ? '—' : counts.approved}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200/80">
          <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider block">
            Rejected
          </span>
          <span className="text-xl font-extrabold font-mono text-rose-800 mt-1 block">
            {isLoading ? '—' : counts.rejected}
          </span>
        </div>
      </div>

      {/* Clear All Leave Data Danger Box */}
      <div className="p-4 sm:p-5 rounded-xl bg-rose-50/60 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-bold text-rose-900">
              Clear All Leave Requests Database
            </h3>
            <p className="text-xs text-rose-700 font-medium mt-0.5 leading-relaxed">
              Permanently deletes all pending, approved, and rejected leave requests from{' '}
              <code className="font-mono bg-rose-100 px-1 py-0.5 rounded">leave_requests</code>.
              Employees, attendance logs, projects, and all other modules remain completely untouched.
            </p>
          </div>
        </div>

        <Button
          variant="danger"
          size="md"
          disabled={isLoading || counts.total === 0}
          onClick={handleOpenClearModal}
          icon={<Trash2 className="w-4 h-4" />}
          className="flex-shrink-0 self-start sm:self-center"
        >
          Clear All Leave Data
        </Button>
      </div>

      {/* Confirmation Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          if (!isClearing) {
            setIsModalOpen(false);
            setConfirmText('');
          }
        }}
        title="Confirm Clear All Leave Data"
        subtitle="This action permanently deletes every record in the leave requests database"
        maxWidth="sm"
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1.5">
            <p className="font-bold text-sm text-rose-900 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-600" />
              Irreversible Action
            </p>
            <p>
              You are about to permanently delete{' '}
              <strong>
                {counts.total} leave {counts.total === 1 ? 'record' : 'records'}
              </strong>{' '}
              ({counts.pending} pending, {counts.approved} approved, {counts.rejected} rejected).
            </p>
            <p>This cannot be undone.</p>
          </div>

          <div>
            <label
              htmlFor="confirm-clear-leaves"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Type <span className="font-mono text-rose-600">DELETE</span> to confirm
            </label>
            <input
              id="confirm-clear-leaves"
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              autoComplete="off"
              className="w-full px-3.5 py-2 text-sm font-mono font-bold border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={isClearing}
              onClick={() => {
                setIsModalOpen(false);
                setConfirmText('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="md"
              disabled={confirmText.trim().toUpperCase() !== 'DELETE' || isClearing}
              isLoading={isClearing}
              onClick={handleConfirmClearAll}
              icon={<Trash2 className="w-4 h-4" />}
            >
              Permanently Delete All
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
