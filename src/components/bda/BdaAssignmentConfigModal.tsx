import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Upload,
  Users,
  Save,
  CheckCircle2,
  AlertCircle,
  History,
  FileSpreadsheet,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { api } from '../../lib/api';
import type {
  BdaConfigResponse,
  BdaTeamMemberConfig,
  BdaUploadBatch,
} from '../../types/bda';

interface BdaAssignmentConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigUpdated: () => void;
  onOpenAccessModal?: () => void;
}

export const BdaAssignmentConfigModal: React.FC<BdaAssignmentConfigModalProps> = ({
  isOpen,
  onClose,
  onConfigUpdated,
  onOpenAccessModal,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'config' | 'batches'>('config');
  const [members, setMembers] = useState<BdaTeamMemberConfig[]>([]);
  const [batches, setBatches] = useState<BdaUploadBatch[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setFeedback(null);
    try {
      const [cfgRes, batchRes] = await Promise.all([
        api.get<BdaConfigResponse>('/bda/config'),
        api.get<{ batches: BdaUploadBatch[] }>('/bda/batches?limit=20'),
      ]);
      setMembers(cfgRes.members || []);
      setBatches(batchRes.batches || []);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to load BDA configuration' });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen, loadData]);

  if (!isOpen) return null;

  const activeRotationList = members
    .filter((m) => m.isInRotation)
    .sort((a, b) => a.rotationOrder - b.rotationOrder);

  const toggleInRotation = (userId: string) => {
    setMembers((prev) => {
      const maxOrder = prev
        .filter((m) => m.isInRotation)
        .reduce((max, m) => Math.max(max, m.rotationOrder), 0);

      return prev.map((m) => {
        if (m.userId !== userId) return m;
        const nextInRotation = !m.isInRotation;
        return {
          ...m,
          isInRotation: nextInRotation,
          rotationOrder: nextInRotation ? maxOrder + 1 : 999,
        };
      });
    });
  };

  const toggleUploadPermission = (userId: string) => {
    setMembers((prev) =>
      prev.map((m) =>
        m.userId === userId ? { ...m, canUploadExcel: !m.canUploadExcel } : m
      )
    );
  };

  const moveRotationMember = (userId: string, direction: 'up' | 'down') => {
    const ordered = [...activeRotationList];
    const idx = ordered.findIndex((m) => m.userId === userId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= ordered.length) return;

    const swapped = [...ordered];
    [swapped[idx], swapped[targetIdx]] = [swapped[targetIdx], swapped[idx]];

    const newOrderMap = new Map<string, number>();
    swapped.forEach((m, i) => newOrderMap.set(m.userId, i + 1));

    setMembers((prev) =>
      prev.map((m) =>
        newOrderMap.has(m.userId)
          ? { ...m, rotationOrder: newOrderMap.get(m.userId)! }
          : m
      )
    );
  };

  const handleSave = async () => {
    setIsSaving(true);
    setFeedback(null);
    try {
      // Normalize rotation orders sequentially 1..N for active members
      const orderedActive = members
        .filter((m) => m.isInRotation)
        .sort((a, b) => a.rotationOrder - b.rotationOrder);
      const orderMap = new Map<string, number>();
      orderedActive.forEach((m, idx) => orderMap.set(m.userId, idx + 1));

      const entries = members.map((m, idx) => ({
        userId: m.userId,
        isInRotation: m.isInRotation,
        rotationOrder: m.isInRotation ? orderMap.get(m.userId)! : 100 + idx,
        canUploadExcel: m.canUploadExcel,
      }));

      const updated = await api.put<BdaConfigResponse>('/bda/config', { entries });
      setMembers(updated.members || []);
      setFeedback({
        type: 'success',
        text: 'Assignment rotation and Excel upload permissions saved.',
      });
      onConfigUpdated();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to save configuration' });
    } finally {
      setIsSaving(false);
    }
  };

  // Sample 90-lead balanced preview
  const sampleTotal = 90;
  const samplePreview = activeRotationList.map((m, idx) => {
    const base = Math.floor(sampleTotal / activeRotationList.length);
    const rem = sampleTotal % activeRotationList.length;
    return {
      ...m,
      sampleCount: base + (idx < rem ? 1 : 0),
    };
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-150">
      <div className="relative w-full max-w-3xl bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden my-6 flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-[#0F2A4A] text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-white/10 border border-white/15">
              <SlidersHorizontal className="w-5 h-5 text-blue-300" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                BDA Team, Upload Permissions &amp; Assignment Rotation
              </h2>
              <p className="text-xs text-blue-200/80">
                Configure who can upload customer Excel files and customize round-robin distribution order
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="flex items-center gap-2 px-6 pt-4 border-b border-[#E2E8F0] bg-slate-50/70 shrink-0">
          <button
            type="button"
            onClick={() => setActiveSubTab('config')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeSubTab === 'config'
                ? 'border-[#2563EB] text-[#2563EB]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Rotation &amp; Uploaders
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('batches')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeSubTab === 'batches'
                ? 'border-[#2563EB] text-[#2563EB]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Upload Batch History ({batches.length})
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {feedback && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin text-[#2563EB]" />
              <span className="text-xs">Loading BDA team configuration...</span>
            </div>
          ) : activeSubTab === 'config' ? (
            <>
              {/* Active Round-Robin Order Section */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-[#0F172A] uppercase tracking-wider">
                    1. Active Round-Robin Rotation Order ({activeRotationList.length} enabled)
                  </h3>
                  <span className="text-[11px] text-[#64748B]">
                    Use arrows to reorder distribution sequence
                  </span>
                </div>

                {activeRotationList.length === 0 ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium">
                    No employees are currently enabled in round-robin rotation. Enable at least one BDA member below.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {activeRotationList.map((m, idx) => (
                      <div
                        key={m.userId}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-blue-50/60 border border-blue-200/80"
                      >
                        <div className="flex items-center gap-3">
                          <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white text-xs font-extrabold flex items-center justify-center">
                            {idx + 1}
                          </span>
                          <div>
                            <div className="text-xs font-bold text-[#0F172A]">{m.fullName}</div>
                            <div className="text-[11px] text-[#64748B] font-mono">
                              @{m.username} &bull; {m.role}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveRotationMember(m.userId, 'up')}
                            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-[#2563EB] disabled:opacity-35"
                            title="Move Up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activeRotationList.length - 1}
                            onClick={() => moveRotationMember(m.userId, 'down')}
                            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-[#2563EB] disabled:opacity-35"
                            title="Move Down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {samplePreview.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-[#E2E8F0] text-[11px] text-[#64748B]">
                    <span className="font-bold text-[#0F172A]">Sample 90-lead distribution: </span>
                    {samplePreview.map((s, i) => (
                      <span key={s.userId}>
                        {i > 0 && ' • '}
                        <strong>{s.fullName}</strong>: {s.sampleCount}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* All Registered BDA Members Permissions Table */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-[#0F172A] uppercase tracking-wider">
                    2. Registered BDA Department Members ({members.length})
                  </h3>
                  {onOpenAccessModal && (
                    <button
                      type="button"
                      onClick={onOpenAccessModal}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-[#2563EB] hover:bg-blue-100 border border-blue-200 transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Add / Remove BDA Employees</span>
                    </button>
                  )}
                </div>
                <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#0F2A4A] text-white">
                        <th className="py-2.5 px-3.5 font-semibold">Employee</th>
                        <th className="py-2.5 px-3.5 font-semibold">Role</th>
                        <th className="py-2.5 px-3.5 font-semibold text-center">In Lead Rotation</th>
                        <th className="py-2.5 px-3.5 font-semibold text-center">Excel Upload Access</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {members.map((m) => (
                        <tr key={m.userId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3.5">
                            <div className="font-bold text-[#0F172A]">{m.fullName}</div>
                            <div className="text-[11px] text-[#64748B] font-mono">@{m.username}</div>
                          </td>
                          <td className="py-2.5 px-3.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                                m.role === 'manager'
                                  ? 'bg-purple-50 text-purple-700 border-purple-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {m.role}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-center">
                            <input
                              type="checkbox"
                              checked={m.isInRotation}
                              onChange={() => toggleInRotation(m.userId)}
                              className="w-4 h-4 rounded border-slate-300 text-[#2563EB] cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3.5 text-center">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={m.canUploadExcel}
                                onChange={() => toggleUploadPermission(m.userId)}
                                className="w-4 h-4 rounded border-slate-300 text-emerald-600 cursor-pointer"
                              />
                              <Upload className="w-3.5 h-3.5 text-slate-400" />
                            </label>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            /* Upload Batch History Tab */
            <div className="space-y-3">
              {batches.length === 0 ? (
                <div className="p-8 text-center rounded-xl bg-slate-50 border border-[#E2E8F0]">
                  <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-xs font-bold text-[#0F172A]">No Excel upload batches recorded yet</p>
                  <p className="text-[11px] text-[#64748B] mt-1">
                    Confirmed customer Excel imports and their employee distribution will appear here.
                  </p>
                </div>
              ) : (
                batches.map((b) => (
                  <div
                    key={b.id}
                    className="p-3.5 rounded-xl bg-white border border-[#E2E8F0] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                        <span className="text-xs font-bold text-[#0F172A]">{b.fileName}</span>
                      </div>
                      <span className="text-[11px] text-[#64748B]">
                        Uploaded by <strong className="text-[#0F172A]">{b.uploaderName}</strong> on{' '}
                        {new Date(b.createdAt).toLocaleString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true,
                        })}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                        Total: {b.totalRows}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                        Imported: {b.importedCount}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">
                        Duplicates Excluded: {b.exactDuplicateCount}
                      </span>
                      {b.updatedCount > 0 && (
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                          Updated: {b.updatedCount}
                        </span>
                      )}
                    </div>

                    {b.distributionSummary && b.distributionSummary.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100 text-[11px]">
                        {b.distributionSummary.map((d) => (
                          <span
                            key={d.userId}
                            className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 font-semibold"
                          >
                            {d.fullName}: {d.count}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-[#E2E8F0] bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-slate-200 rounded-xl transition-colors"
          >
            Close
          </button>
          {activeSubTab === 'config' && (
            <button
              type="button"
              disabled={isSaving || isLoading}
              onClick={handleSave}
              className="flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-md disabled:opacity-50 transition-all"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving...' : 'Save Configuration'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
