import React, { useState, useRef, useMemo } from 'react';
import {
  X,
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  Info,
  Users,
  Check,
  ArrowRight,
} from 'lucide-react';
import { api } from '../../lib/api';
import type {
  ExcelPreviewResponse,
  ExcelConfirmResult,
  ExcelPreviewRow,
} from '../../types/bda';

interface BdaImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const BdaImportModal: React.FC<BdaImportModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const [previewData, setPreviewData] = useState<ExcelPreviewResponse | null>(null);
  const [includedPotentialRows, setIncludedPotentialRows] = useState<Set<number>>(new Set());
  const [rowFilter, setRowFilter] = useState<
    'all' | 'unique' | 'potential_match' | 'exact_duplicate' | 'invalid' | 'sync_update'
  >('all');

  const [confirmResult, setConfirmResult] = useState<ExcelConfirmResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Compute dynamic rows ready for import & live expected round-robin distribution
  const { readyInsertRows, syncUpdateRows, liveDistribution, rowAssigneeMap } = useMemo(() => {
    if (!previewData) {
      return {
        readyInsertRows: [] as ExcelPreviewRow[],
        syncUpdateRows: [] as ExcelPreviewRow[],
        liveDistribution: [] as Array<{ userId: string; fullName: string; username: string; count: number }>,
        rowAssigneeMap: new Map<number, string>(),
      };
    }

    // Preserve exact Excel row order after excluding exact duplicates & unapproved potential matches
    const inserts = previewData.rows.filter(
      (r) =>
        r.status === 'unique' ||
        (r.status === 'potential_match' && includedPotentialRows.has(r.rowNumber))
    );
    const updates = previewData.rows.filter((r) => r.status === 'sync_update');

    const rotation = previewData.activeRotation || [];
    const startIdx = previewData.nextStartIndex || 0;
    const countMap = new Map<string, number>();
    rotation.forEach((emp) => countMap.set(emp.userId, 0));

    const assigneeMap = new Map<number, string>();
    if (rotation.length > 0) {
      inserts.forEach((row, idx) => {
        const assignee = rotation[(startIdx + idx) % rotation.length];
        countMap.set(assignee.userId, (countMap.get(assignee.userId) || 0) + 1);
        assigneeMap.set(row.rowNumber, assignee.fullName);
      });
    }

    const dist = rotation.map((emp) => ({
      userId: emp.userId,
      fullName: emp.fullName,
      username: emp.username,
      count: countMap.get(emp.userId) || 0,
    }));

    return {
      readyInsertRows: inserts,
      syncUpdateRows: updates,
      liveDistribution: dist,
      rowAssigneeMap: assigneeMap,
    };
  }, [previewData, includedPotentialRows]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (
        !file.name.endsWith('.xlsx') &&
        !file.name.endsWith('.xls') &&
        !file.type.includes('spreadsheet')
      ) {
        setErrorMessage('Please upload a valid Excel file (.xlsx or .xls)');
        return;
      }
      setSelectedFile(file);
      setErrorMessage('');
      setPreviewData(null);
      setConfirmResult(null);
      setIncludedPotentialRows(new Set());
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (!file.name.endsWith('.xlsx') && !file.name.endsWith('.xls')) {
        setErrorMessage('Please drop an Excel file (.xlsx or .xls)');
        return;
      }
      setSelectedFile(file);
      setErrorMessage('');
      setPreviewData(null);
      setConfirmResult(null);
      setIncludedPotentialRows(new Set());
    }
  };

  const handleAnalyzePreview = async () => {
    if (!selectedFile) return;

    try {
      setIsAnalyzing(true);
      setErrorMessage('');

      const reader = new FileReader();
      const base64Promise = new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = (err) => reject(err);
      });
      reader.readAsDataURL(selectedFile);
      const fileBase64 = await base64Promise;

      const preview = await api.post<ExcelPreviewResponse>('/bda/import/preview', {
        fileBase64,
        fileName: selectedFile.name,
      });

      setPreviewData(preview);
      setIncludedPotentialRows(new Set());
      setRowFilter(preview.summary.potentialMatchCount > 0 ? 'potential_match' : 'all');
    } catch (err: any) {
      setErrorMessage(
        err?.message || 'Failed to parse Excel file. Please verify columns and file format.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const togglePotentialMatch = (rowNumber: number) => {
    setIncludedPotentialRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowNumber)) next.delete(rowNumber);
      else next.add(rowNumber);
      return next;
    });
  };

  const handleConfirmImport = async () => {
    if (!previewData || isConfirming) return;

    const totalActionable = readyInsertRows.length + syncUpdateRows.length;
    if (totalActionable === 0) {
      setErrorMessage('No eligible rows selected to import.');
      return;
    }

    try {
      setIsConfirming(true);
      setErrorMessage('');

      const rowsToImport = [
        ...readyInsertRows.map((r) => ({
          rowNumber: r.rowNumber,
          recordId: null,
          customerName: r.customerName,
          companyName: r.companyName,
          phoneNumber: r.phoneNumber,
          email: r.email,
          location: r.location,
          requiredSoftware: r.requiredSoftware,
          projectId: r.projectId,
          leadSource: r.leadSource,
          enquiryDate: r.enquiryDate,
          followUpStatus: r.followUpStatus,
          nextFollowUpDate: r.nextFollowUpDate,
          remarks: r.remarks,
          mode: 'insert' as const,
        })),
        ...syncUpdateRows.map((r) => ({
          rowNumber: r.rowNumber,
          recordId: r.recordId,
          customerName: r.customerName,
          companyName: r.companyName,
          phoneNumber: r.phoneNumber,
          email: r.email,
          location: r.location,
          requiredSoftware: r.requiredSoftware,
          projectId: r.projectId,
          leadSource: r.leadSource,
          enquiryDate: r.enquiryDate,
          followUpStatus: r.followUpStatus,
          nextFollowUpDate: r.nextFollowUpDate,
          remarks: r.remarks,
          mode: 'sync_update' as const,
        })),
      ];

      const result = await api.post<ExcelConfirmResult>('/bda/import/confirm', {
        fileName: previewData.fileName,
        fileHash: previewData.fileHash,
        idempotencyKey: previewData.idempotencyKey,
        totalRows: previewData.summary.totalRows,
        exactDuplicateCount: previewData.summary.exactDuplicateCount,
        potentialMatchCount: previewData.summary.potentialMatchCount,
        invalidCount: previewData.summary.invalidCount,
        rowsToImport,
      });

      setConfirmResult(result);
      onSuccess();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to confirm customer import. Please try again.');
    } finally {
      setIsConfirming(false);
    }
  };

  const resetModal = () => {
    setSelectedFile(null);
    setPreviewData(null);
    setConfirmResult(null);
    setIncludedPotentialRows(new Set());
    setErrorMessage('');
    onClose();
  };

  const filteredRows = previewData?.rows.filter((r) =>
    rowFilter === 'all' ? true : r.status === rowFilter
  );

  const totalReady = readyInsertRows.length + syncUpdateRows.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-150">
      <div className="relative w-full max-w-4xl bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden my-6 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-[#0F2A4A] text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-white/10 border border-white/15">
              <UploadCloud className="w-5 h-5 text-blue-300" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                Import Customer Excel &amp; Round-Robin Assignment
              </h2>
              <p className="text-xs text-blue-200/80">
                Upload Excel, review duplicate detection, inspect employee distribution, and confirm import
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetModal}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {errorMessage && (
            <div className="flex items-start gap-2.5 p-3.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="font-medium">{errorMessage}</div>
            </div>
          )}

          {/* STEP 1: FILE SELECTION */}
          {!previewData && !confirmResult && (
            <>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-2xl cursor-pointer transition-all ${
                  selectedFile
                    ? 'border-[#2563EB] bg-blue-50/40'
                    : 'border-[#E2E8F0] hover:border-blue-400 bg-slate-50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleFileChange}
                  className="hidden"
                />

                {selectedFile ? (
                  <div className="flex flex-col items-center text-center">
                    <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl mb-2">
                      <FileSpreadsheet className="w-8 h-8" />
                    </div>
                    <span className="text-sm font-bold text-[#0F172A]">
                      {selectedFile.name}
                    </span>
                    <span className="text-xs text-slate-400 mt-0.5">
                      {(selectedFile.size / 1024).toFixed(1)} KB &bull; Click or drop another to replace
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center text-center">
                    <div className="p-3 bg-blue-50 text-[#2563EB] rounded-2xl mb-2">
                      <UploadCloud className="w-8 h-8" />
                    </div>
                    <span className="text-sm font-semibold text-[#0F172A]">
                      Click to choose a customer Excel file, or drag and drop here
                    </span>
                    <span className="text-xs text-slate-400 mt-1">
                      Supports Microsoft Excel (.xlsx, .xls) — Nothing is saved until you confirm the preview
                    </span>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200/60 text-xs text-[#64748B] space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-blue-900">
                  <Info className="w-4 h-4 text-[#2563EB]" />
                  Supported Excel Columns &amp; Automatic Rules:
                </div>
                <ul className="list-disc list-inside space-y-1 pl-1 text-[11px] text-[#64748B]">
                  <li>
                    <strong className="text-[#0F172A]">Agreed Fields:</strong> Customer Name / Company, Phone Number / Contact Information (required), Required Software / Service, Associated Project, Enquiry Date, Status, Next Follow-up.
                  </li>
                  <li>
                    <strong className="text-[#0F172A]">Duplicate Detection:</strong> Compares normalized phone numbers and case/space-insensitive names against both the file and existing database records. Exact duplicates are auto-excluded; potential matches are shown for review.
                  </li>
                  <li>
                    <strong className="text-[#0F172A]">Balanced Round-Robin:</strong> Eligible unique records are automatically distributed evenly across the active BDA rotation upon confirmation.
                  </li>
                </ul>
              </div>
            </>
          )}

          {/* STEP 2: IMPORT PREVIEW & DUPLICATE REVIEW */}
          {previewData && !confirmResult && (
            <div className="space-y-4">
              {/* Top File Info */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span className="text-sm font-bold text-[#0F172A]">{previewData.fileName}</span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                    Preview Only — Not Saved Yet
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewData(null);
                    setSelectedFile(null);
                    setIncludedPotentialRows(new Set());
                  }}
                  className="text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  Choose Different File
                </button>
              </div>

              {/* Preview Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-[#E2E8F0] text-center">
                  <span className="text-[10px] uppercase font-bold text-slate-500">Total Rows</span>
                  <p className="text-lg font-extrabold text-[#0F172A]">{previewData.summary.totalRows}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-center">
                  <span className="text-[10px] uppercase font-bold text-blue-700">Valid</span>
                  <p className="text-lg font-extrabold text-blue-800">{previewData.summary.validCount}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-center">
                  <span className="text-[10px] uppercase font-bold text-rose-700">Exact Duplicates</span>
                  <p className="text-lg font-extrabold text-rose-800">{previewData.summary.exactDuplicateCount}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-center">
                  <span className="text-[10px] uppercase font-bold text-amber-700">Potential Matches</span>
                  <p className="text-lg font-extrabold text-amber-800">{previewData.summary.potentialMatchCount}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-center">
                  <span className="text-[10px] uppercase font-bold text-red-700">Invalid</span>
                  <p className="text-lg font-extrabold text-red-800">{previewData.summary.invalidCount}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-center">
                  <span className="text-[10px] uppercase font-bold text-emerald-700">Ready to Import</span>
                  <p className="text-lg font-extrabold text-emerald-800">{totalReady}</p>
                </div>
              </div>

              {/* Expected Employee Round-Robin Distribution */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-[#E2E8F0] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0F172A] uppercase tracking-wider flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#2563EB]" />
                    Expected Employee Distribution ({readyInsertRows.length} new customer
                    {readyInsertRows.length === 1 ? '' : 's'})
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    Balanced Round-Robin Rotation
                  </span>
                </div>
                {liveDistribution.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {liveDistribution.map((emp) => (
                      <div
                        key={emp.userId}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                      >
                        <span className="font-bold text-[#0F172A]">{emp.fullName}</span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-extrabold text-[11px]">
                          {emp.count}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-amber-700 font-medium">
                    No active employees configured in round-robin rotation. Records will be imported unassigned.
                  </p>
                )}
              </div>

              {/* Row Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl text-xs font-semibold">
                {(
                  [
                    { id: 'all', label: `All (${previewData.rows.length})` },
                    { id: 'unique', label: `Unique (${previewData.summary.uniqueCount})` },
                    { id: 'potential_match', label: `Potential Matches (${previewData.summary.potentialMatchCount})` },
                    { id: 'exact_duplicate', label: `Exact Duplicates (${previewData.summary.exactDuplicateCount})` },
                    { id: 'invalid', label: `Invalid (${previewData.summary.invalidCount})` },
                    ...(previewData.summary.syncUpdateCount > 0
                      ? [{ id: 'sync_update', label: `Sync Updates (${previewData.summary.syncUpdateCount})` }]
                      : []),
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRowFilter(tab.id as any)}
                    className={`px-3 py-1.5 rounded-lg transition-colors ${
                      rowFilter === tab.id
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Row Preview Table */}
              <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-[#0F2A4A] text-white z-10">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Row</th>
                        <th className="py-2 px-3 font-semibold">Customer / Company</th>
                        <th className="py-2 px-3 font-semibold">Phone</th>
                        <th className="py-2 px-3 font-semibold">Software / Service</th>
                        <th className="py-2 px-3 font-semibold">Classification &amp; Review</th>
                        <th className="py-2 px-3 font-semibold text-right">Assignment / Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows && filteredRows.length > 0 ? (
                        filteredRows.map((row) => {
                          const isIncludedPotential = includedPotentialRows.has(row.rowNumber);
                          const assignedName = rowAssigneeMap.get(row.rowNumber);

                          return (
                            <tr key={row.rowNumber} className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-3 font-mono text-slate-500">#{row.rowNumber}</td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-[#0F172A]">{row.customerName || '—'}</div>
                                {row.companyName && (
                                  <div className="text-[11px] text-[#64748B]">{row.companyName}</div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-[11px] text-[#0F172A]">
                                {row.phoneNumber || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-[#0F172A] max-w-[160px] truncate">
                                {row.requiredSoftware}
                              </td>
                              <td className="py-2.5 px-3">
                                {row.status === 'unique' && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
                                    <Check className="w-3 h-3" /> Unique
                                  </span>
                                )}
                                {row.status === 'sync_update' && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px]">
                                    Offline Sync Update
                                  </span>
                                )}
                                {row.status === 'exact_duplicate' && (
                                  <div className="space-y-0.5">
                                    <span className="inline-block px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px]">
                                      Exact Duplicate (Auto-Excluded)
                                    </span>
                                    {row.matches[0] && (
                                      <div className="text-[10px] text-slate-500">
                                        Matches {row.matches[0].source === 'database' ? 'DB' : `Row #${row.matches[0].existingRowNumber}`}:{' '}
                                        <strong>{row.matches[0].customerName}</strong> ({row.matches[0].phoneNumber})
                                      </div>
                                    )}
                                  </div>
                                )}
                                {row.status === 'potential_match' && (
                                  <div className="space-y-1">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 font-bold text-[10px]">
                                      <AlertTriangle className="w-3 h-3" /> Potential Match
                                    </span>
                                    {row.matches.slice(0, 2).map((m, i) => (
                                      <div key={i} className="text-[10px] text-amber-900">
                                        {m.matchedOn === 'phone_only' ? 'Same phone' : 'Same name'} in{' '}
                                        {m.source === 'database' ? 'DB' : `Row #${m.existingRowNumber}`}:{' '}
                                        <strong>{m.customerName}</strong> ({m.phoneNumber})
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {row.status === 'invalid' && (
                                  <div className="space-y-0.5">
                                    <span className="inline-block px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 font-bold text-[10px]">
                                      Invalid
                                    </span>
                                    <div className="text-[10px] text-red-600">
                                      {row.validationErrors.join('; ')}
                                    </div>
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {row.status === 'potential_match' ? (
                                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border bg-white hover:bg-amber-50 border-amber-300 text-[11px] font-semibold text-amber-900">
                                    <input
                                      type="checkbox"
                                      checked={isIncludedPotential}
                                      onChange={() => togglePotentialMatch(row.rowNumber)}
                                      className="rounded border-amber-400 text-blue-600"
                                    />
                                    <span>{isIncludedPotential ? `Include → ${assignedName || 'Unassigned'}` : 'Include Anyway'}</span>
                                  </label>
                                ) : row.status === 'unique' ? (
                                  <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                                    → {assignedName || 'Unassigned'}
                                  </span>
                                ) : row.status === 'sync_update' ? (
                                  <span className="text-[11px] text-slate-500">Preserves Assignee</span>
                                ) : (
                                  <span className="text-[11px] text-slate-400 italic">Excluded</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-400 text-xs">
                            No rows in this category.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: IMPORT COMPLETED */}
          {confirmResult && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-base font-bold text-emerald-900">
                    {confirmResult.alreadyProcessed
                      ? 'Batch Already Processed'
                      : 'Customer Import & Assignment Complete'}
                  </h3>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    File <strong>{confirmResult.fileName}</strong> imported{' '}
                    <strong>{confirmResult.importedCount}</strong> new customer record(s)
                    {confirmResult.updatedCount > 0 && (
                      <> and updated <strong>{confirmResult.updatedCount}</strong> existing record(s)</>
                    )}
                    . {confirmResult.skippedDuplicatesCount} exact duplicate(s) were automatically excluded.
                  </p>
                </div>
              </div>

              {confirmResult.distribution && confirmResult.distribution.length > 0 && (
                <div className="p-4 rounded-xl bg-slate-50 border border-[#E2E8F0] space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                    Final Round-Robin Assignment Breakdown
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {confirmResult.distribution.map((emp) => (
                      <div
                        key={emp.userId}
                        className="p-3 rounded-xl bg-white border border-slate-200 text-center"
                      >
                        <div className="text-xs font-bold text-[#0F172A] truncate">
                          {emp.fullName}
                        </div>
                        <div className="text-xl font-extrabold text-[#2563EB] mt-0.5">
                          {emp.count}
                        </div>
                        <div className="text-[10px] text-slate-400">assigned</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[#E2E8F0] bg-slate-50 shrink-0">
          <div className="text-xs text-[#64748B]">
            {previewData && !confirmResult && (
              <span>
                Ready to save <strong className="text-[#0F172A]">{readyInsertRows.length}</strong> new
                {syncUpdateRows.length > 0 ? ` + ${syncUpdateRows.length} synced` : ''} record(s)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={resetModal}
              disabled={isAnalyzing || isConfirming}
              className="px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-slate-200 rounded-xl transition-colors"
            >
              {confirmResult ? 'Done' : 'Cancel'}
            </button>

            {!previewData && !confirmResult && (
              <button
                type="button"
                onClick={handleAnalyzePreview}
                disabled={!selectedFile || isAnalyzing}
                className="flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-md disabled:opacity-50 transition-all"
              >
                {isAnalyzing ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Analyzing Excel...
                  </>
                ) : (
                  <>
                    <span>Analyze &amp; Preview</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            )}

            {previewData && !confirmResult && (
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={isConfirming || totalReady === 0}
                className="flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-md disabled:opacity-50 transition-all"
              >
                {isConfirming ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Importing &amp; Assigning...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirm Import ({totalReady})</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
