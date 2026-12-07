import React, { useState, useEffect, useCallback } from 'react';
import {
  MessageSquare,
  Clock,
  Trash2,
  History,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Search,
  RefreshCw,
  Save,
  ShieldAlert,
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { chatApi } from '../../lib/chatApi';
import {
  ChatSettings,
  ChatRetentionDays,
  BulkDeletePreview,
  ChatDeletionAudit,
} from '../../types/chat';

function formatISTDateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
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

function getTodayISTInputDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const ChatManagementSection: React.FC = () => {
  const { departments } = useData();

  // Retention Settings State
  const [savedSettings, setSavedSettings] = useState<ChatSettings | null>(null);
  const [autoDeleteEnabled, setAutoDeleteEnabled] = useState<boolean>(false);
  const [retentionDays, setRetentionDays] = useState<ChatRetentionDays>(7);
  const [isLoadingSettings, setIsLoadingSettings] = useState<boolean>(true);
  const [isSavingSettings, setIsSavingSettings] = useState<boolean>(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Manual Bulk Deletion State
  const todayIST = getTodayISTInputDate();
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(todayIST);
  const [endDate, setEndDate] = useState<string>(todayIST);
  const [previewResult, setPreviewResult] = useState<BulkDeletePreview | null>(null);
  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState<boolean>(false);
  const [isDeletingBulk, setIsDeletingBulk] = useState<boolean>(false);
  const [bulkFeedback, setBulkFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Deletion History State
  const [deletionHistory, setDeletionHistory] = useState<ChatDeletionAudit[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Auto-select first department when departments load
  useEffect(() => {
    if (!selectedDepartmentId && departments.length > 0) {
      setSelectedDepartmentId(departments[0].id);
    }
  }, [departments, selectedDepartmentId]);

  // Clear stale preview whenever filter criteria change
  useEffect(() => {
    setPreviewResult(null);
  }, [selectedDepartmentId, startDate, endDate]);

  const loadSettings = useCallback(async () => {
    setIsLoadingSettings(true);
    try {
      const data = await chatApi.getAdminSettings();
      setSavedSettings(data);
      setAutoDeleteEnabled(data.autoDeleteEnabled);
      setRetentionDays(data.retentionDays);
    } catch (err: any) {
      setSettingsFeedback({
        type: 'error',
        text: err?.message || 'Failed to load chat retention settings.',
      });
    } finally {
      setIsLoadingSettings(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    setHistoryError(null);
    try {
      const history = await chatApi.getDeletionHistory(50);
      setDeletionHistory(history);
    } catch (err: any) {
      setHistoryError(err?.message || 'Failed to load deletion history.');
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
    loadHistory();
  }, [loadSettings, loadHistory]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    setSettingsFeedback(null);

    try {
      const updated = await chatApi.updateAdminSettings({
        autoDeleteEnabled,
        retentionDays,
      });
      setSavedSettings(updated);
      setAutoDeleteEnabled(updated.autoDeleteEnabled);
      setRetentionDays(updated.retentionDays);
      setSettingsFeedback({
        type: 'success',
        text: updated.autoDeleteEnabled
          ? `Automatic chat cleanup enabled (${updated.retentionDays} day${updated.retentionDays === 1 ? '' : 's'} retention in Asia/Kolkata).`
          : 'Automatic chat cleanup disabled. Messages will be retained until manually deleted.',
      });
    } catch (err: any) {
      setSettingsFeedback({
        type: 'error',
        text: err?.message || 'Failed to update chat retention settings.',
      });
    } finally {
      setIsSavingSettings(false);
    }
  };

  const validateBulkInputs = (): string | null => {
    if (!selectedDepartmentId) return 'Please select a department.';
    if (!startDate || !endDate) return 'Please select both start and end dates.';
    if (startDate > endDate) return 'End date must be on or after the start date.';
    return null;
  };

  const handlePreviewCount = async (): Promise<BulkDeletePreview | null> => {
    const validationError = validateBulkInputs();
    if (validationError) {
      setBulkFeedback({ type: 'error', text: validationError });
      return null;
    }

    setIsPreviewing(true);
    setBulkFeedback(null);

    try {
      const preview = await chatApi.previewBulkDelete({
        departmentId: selectedDepartmentId,
        startDate,
        endDate,
      });
      setPreviewResult(preview);
      return preview;
    } catch (err: any) {
      setBulkFeedback({
        type: 'error',
        text: err?.message || 'Failed to preview matching messages.',
      });
      return null;
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleOpenDeleteConfirm = async () => {
    let preview = previewResult;
    if (
      !preview ||
      preview.departmentId !== selectedDepartmentId ||
      preview.startDate !== startDate ||
      preview.endDate !== endDate
    ) {
      preview = await handlePreviewCount();
    }
    if (!preview) return;
    setIsConfirmModalOpen(true);
  };

  const handleConfirmBulkDelete = async () => {
    if (!previewResult) return;
    setIsDeletingBulk(true);
    setBulkFeedback(null);

    try {
      const result = await chatApi.executeBulkDelete({
        departmentId: previewResult.departmentId,
        startDate: previewResult.startDate,
        endDate: previewResult.endDate,
      });

      setIsConfirmModalOpen(false);
      setPreviewResult(null);
      setBulkFeedback({
        type: 'success',
        text: `Deleted ${result.deletedMessageCount} message${result.deletedMessageCount === 1 ? '' : 's'} from ${result.departmentName} (${result.startDate} to ${result.endDate}). Audit record saved.`,
      });

      await loadHistory();
    } catch (err: any) {
      setIsConfirmModalOpen(false);
      setBulkFeedback({
        type: 'error',
        text: err?.message || 'Failed to delete messages. No changes were applied.',
      });
    } finally {
      setIsDeletingBulk(false);
    }
  };

  return (
    <div className="glass-card rounded-2xl p-6 space-y-6">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-blue-600" />
            Chat Management & Message Retention
          </h2>
          <p className="text-xs sm:text-[13px] text-slate-500 mt-1 font-medium">
            Configure automatic department chat cleanup, manually purge messages by date range, and review deletion audits
          </p>
        </div>

        {savedSettings && (
          <Badge variant={savedSettings.autoDeleteEnabled ? 'blue' : 'neutral'} dot size="md">
            {savedSettings.autoDeleteEnabled
              ? `Auto-Delete: ${savedSettings.retentionDays}d`
              : 'Auto-Delete Disabled'}
          </Badge>
        )}
      </div>

      {/* ─── 1. AUTOMATIC RETENTION CONTROLS ─── */}
      <div className="p-5 rounded-2xl bg-slate-50/70 border border-slate-200/80 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide">
              Automatic Message Retention
            </h3>
          </div>
          <span className="text-[11px] font-mono font-semibold text-slate-500 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
            Timezone: Asia/Kolkata (IST) • Vercel Cron
          </span>
        </div>

        {/* Current Configuration Display */}
        {isLoadingSettings ? (
          <div className="h-14 rounded-xl bg-slate-200/60 animate-pulse" />
        ) : (
          savedSettings && (
            <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Current Active Policy
                </span>
                <p className="text-slate-800 font-semibold text-sm">
                  {savedSettings.autoDeleteEnabled
                    ? `Enabled — Automatically deletes chat messages older than ${savedSettings.retentionDays} day${savedSettings.retentionDays === 1 ? '' : 's'}.`
                    : `Disabled — Chat messages are kept indefinitely (configured fallback: ${savedSettings.retentionDays} day${savedSettings.retentionDays === 1 ? '' : 's'}).`}
                </p>
              </div>
              <div className="text-[11px] text-slate-500 sm:text-right shrink-0">
                <div>Last updated: {formatISTDateTime(savedSettings.updatedAt)}</div>
                {savedSettings.updatedByName && (
                  <div className="font-semibold text-slate-700">
                    By: {savedSettings.updatedByName}
                  </div>
                )}
              </div>
            </div>
          )
        )}

        {settingsFeedback && (
          <div
            className={`p-3 rounded-xl text-xs sm:text-[13px] flex items-center gap-2 ${
              settingsFeedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
          >
            {settingsFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-semibold">{settingsFeedback.text}</span>
          </div>
        )}

        <form
          onSubmit={handleSaveSettings}
          className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
        >
          {/* Toggle Switch */}
          <div className="md:col-span-5">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Automatic Deletion
            </label>
            <button
              type="button"
              role="switch"
              aria-checked={autoDeleteEnabled}
              onClick={() => setAutoDeleteEnabled((prev) => !prev)}
              className={`w-full flex items-center justify-between px-4 py-2.5 rounded-xl border transition-all text-sm font-semibold ${
                autoDeleteEnabled
                  ? 'bg-blue-50 border-blue-300 text-blue-900'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{autoDeleteEnabled ? 'Enabled' : 'Disabled'}</span>
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  autoDeleteEnabled ? 'bg-blue-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className="inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform"
                  style={{
                    transform: autoDeleteEnabled ? 'translateX(18px)' : 'translateX(3px)',
                  }}
                />
              </span>
            </button>
          </div>

          {/* Retention Dropdown */}
          <div className="md:col-span-4">
            <label
              htmlFor="chat-retention-days"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Retention Period
            </label>
            <select
              id="chat-retention-days"
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value) as ChatRetentionDays)}
              className="w-full px-3.5 py-2.5 text-sm font-semibold bg-white border border-slate-200 rounded-xl text-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            >
              <option value={1}>1 day</option>
              <option value={2}>2 days</option>
              <option value={7}>7 days</option>
            </select>
          </div>

          {/* Save Settings Button */}
          <div className="md:col-span-3">
            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={isSavingSettings}
              icon={<Save className="w-4 h-4" />}
              className="w-full"
            >
              Save Settings
            </Button>
          </div>
        </form>

        <p className="text-[11px] text-slate-500 font-medium">
          Automatic cleanup deletes only expired chat messages. Departments, chat rooms, projects, user accounts, and monthly activity cleanup remain untouched.
        </p>
      </div>

      {/* ─── 2. MANUAL BULK MESSAGE DELETION ─── */}
      <div className="p-5 rounded-2xl bg-rose-50/35 border border-rose-200/80 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-rose-900 uppercase tracking-wide flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600" />
              Manual Message Deletion by Date Range
            </h3>
            <p className="text-xs text-slate-600 mt-0.5 font-medium">
              Permanently delete chat messages for a specific department and date range (Asia/Kolkata). Chat rooms, departments, and users are never deleted.
            </p>
          </div>
          <Badge variant="danger" size="sm">
            Destructive Action
          </Badge>
        </div>

        {bulkFeedback && (
          <div
            className={`p-3 rounded-xl text-xs sm:text-[13px] flex items-center gap-2 ${
              bulkFeedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
          >
            {bulkFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-semibold">{bulkFeedback.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="chat-bulk-dept"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Department <span className="text-rose-500">*</span>
            </label>
            <select
              id="chat-bulk-dept"
              value={selectedDepartmentId}
              onChange={(e) => setSelectedDepartmentId(e.target.value)}
              className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-200 rounded-xl text-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            >
              {departments.length === 0 ? (
                <option value="">No departments available</option>
              ) : (
                departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                    {dept.status === 'inactive' ? ' (Inactive)' : ''}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label
              htmlFor="chat-bulk-start"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Start Date (IST) <span className="text-rose-500">*</span>
            </label>
            <input
              id="chat-bulk-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-200 rounded-xl text-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="chat-bulk-end"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              End Date (IST) <span className="text-rose-500">*</span>
            </label>
            <input
              id="chat-bulk-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-200 rounded-xl text-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            />
          </div>
        </div>

        {/* Preview Banner */}
        {previewResult && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="font-semibold">
                Preview for <strong>{previewResult.departmentName}</strong> ({previewResult.startDate} to{' '}
                {previewResult.endDate}):{' '}
                <strong className="text-rose-700">
                  {previewResult.matchingMessageCount} message
                  {previewResult.matchingMessageCount === 1 ? '' : 's'}
                </strong>{' '}
                will be permanently deleted.
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            size="md"
            isLoading={isPreviewing}
            onClick={handlePreviewCount}
            icon={<Search className="w-4 h-4" />}
          >
            Preview Matching Messages
          </Button>
          <Button
            type="button"
            variant="danger"
            size="md"
            disabled={!selectedDepartmentId || isPreviewing || isDeletingBulk}
            onClick={handleOpenDeleteConfirm}
            icon={<Trash2 className="w-4 h-4" />}
          >
            Delete Messages
          </Button>
        </div>
      </div>

      {/* ─── 3. DELETION HISTORY (AUDIT TABLE) ─── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide flex items-center gap-2">
              <History className="w-4 h-4 text-purple-600" />
              Bulk Deletion History
            </h3>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Audit trail of administrative message deletions (deleted message content is never stored)
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            isLoading={isLoadingHistory}
            onClick={loadHistory}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Refresh
          </Button>
        </div>

        {historyError ? (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {historyError}
          </div>
        ) : isLoadingHistory ? (
          <div className="h-28 rounded-xl bg-slate-100 animate-pulse" />
        ) : deletionHistory.length === 0 ? (
          <div className="p-6 rounded-xl bg-slate-50 border border-slate-200/80 text-center">
            <p className="text-xs font-bold text-slate-700">No bulk deletions recorded yet</p>
            <p className="text-[11px] text-slate-500 mt-1">
              When an administrator purges messages by date range, the audit summary will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-white">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Date Range (IST)</th>
                  <th className="py-3 px-4 text-center">Messages Deleted</th>
                  <th className="py-3 px-4">Performed By</th>
                  <th className="py-3 px-4">Deleted At (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deletionHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-bold text-slate-900">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.departmentColor || '#2563EB' }}
                        />
                        <span>{item.departmentName}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">
                      {item.startDate} → {item.endDate}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <Badge
                        variant={item.deletedMessageCount > 0 ? 'danger' : 'neutral'}
                        size="sm"
                      >
                        {item.deletedMessageCount}
                      </Badge>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800">{item.adminName}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        @{item.adminUsername}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 font-medium whitespace-nowrap">
                      {formatISTDateTime(item.deletedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirmation Dialog for Destructive Bulk Deletion */}
      <Modal
        isOpen={isConfirmModalOpen}
        onClose={() => !isDeletingBulk && setIsConfirmModalOpen(false)}
        title="Confirm Permanent Message Deletion"
        subtitle="This action cannot be undone and will be logged in the audit trail"
        maxWidth="sm"
      >
        {previewResult && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-50 border border-rose-200">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-rose-900 space-y-1.5">
                <p className="font-bold">
                  You are about to permanently delete{' '}
                  <span className="underline">
                    {previewResult.matchingMessageCount} message
                    {previewResult.matchingMessageCount === 1 ? '' : 's'}
                  </span>
                  .
                </p>
                <div className="text-xs text-rose-800 space-y-0.5">
                  <div>
                    <strong>Department:</strong> {previewResult.departmentName}
                  </div>
                  <div>
                    <strong>Date Range (IST):</strong> {previewResult.startDate} to{' '}
                    {previewResult.endDate}
                  </div>
                </div>
                <p className="text-[11px] text-rose-700 pt-1">
                  Only chat messages within this range will be removed. The department, chat room, and user records will remain intact.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="md"
                disabled={isDeletingBulk}
                onClick={() => setIsConfirmModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                size="md"
                disabled={previewResult.matchingMessageCount === 0}
                isLoading={isDeletingBulk}
                onClick={handleConfirmBulkDelete}
                icon={<Trash2 className="w-4 h-4" />}
              >
                {previewResult.matchingMessageCount === 0
                  ? 'No Messages to Delete'
                  : `Confirm Delete (${previewResult.matchingMessageCount})`}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
