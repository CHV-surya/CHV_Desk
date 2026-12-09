import React, { useEffect, useState, useCallback } from 'react';
import {
  X,
  User,
  Building,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Layers,
  Clock,
  Edit2,
  Save,
  Users,
  History,
  MessageSquarePlus,
  Send,
  CheckCircle2,
  AlertCircle,
  ClipboardList,
  Trash2,
  FolderKanban,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { ProjectSearchDropdown } from './ProjectSearchDropdown';
import { getBdaStatusBadgeClass } from './CustomerTable';
import {
  BDA_STATUSES,
  type BdaCustomer,
  type BdaStatus,
  type BdaTeamMemberConfig,
  type BdaAssignmentHistoryItem,
  type BdaCustomerFollowUpItem,
  type FollowUpEntryType,
  type UpdateCustomerPayload,
} from '../../types/bda';

const LEAD_SOURCES = [
  'Website',
  'LinkedIn',
  'Referral',
  'Cold Call',
  'Exhibition / Expo',
  'Instagram',
  'WhatsApp',
  'Direct Walk-in',
  'Excel Import',
  'Other',
];

interface CustomerDetailsModalProps {
  customer: BdaCustomer | null;
  isOpen: boolean;
  onClose: () => void;
  onCustomerUpdated: (updated: BdaCustomer) => void;
  onDeleteCustomer?: (customer: BdaCustomer) => void;
  canEditFallback?: boolean;
  canReassignFallback?: boolean;
  canDeleteFallback?: boolean;
  teamMembers?: BdaTeamMemberConfig[];
  onReassign?: (customerId: string, newAssigneeId: string | null) => Promise<BdaCustomer>;
}

function formatISTDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

export const CustomerDetailsModal: React.FC<CustomerDetailsModalProps> = ({
  customer,
  isOpen,
  onClose,
  onCustomerUpdated,
  onDeleteCustomer,
  canEditFallback = false,
  canReassignFallback = false,
  canDeleteFallback = false,
  teamMembers = [],
  onReassign,
}) => {
  const { currentUser } = useAuth();

  // Live customer detail loaded from backend (includes server-verified profilePermissions)
  const [profile, setProfile] = useState<BdaCustomer | null>(customer);
  const [isLoadingDetails, setIsLoadingDetails] = useState(Boolean(isOpen && customer?.id));

  // Assignment & Follow-up timelines
  const [assignmentHistory, setAssignmentHistory] = useState<BdaAssignmentHistoryItem[]>([]);
  const [followUps, setFollowUps] = useState<BdaCustomerFollowUpItem[]>([]);

  // Inline Customer Information Editing State (initialized directly from customer prop)
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [customerName, setCustomerName] = useState(customer?.customerName || '');
  const [companyName, setCompanyName] = useState(customer?.companyName || '');
  const [phoneNumber, setPhoneNumber] = useState(customer?.phoneNumber || '');
  const [email, setEmail] = useState(customer?.email || '');
  const [location, setLocation] = useState(customer?.location || '');
  const [projectId, setProjectId] = useState<string | null>(customer?.projectId || null);
  const [requiredSoftware, setRequiredSoftware] = useState(customer?.requiredSoftware || '');
  const [requirements, setRequirements] = useState(customer?.requirements || '');
  const [leadSource, setLeadSource] = useState(customer?.leadSource || 'Website');
  const [enquiryDate, setEnquiryDate] = useState(customer?.enquiryDate || '');
  const [followUpStatus, setFollowUpStatus] = useState<BdaStatus>(
    customer?.followUpStatus || 'New'
  );
  const [nextFollowUpDate, setNextFollowUpDate] = useState(customer?.nextFollowUpDate || '');
  const [remarks, setRemarks] = useState(customer?.remarks || '');
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [isSavingInfo, setIsSavingInfo] = useState(false);

  // Assignment Reassign State
  const [selectedAssignee, setSelectedAssignee] = useState<string>(customer?.assignedTo || '');
  const [isReassigning, setIsReassigning] = useState(false);

  // Follow-up & Progress Composer State
  const [entryType, setEntryType] = useState<FollowUpEntryType>('follow_up');
  const [followUpNote, setFollowUpNote] = useState('');
  const [followUpNextStatus, setFollowUpNextStatus] = useState<BdaStatus>(
    customer?.followUpStatus || 'New'
  );
  const [followUpNextDate, setFollowUpNextDate] = useState(customer?.nextFollowUpDate || '');
  const [isAddingFollowUp, setIsAddingFollowUp] = useState(false);

  // Inline feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const syncFormFieldsFromCustomer = useCallback((c: BdaCustomer) => {
    setCustomerName(c.customerName || '');
    setCompanyName(c.companyName || '');
    setPhoneNumber(c.phoneNumber || '');
    setEmail(c.email || '');
    setLocation(c.location || '');
    setProjectId(c.projectId || null);
    setRequiredSoftware(c.requiredSoftware || '');
    setRequirements(c.requirements || '');
    setLeadSource(c.leadSource || 'Website');
    setEnquiryDate(c.enquiryDate || '');
    setFollowUpStatus(c.followUpStatus || 'New');
    setNextFollowUpDate(c.nextFollowUpDate || '');
    setRemarks(c.remarks || '');
    setSelectedAssignee(c.assignedTo || '');
    setFollowUpNextStatus(c.followUpStatus || 'New');
    setFollowUpNextDate(c.nextFollowUpDate || '');
  }, []);

  useEffect(() => {
    const customerId = customer?.id;
    if (!isOpen || !customerId) return;

    let cancelled = false;
    Promise.all([
      api.get<BdaCustomer>(`/bda/customers/${customerId}`),
      api
        .get<{ history: BdaAssignmentHistoryItem[] }>(
          `/bda/customers/${customerId}/assignment-history`
        )
        .catch(() => ({ history: [] })),
      api
        .get<{ followUps: BdaCustomerFollowUpItem[] }>(
          `/bda/customers/${customerId}/followups`
        )
        .catch(() => ({ followUps: [] })),
    ])
      .then(([freshCustomer, assignRes, followRes]) => {
        if (cancelled) return;
        setProfile(freshCustomer);
        syncFormFieldsFromCustomer(freshCustomer);
        setAssignmentHistory(assignRes.history || []);
        setFollowUps(followRes.followUps || []);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setFeedback({
          type: 'error',
          message: err?.message || 'Unable to load full customer details.',
        });
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDetails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, customer?.id, syncFormFieldsFromCustomer]);

  if (!isOpen || !profile) return null;

  // Authoritative permissions from server (with safe fallback while loading)
  const canEditCustomer = profile.profilePermissions
    ? profile.profilePermissions.canEditCustomer
    : canEditFallback;
  const canAddFollowUp = profile.profilePermissions
    ? profile.profilePermissions.canAddFollowUp
    : Boolean(
        currentUser?.id &&
          (profile.assignedTo === currentUser.id ||
            (!profile.assignedTo && profile.createdBy === currentUser.id))
      );
  const canManageAssignment = profile.profilePermissions
    ? profile.profilePermissions.canManageAssignment
    : canReassignFallback;
  const canDeleteCustomer = profile.profilePermissions
    ? profile.profilePermissions.canDeleteCustomer
    : canDeleteFallback;

  const isAssignedToCurrentUser = Boolean(
    currentUser?.id && profile.assignedTo === currentUser.id
  );

  const availableLeadSources =
    leadSource && !LEAD_SOURCES.includes(leadSource)
      ? [leadSource, ...LEAD_SOURCES]
      : LEAD_SOURCES;

  const validateEditForm = () => {
    const errs: Record<string, string> = {};
    if (!customerName.trim()) errs.customerName = 'Customer name is required';
    if (!phoneNumber.trim()) errs.phoneNumber = 'Phone number is required';
    if (!requiredSoftware.trim()) {
      errs.requiredSoftware = 'Required software or service is required';
    }
    if (!enquiryDate) errs.enquiryDate = 'Enquiry date is required';
    if (email && email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Please enter a valid email address';
    }
    setEditErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSaveCustomerInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditCustomer || isSavingInfo) return;
    if (!validateEditForm()) return;

    try {
      setIsSavingInfo(true);
      setFeedback(null);
      const payload: UpdateCustomerPayload = {
        customerName: customerName.trim(),
        companyName: companyName.trim() || null,
        phoneNumber: phoneNumber.trim(),
        email: email.trim() || null,
        location: location.trim() || null,
        projectId: projectId || null,
        requiredSoftware: requiredSoftware.trim(),
        requirements: requirements.trim() || null,
        leadSource: leadSource.trim() || null,
        enquiryDate,
        followUpStatus,
        nextFollowUpDate: nextFollowUpDate || null,
        remarks: remarks.trim() || null,
      };

      const updated = await api.patch<BdaCustomer>(`/bda/customers/${profile.id}`, payload);
      setProfile(updated);
      syncFormFieldsFromCustomer(updated);
      setIsEditingInfo(false);
      onCustomerUpdated(updated);

      // Refresh follow-up history in case remarks changed
      const followRes = await api
        .get<{ followUps: BdaCustomerFollowUpItem[] }>(`/bda/customers/${profile.id}/followups`)
        .catch(() => null);
      if (followRes) setFollowUps(followRes.followUps || []);

      setFeedback({ type: 'success', message: 'Customer details updated successfully.' });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to update customer details.',
      });
    } finally {
      setIsSavingInfo(false);
    }
  };

  const handleUpdateAssignment = async () => {
    if (!canManageAssignment || !onReassign || isReassigning) return;
    setIsReassigning(true);
    setFeedback(null);
    try {
      const updated = await onReassign(profile.id, selectedAssignee || null);
      setProfile(updated);
      syncFormFieldsFromCustomer(updated);
      onCustomerUpdated(updated);
      const res = await api.get<{ history: BdaAssignmentHistoryItem[] }>(
        `/bda/customers/${profile.id}/assignment-history`
      );
      setAssignmentHistory(res.history || []);
      setFeedback({ type: 'success', message: 'Customer assignment updated successfully.' });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to update customer assignment.',
      });
    } finally {
      setIsReassigning(false);
    }
  };

  const handleAddFollowUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAddFollowUp || isAddingFollowUp) return;
    const trimmed = followUpNote.trim();
    if (!trimmed) {
      setFeedback({
        type: 'error',
        message: 'Please enter follow-up or progress update details before submitting.',
      });
      return;
    }

    try {
      setIsAddingFollowUp(true);
      setFeedback(null);
      const res = await api.post<{
        entry: BdaCustomerFollowUpItem;
        customer: BdaCustomer;
        followUps: BdaCustomerFollowUpItem[];
      }>(`/bda/customers/${profile.id}/followups`, {
        entryType,
        note: trimmed,
        followUpStatus: followUpNextStatus,
        nextFollowUpDate: followUpNextDate || null,
      });

      setProfile(res.customer);
      syncFormFieldsFromCustomer(res.customer);
      setFollowUps(res.followUps || []);
      setFollowUpNote('');
      onCustomerUpdated(res.customer);
      setFeedback({
        type: 'success',
        message:
          entryType === 'progress_update'
            ? 'Progress update added to customer history.'
            : 'Follow-up update added to customer history.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to add follow-up update.',
      });
    } finally {
      setIsAddingFollowUp(false);
    }
  };

  const inputBase =
    'w-full text-sm bg-white border rounded-xl text-[#0F172A] placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20';
  const inputBorder = 'border-[#E2E8F0] focus:border-[#2563EB]';
  const inputError = 'border-red-500 focus:border-red-500';
  const readOnlyField =
    'w-full text-sm bg-slate-50/90 border border-[#E2E8F0] rounded-xl text-[#0F172A] min-h-[40px] flex items-center';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-3xl bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden my-4 sm:my-8 flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Prominent Customer Profile Header (Dark Navy WorkTrack Identity) */}
        <div className="px-6 py-5 border-b border-[#E2E8F0] bg-[#0F2A4A] text-white shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/25 border border-blue-400/35 flex items-center justify-center font-extrabold text-white text-xl shrink-0">
                {profile.customerName.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 space-y-1.5">
                {/* Primary Prominent Customer Name Heading */}
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white leading-tight break-words">
                    {profile.customerName}
                  </h2>
                  <span
                    className={`text-xs font-bold px-3 py-0.5 rounded-full border ${getBdaStatusBadgeClass(
                      profile.followUpStatus
                    )}`}
                  >
                    {profile.followUpStatus}
                  </span>
                </div>

                {/* Prominent Phone Number beneath Customer Name */}
                <div className="flex items-center gap-3 flex-wrap">
                  <a
                    href={`tel:${profile.phoneNumber}`}
                    className="inline-flex items-center gap-2 text-base sm:text-lg font-mono font-bold text-blue-100 hover:text-white transition-colors"
                  >
                    <Phone className="w-4 h-4 text-blue-300 shrink-0" />
                    <span>{profile.phoneNumber}</span>
                  </a>
                  {profile.companyName && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-200/90 bg-white/10 border border-white/15 px-2.5 py-0.5 rounded-lg">
                      <Building className="w-3.5 h-3.5 text-blue-300" />
                      {profile.companyName}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Header Actions */}
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
              {canEditCustomer && !isEditingInfo && (
                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setEditErrors({});
                    setIsEditingInfo(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-blue-600 text-white rounded-xl transition-colors shadow-sm"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Details</span>
                </button>
              )}
              {canDeleteCustomer && onDeleteCustomer && !isEditingInfo && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onDeleteCustomer(profile);
                  }}
                  className="p-2 rounded-xl text-rose-200 hover:text-white hover:bg-rose-600/40 transition-colors border border-white/10"
                  title="Delete customer record"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Close customer profile"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Profile Body (Mirrors Register New Customer Enquiry Form Layout) */}
        <div className="p-6 space-y-6 overflow-y-auto flex-1">
          {feedback && (
            <div
              className={`flex items-center gap-2.5 px-4 py-3 rounded-xl text-xs font-semibold border ${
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
              <span>{feedback.message}</span>
            </div>
          )}

          {isLoadingDetails && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <div className="w-3.5 h-3.5 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin" />
              <span>Refreshing latest customer details and history...</span>
            </div>
          )}

          <form onSubmit={handleSaveCustomerInfo} className="space-y-5">
            {/* SECTION A: CUSTOMER INFORMATION */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-[#64748B] uppercase tracking-wider flex items-center gap-2">
                  <User className="w-3.5 h-3.5 text-[#2563EB]" />
                  Customer Information
                </h3>
                {isEditingInfo && (
                  <span className="text-[11px] font-semibold text-[#2563EB] bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                    Editing Mode
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Customer Name {isEditingInfo && <span className="text-red-500">*</span>}
                  </label>
                  {isEditingInfo ? (
                    <>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          className={`${inputBase} pl-9 pr-3 py-2 font-semibold ${
                            editErrors.customerName ? inputError : inputBorder
                          }`}
                        />
                      </div>
                      {editErrors.customerName && (
                        <p className="mt-1 text-xs text-red-500">{editErrors.customerName}</p>
                      )}
                    </>
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2 gap-2.5`}>
                      <User className="w-4 h-4 text-[#2563EB] shrink-0" />
                      <span className="font-bold text-[#0F172A] text-base">
                        {profile.customerName}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Company Name
                  </label>
                  {isEditingInfo ? (
                    <div className="relative">
                      <Building className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="e.g. Apex Retail Solutions"
                        className={`${inputBase} pl-9 pr-3 py-2 ${inputBorder}`}
                      />
                    </div>
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2 gap-2.5`}>
                      <Building className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className={profile.companyName ? 'font-medium' : 'text-slate-400 italic'}>
                        {profile.companyName || 'Not provided'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Phone Number {isEditingInfo && <span className="text-red-500">*</span>}
                  </label>
                  {isEditingInfo ? (
                    <>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={phoneNumber}
                          onChange={(e) => setPhoneNumber(e.target.value)}
                          className={`${inputBase} pl-9 pr-3 py-2 font-mono font-semibold ${
                            editErrors.phoneNumber ? inputError : inputBorder
                          }`}
                        />
                      </div>
                      {editErrors.phoneNumber && (
                        <p className="mt-1 text-xs text-red-500">{editErrors.phoneNumber}</p>
                      )}
                    </>
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2 gap-2.5`}>
                      <Phone className="w-4 h-4 text-[#2563EB] shrink-0" />
                      <a
                        href={`tel:${profile.phoneNumber}`}
                        className="font-mono font-bold text-[#0F172A] text-base hover:text-[#2563EB] hover:underline truncate"
                      >
                        {profile.phoneNumber}
                      </a>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Email Address
                  </label>
                  {isEditingInfo ? (
                    <>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="rajesh@example.com"
                          className={`${inputBase} pl-9 pr-3 py-2 ${
                            editErrors.email ? inputError : inputBorder
                          }`}
                        />
                      </div>
                      {editErrors.email && (
                        <p className="mt-1 text-xs text-red-500">{editErrors.email}</p>
                      )}
                    </>
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2 gap-2.5`}>
                      <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                      {profile.email ? (
                        <a
                          href={`mailto:${profile.email}`}
                          className="text-[#0F172A] hover:text-[#2563EB] hover:underline truncate"
                        >
                          {profile.email}
                        </a>
                      ) : (
                        <span className="text-slate-400 italic">Not provided</span>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Location / City
                  </label>
                  {isEditingInfo ? (
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        placeholder="Visakhapatnam, AP"
                        className={`${inputBase} pl-9 pr-3 py-2 ${inputBorder}`}
                      />
                    </div>
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2 gap-2.5`}>
                      <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className={profile.location ? 'truncate' : 'text-slate-400 italic'}>
                        {profile.location || 'Not provided'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* SECTION B: PROJECT & REQUIREMENTS */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold text-[#64748B] uppercase tracking-wider flex items-center gap-2">
                <Layers className="w-3.5 h-3.5 text-[#2563EB]" />
                Project &amp; Requirements
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Associated Project
                  </label>
                  {isEditingInfo ? (
                    <ProjectSearchDropdown
                      value={projectId}
                      onChange={setProjectId}
                      placeholder="Link to an active project..."
                    />
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2 gap-2 flex-wrap`}>
                      <FolderKanban className="w-4 h-4 text-slate-400 shrink-0" />
                      {profile.projectName ? (
                        <>
                          <span className="font-semibold text-[#0F172A]">
                            {profile.projectName}
                          </span>
                          {profile.projectDepartmentName && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white text-[#64748B] border border-[#E2E8F0]">
                              {profile.projectDepartmentName}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-400 italic">No project linked</span>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Lead Source
                  </label>
                  {isEditingInfo ? (
                    <select
                      value={leadSource}
                      onChange={(e) => setLeadSource(e.target.value)}
                      className={`${inputBase} px-3 py-2 ${inputBorder}`}
                    >
                      {availableLeadSources.map((source) => (
                        <option key={source} value={source}>
                          {source}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2`}>
                      <span className="font-medium text-[#0F172A]">
                        {profile.leadSource || 'Direct / Unknown'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Required Software / Service {isEditingInfo && <span className="text-red-500">*</span>}
                </label>
                {isEditingInfo ? (
                  <>
                    <input
                      type="text"
                      value={requiredSoftware}
                      onChange={(e) => setRequiredSoftware(e.target.value)}
                      className={`${inputBase} px-3 py-2 ${
                        editErrors.requiredSoftware ? inputError : inputBorder
                      }`}
                    />
                    {editErrors.requiredSoftware && (
                      <p className="mt-1 text-xs text-red-500">{editErrors.requiredSoftware}</p>
                    )}
                  </>
                ) : (
                  <div className={`${readOnlyField} px-3 py-2`}>
                    <span className="font-semibold text-[#0F172A]">
                      {profile.requiredSoftware}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Detailed Client Requirements / Scope Notes
                </label>
                {isEditingInfo ? (
                  <textarea
                    value={requirements}
                    onChange={(e) => setRequirements(e.target.value)}
                    rows={3}
                    placeholder="Detailed customer specifications, desired tech stack, deliverable timeline..."
                    className={`${inputBase} px-3 py-2 ${inputBorder}`}
                  />
                ) : (
                  <div className="w-full text-sm bg-slate-50/90 border border-[#E2E8F0] rounded-xl text-[#0F172A] px-3 py-2.5 min-h-[60px] whitespace-pre-line leading-relaxed">
                    {profile.requirements ? (
                      profile.requirements
                    ) : (
                      <span className="text-slate-400 italic">
                        No detailed requirements or scope notes added yet.
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* SECTION C: FOLLOW-UP & PROGRESSION */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold text-[#64748B] uppercase tracking-wider flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
                Follow-up &amp; Progression
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Enquiry Date {isEditingInfo && <span className="text-red-500">*</span>}
                  </label>
                  {isEditingInfo ? (
                    <div className="relative">
                      <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="date"
                        value={enquiryDate}
                        onChange={(e) => setEnquiryDate(e.target.value)}
                        className={`${inputBase} pl-9 pr-3 py-2 ${inputBorder}`}
                      />
                    </div>
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2 gap-2`}>
                      <Calendar className="w-4 h-4 text-[#2563EB] shrink-0" />
                      <span className="font-mono font-semibold text-[#0F172A]">
                        {profile.enquiryDate}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Follow-up Status
                  </label>
                  {isEditingInfo ? (
                    <select
                      value={followUpStatus}
                      onChange={(e) => setFollowUpStatus(e.target.value as BdaStatus)}
                      className={`${inputBase} px-3 py-2 ${inputBorder} font-medium`}
                    >
                      {BDA_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2`}>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold border ${getBdaStatusBadgeClass(
                          profile.followUpStatus
                        )}`}
                      >
                        {profile.followUpStatus}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Next Follow-up Date
                  </label>
                  {isEditingInfo ? (
                    <div className="relative">
                      <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="date"
                        value={nextFollowUpDate}
                        onChange={(e) => setNextFollowUpDate(e.target.value)}
                        className={`${inputBase} pl-9 pr-3 py-2 ${inputBorder}`}
                      />
                    </div>
                  ) : (
                    <div className={`${readOnlyField} px-3 py-2 gap-2`}>
                      <Calendar className="w-4 h-4 text-amber-500 shrink-0" />
                      <span
                        className={
                          profile.nextFollowUpDate
                            ? 'font-mono font-semibold text-amber-700'
                            : 'text-slate-400 italic'
                        }
                      >
                        {profile.nextFollowUpDate || 'None scheduled'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {isEditingInfo && (
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Remarks / Latest Follow-up Discussion Notes
                  </label>
                  <textarea
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    rows={2}
                    placeholder="Key points from the call/meeting, client objections, next steps..."
                    className={`${inputBase} px-3 py-2 ${inputBorder}`}
                  />
                </div>
              )}
            </div>

            {/* Inline Edit Save/Cancel Bar */}
            {isEditingInfo && (
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  disabled={isSavingInfo}
                  onClick={() => {
                    syncFormFieldsFromCustomer(profile);
                    setEditErrors({});
                    setIsEditingInfo(false);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-slate-100 rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingInfo}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-sm disabled:opacity-50 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingInfo ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            )}
          </form>

          {/* SECTION D: ASSIGNMENT INFORMATION */}
          <div className="p-4 rounded-2xl bg-blue-50/50 border border-blue-200/70 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Users className="w-4 h-4 text-[#2563EB]" />
                <h3 className="text-xs font-bold text-[#0F172A] uppercase tracking-wider">
                  Assignment Information
                </h3>
                {isAssignedToCurrentUser && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                    Assigned to You
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium text-[#64748B]">
                Source:{' '}
                <strong className="text-[#0F172A]">
                  {profile.sourceType === 'excel_import' ? 'Excel Import' : 'Manual Registration'}
                </strong>
              </span>
            </div>

            {/* Assigned Employee Card */}
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white border border-blue-200/60">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#0F2A4A] text-white flex items-center justify-center font-bold text-sm shrink-0">
                  {profile.assignedToName
                    ? profile.assignedToName.charAt(0).toUpperCase()
                    : '?'}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0F172A] truncate">
                    {profile.assignedToName || 'Unassigned'}
                  </div>
                  <div className="text-[11px] text-[#64748B] truncate">
                    {profile.assignedToUsername
                      ? `@${profile.assignedToUsername} • Assigned BDA Owner`
                      : 'No BDA employee assigned yet'}
                  </div>
                </div>
              </div>
              <span
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border shrink-0 ${
                  profile.assignedToName
                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {profile.assignedToName ? 'Assigned' : 'Unassigned'}
              </span>
            </div>

            {/* Manager / Authorized Reassignment Controls */}
            {canManageAssignment && onReassign && teamMembers.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={selectedAssignee}
                  onChange={(e) => setSelectedAssignee(e.target.value)}
                  className="flex-1 min-w-[210px] px-3 py-2 text-xs font-medium bg-white border border-[#E2E8F0] rounded-xl text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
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
                  disabled={isReassigning || selectedAssignee === (profile.assignedTo || '')}
                  onClick={handleUpdateAssignment}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl disabled:opacity-45 transition-colors shadow-sm"
                >
                  {isReassigning ? 'Updating...' : 'Update Assignment'}
                </button>
              </div>
            )}

            {/* Assignment History */}
            {assignmentHistory.length > 0 && (
              <div className="pt-2.5 border-t border-blue-200/60 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                  <History className="w-3.5 h-3.5" />
                  Assignment History
                </div>
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {assignmentHistory.map((h) => (
                    <div
                      key={h.id}
                      className="text-[11px] text-[#64748B] flex items-center justify-between gap-2 bg-white px-3 py-1.5 rounded-lg border border-slate-100"
                    >
                      <span className="truncate">
                        <strong className="text-[#0F172A]">
                          {h.newAssigneeName || 'Unassigned'}
                        </strong>
                        {h.previousAssigneeName && (
                          <span> (from {h.previousAssigneeName})</span>
                        )}
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold uppercase">
                          {h.assignmentType.replace('_', ' ')}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono shrink-0">
                        {formatISTDateTime(h.assignedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* SECTION E: FOLLOW-UP & PROGRESS HISTORY */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-[#E2E8F0] space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-bold text-[#0F172A] uppercase tracking-wider flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#2563EB]" />
                Follow-up &amp; Progress History
                <span className="px-2 py-0.5 rounded-full bg-white border border-[#E2E8F0] text-[11px] font-mono text-[#64748B]">
                  {followUps.length}
                </span>
              </h3>
              <span className="text-[11px] text-[#64748B]">Chronological activity log</span>
            </div>

            {/* Chronological Timeline List */}
            {followUps.length === 0 ? (
              <div className="p-5 rounded-xl bg-white border border-dashed border-[#E2E8F0] text-center text-xs text-[#64748B]">
                No follow-up updates or progress notes recorded yet.
              </div>
            ) : (
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {followUps.map((item, idx) => (
                  <div
                    key={item.id}
                    className="relative pl-5 border-l-2 border-blue-200"
                  >
                    <span
                      className={`absolute -left-[7px] top-3 w-3 h-3 rounded-full border-2 border-white ${
                        item.entryType === 'progress_update'
                          ? 'bg-purple-600'
                          : 'bg-[#2563EB]'
                      }`}
                    />
                    <div className="p-3.5 rounded-xl bg-white border border-[#E2E8F0] shadow-sm space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-[#0F172A]">
                            {item.authorName}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              item.entryType === 'progress_update'
                                ? 'bg-purple-50 text-purple-700 border-purple-200'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}
                          >
                            {item.entryType === 'progress_update'
                              ? 'Progress Update'
                              : item.isLegacyRemark
                              ? 'Initial Remarks'
                              : 'Follow-up'}
                          </span>
                          {item.followUpStatus && (
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getBdaStatusBadgeClass(
                                item.followUpStatus
                              )}`}
                            >
                              {item.followUpStatus}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-[#64748B]">
                          #{idx + 1} &bull; {formatISTDateTime(item.createdAt)}
                        </span>
                      </div>

                      <p className="text-xs sm:text-sm text-[#0F172A] whitespace-pre-line leading-relaxed">
                        {item.note}
                      </p>

                      {item.nextFollowUpDate && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-lg border border-amber-200">
                          <Calendar className="w-3 h-3" />
                          <span>Next Follow-up: {item.nextFollowUpDate}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Add Follow-up / Add Progress Form (Authorized Assigned Employee or BDA Manager Only) */}
            {canAddFollowUp && (
              <form
                onSubmit={handleAddFollowUpSubmit}
                className="p-4 rounded-xl bg-white border border-blue-200/80 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                    <MessageSquarePlus className="w-4 h-4 text-[#2563EB]" />
                    <span>Add Follow-up / Progress Update</span>
                  </div>

                  {/* Entry Type Toggle */}
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setEntryType('follow_up')}
                      className={`px-2.5 py-1 rounded-md transition-colors ${
                        entryType === 'follow_up'
                          ? 'bg-white text-[#2563EB] shadow-sm'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      Follow-up
                    </button>
                    <button
                      type="button"
                      onClick={() => setEntryType('progress_update')}
                      className={`px-2.5 py-1 rounded-md transition-colors ${
                        entryType === 'progress_update'
                          ? 'bg-white text-purple-700 shadow-sm'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      Progress Note
                    </button>
                  </div>
                </div>

                <div>
                  <textarea
                    value={followUpNote}
                    onChange={(e) => setFollowUpNote(e.target.value)}
                    rows={3}
                    placeholder={
                      entryType === 'progress_update'
                        ? 'Record progress milestones, technical clarifications, demo outcomes, or quotation progress...'
                        : 'Log call summary, client response, objections, or agreed next steps...'
                    }
                    className={`${inputBase} px-3 py-2 ${inputBorder}`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                      Update Follow-up Status
                    </label>
                    <select
                      value={followUpNextStatus}
                      onChange={(e) => setFollowUpNextStatus(e.target.value as BdaStatus)}
                      className={`${inputBase} px-3 py-1.5 text-xs font-medium ${inputBorder}`}
                    >
                      {BDA_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                      Next Follow-up Date
                    </label>
                    <input
                      type="date"
                      value={followUpNextDate}
                      onChange={(e) => setFollowUpNextDate(e.target.value)}
                      className={`${inputBase} px-3 py-1.5 text-xs ${inputBorder}`}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end pt-1">
                  <button
                    type="submit"
                    disabled={isAddingFollowUp || !followUpNote.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-sm disabled:opacity-50 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {isAddingFollowUp
                        ? 'Adding...'
                        : entryType === 'progress_update'
                        ? 'Add Progress Update'
                        : 'Add Follow-up'}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Audit Attribution Footer */}
          <div className="p-3 rounded-xl bg-slate-50 border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
            <div>
              <span>Created by: </span>
              <strong className="text-[#0F172A] font-semibold">
                {profile.creatorName || profile.creatorUsername || 'System'}
              </strong>
              <span> on {formatISTDateTime(profile.createdAt)}</span>
            </div>
            {profile.updatedAt && (
              <div>
                <span>Last updated: </span>
                <strong className="text-[#0F172A] font-semibold">
                  {profile.updaterName || profile.updaterUsername || 'System'}
                </strong>
                <span> on {formatISTDateTime(profile.updatedAt)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-[#E2E8F0] bg-slate-50 shrink-0">
          <span className="text-[11px] font-mono text-slate-400 truncate max-w-[260px]">
            ID: {profile.id}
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
