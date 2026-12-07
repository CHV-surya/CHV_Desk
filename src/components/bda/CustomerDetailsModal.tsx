import React, { useEffect, useState } from 'react';
import {
  X,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Layers,
  Clock,
  Edit2,
  Users,
  History,
} from 'lucide-react';
import { api } from '../../lib/api';
import type {
  BdaCustomer,
  BdaTeamMemberConfig,
  BdaAssignmentHistoryItem,
} from '../../types/bda';

interface CustomerDetailsModalProps {
  customer: BdaCustomer | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (customer: BdaCustomer) => void;
  canEdit?: boolean;
  canReassign?: boolean;
  teamMembers?: BdaTeamMemberConfig[];
  onReassign?: (customerId: string, newAssigneeId: string | null) => Promise<void>;
}

export const CustomerDetailsModal: React.FC<CustomerDetailsModalProps> = ({
  customer,
  isOpen,
  onClose,
  onEdit,
  canEdit = true,
  canReassign = false,
  teamMembers = [],
  onReassign,
}) => {
  const [history, setHistory] = useState<BdaAssignmentHistoryItem[]>([]);
  const [selectedAssignee, setSelectedAssignee] = useState<string>('');
  const [isReassigning, setIsReassigning] = useState(false);

  useEffect(() => {
    if (!isOpen || !customer) return;
    setSelectedAssignee(customer.assignedTo || '');
    api
      .get<{ history: BdaAssignmentHistoryItem[] }>(`/bda/customers/${customer.id}/assignment-history`)
      .then((res) => setHistory(res.history || []))
      .catch(() => setHistory([]));
  }, [isOpen, customer]);

  if (!isOpen || !customer) return null;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'New':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'Pending':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'Interested':
        return 'bg-purple-50 text-purple-700 border-purple-200';
      case 'Quotation Sent':
        return 'bg-sky-50 text-sky-700 border-sky-200';
      case 'Call Back Requested':
        return 'bg-orange-50 text-orange-700 border-orange-200';
      case 'In Discussion':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200';
      case 'Converted':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'Not Interested':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  const cleanPhone = customer.phoneNumber.replace(/[^0-9]/g, '');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-150">
      <div className="relative w-full max-w-2xl bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-[#0F2A4A] text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center font-bold text-white text-lg">
              {customer.customerName.charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold tracking-tight text-white">
                  {customer.customerName}
                </h2>
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${getStatusBadge(
                    customer.followUpStatus
                  )}`}
                >
                  {customer.followUpStatus}
                </span>
              </div>
              <p className="text-xs text-blue-200/80">
                {customer.companyName || 'Individual Customer'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(customer);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors border border-white/15"
              >
                <Edit2 className="w-3.5 h-3.5" />
                Edit Record
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 max-h-[calc(85vh-120px)] overflow-y-auto">
          {/* Quick Contact Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-[#E2E8F0]">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-blue-50 text-[#2563EB] shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] uppercase font-bold text-slate-400">Phone</span>
                <p className="text-xs font-semibold text-[#0F172A] truncate">
                  <a
                    href={`tel:${customer.phoneNumber}`}
                    className="hover:text-[#2563EB] hover:underline"
                  >
                    {customer.phoneNumber}
                  </a>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] uppercase font-bold text-slate-400">Email</span>
                <p className="text-xs font-semibold text-[#0F172A] truncate">
                  {customer.email ? (
                    <a
                      href={`mailto:${customer.email}`}
                      className="hover:text-[#2563EB] hover:underline"
                    >
                      {customer.email}
                    </a>
                  ) : (
                    <span className="text-slate-400">Not provided</span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-purple-50 text-purple-600 shrink-0">
                <MapPin className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] uppercase font-bold text-slate-400">Location</span>
                <p className="text-xs font-semibold text-[#0F172A] truncate">
                  {customer.location || <span className="text-slate-400">Not provided</span>}
                </p>
              </div>
            </div>
          </div>

          {/* Project & Service Info */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-[#64748B] uppercase tracking-wider flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-[#2563EB]" />
              Service &amp; Project Association
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white">
                <span className="text-xs text-slate-400 font-medium">Associated Project</span>
                <div className="flex items-center gap-2 mt-1">
                  {customer.projectName ? (
                    <>
                      <span className="font-bold text-[#0F172A] text-sm">
                        {customer.projectName}
                      </span>
                      {customer.projectDepartmentName && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-[#64748B] border border-[#E2E8F0]">
                          {customer.projectDepartmentName}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-slate-400 italic">No project linked</span>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white">
                <span className="text-xs text-slate-400 font-medium">Lead Source</span>
                <p className="font-bold text-[#0F172A] text-sm mt-1">
                  {customer.leadSource || 'Direct / Unknown'}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white">
              <span className="text-xs text-slate-400 font-medium">Required Software / Service</span>
              <p className="font-semibold text-[#0F172A] text-sm mt-1">
                {customer.requiredSoftware}
              </p>
            </div>

            {customer.requirements && (
              <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white">
                <span className="text-xs text-slate-400 font-medium">Detailed Scope &amp; Requirements</span>
                <p className="text-xs text-[#0F172A] mt-1 whitespace-pre-line leading-relaxed">
                  {customer.requirements}
                </p>
              </div>
            )}
          </div>

          {/* Follow-up Progression */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-[#64748B] uppercase tracking-wider flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
              Follow-up &amp; Progression Timeline
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white">
                <span className="text-xs text-slate-400 font-medium">Enquiry Registered Date</span>
                <div className="flex items-center gap-2 mt-1">
                  <Calendar className="w-4 h-4 text-[#2563EB]" />
                  <span className="font-bold text-[#0F172A] text-sm">
                    {customer.enquiryDate}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white">
                <span className="text-xs text-slate-400 font-medium">Next Scheduled Follow-up</span>
                <div className="flex items-center gap-2 mt-1">
                  <Calendar className="w-4 h-4 text-amber-500" />
                  <span className="font-bold text-[#0F172A] text-sm">
                    {customer.nextFollowUpDate || 'None Scheduled'}
                  </span>
                </div>
              </div>
            </div>

            {customer.remarks && (
              <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white">
                <span className="text-xs text-slate-400 font-medium">Remarks / Discussion Notes</span>
                <p className="text-xs text-[#0F172A] mt-1 whitespace-pre-line leading-relaxed">
                  {customer.remarks}
                </p>
              </div>
            )}
          </div>

          {/* Assignment & Reassignment Section */}
          <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200/70 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#2563EB]" />
                <span className="text-xs font-bold text-[#0F172A] uppercase tracking-wider">
                  Customer Assignment
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white border border-blue-200 text-blue-700">
                  {customer.assignedToName || 'Unassigned'}
                </span>
              </div>
              <span className="text-[11px] font-medium text-[#64748B]">
                Source: <strong className="text-[#0F172A]">{customer.sourceType === 'excel_import' ? 'Excel Import' : 'Manual Registration'}</strong>
              </span>
            </div>

            {canReassign && onReassign && teamMembers.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={selectedAssignee}
                  onChange={(e) => setSelectedAssignee(e.target.value)}
                  className="flex-1 min-w-[200px] px-3 py-1.5 text-xs font-medium bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A]"
                >
                  <option value="">Unassigned</option>
                  {teamMembers.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName} (@{m.username})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={isReassigning || selectedAssignee === (customer.assignedTo || '')}
                  onClick={async () => {
                    setIsReassigning(true);
                    try {
                      await onReassign(customer.id, selectedAssignee || null);
                      const res = await api.get<{ history: BdaAssignmentHistoryItem[] }>(
                        `/bda/customers/${customer.id}/assignment-history`
                      );
                      setHistory(res.history || []);
                    } finally {
                      setIsReassigning(false);
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-lg disabled:opacity-45 transition-colors"
                >
                  {isReassigning ? 'Saving...' : 'Update Assignment'}
                </button>
              </div>
            )}

            {history.length > 0 && (
              <div className="pt-2 border-t border-blue-200/60 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                  <History className="w-3.5 h-3.5" />
                  Assignment History
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {history.map((h) => (
                    <div
                      key={h.id}
                      className="text-[11px] text-[#64748B] flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-100"
                    >
                      <span>
                        <strong className="text-[#0F172A]">{h.newAssigneeName || 'Unassigned'}</strong>
                        {h.previousAssigneeName && (
                          <span> (from {h.previousAssigneeName})</span>
                        )}
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold uppercase">
                          {h.assignmentType.replace('_', ' ')}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono shrink-0">
                        {new Date(h.assignedAt).toLocaleDateString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Audit Attribution Footer */}
          <div className="p-3 rounded-xl bg-slate-50 border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
            <div>
              <span>Created by: </span>
              <strong className="text-[#0F172A] font-semibold">
                {customer.creatorName || customer.creatorUsername || 'System'}
              </strong>
              <span> on {new Date(customer.createdAt).toLocaleDateString()}</span>
            </div>
            {customer.updatedAt && (
              <div>
                <span>Last updated: </span>
                <strong className="text-[#0F172A] font-semibold">
                  {customer.updaterName || customer.updaterUsername || 'System'}
                </strong>
                <span> on {new Date(customer.updatedAt).toLocaleDateString()}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-[#E2E8F0] bg-slate-50">
          <span className="text-[11px] font-mono text-slate-400">
            ID: {customer.id}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-200 rounded-lg transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
