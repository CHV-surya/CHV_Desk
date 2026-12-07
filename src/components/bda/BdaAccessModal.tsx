import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  UserPlus,
  Users,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Upload,
  Trash2,
  Eye,
  EyeOff,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type {
  BdaAccessDirectoryResponse,
  BdaAccessMember,
  BdaAvailableEmployee,
} from '../../types/bda';

interface BdaAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAccessUpdated: () => void;
}

export const BdaAccessModal: React.FC<BdaAccessModalProps> = ({
  isOpen,
  onClose,
  onAccessUpdated,
}) => {
  const { currentUser } = useAuth();

  const [addMode, setAddMode] = useState<'existing' | 'new'>('existing');
  const [members, setMembers] = useState<BdaAccessMember[]>([]);
  const [availableEmployees, setAvailableEmployees] = useState<BdaAvailableEmployee[]>([]);
  const [canCreateManager, setCanCreateManager] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Existing employee grant state
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [existingInRotation, setExistingInRotation] = useState(true);
  const [existingCanUpload, setExistingCanUpload] = useState(false);

  // Create new employee state
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newRole, setNewRole] = useState<'employee' | 'manager'>('employee');
  const [newInRotation, setNewInRotation] = useState(true);
  const [newCanUpload, setNewCanUpload] = useState(false);

  const loadDirectory = useCallback(async () => {
    setIsLoading(true);
    setFeedback(null);
    try {
      const data = await api.get<BdaAccessDirectoryResponse>('/bda/access');
      setMembers(data.members || []);
      setAvailableEmployees(data.availableEmployees || []);
      setCanCreateManager(Boolean(data.canCreateManager));
      if ((data.availableEmployees || []).length === 0) {
        setAddMode('new');
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to load BDA access directory.',
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadDirectory();
      setConfirmRemoveId(null);
      setSelectedUserId('');
      setEmployeeSearch('');
    }
  }, [isOpen, loadDirectory]);

  if (!isOpen) return null;

  const filteredAvailable = availableEmployees.filter((emp) => {
    const q = employeeSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      emp.fullName.toLowerCase().includes(q) ||
      emp.username.toLowerCase().includes(q) ||
      (emp.email || '').toLowerCase().includes(q) ||
      emp.departmentNames.some((d) => d.toLowerCase().includes(q))
    );
  });

  const handleGrantExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) {
      setFeedback({ type: 'error', text: 'Please select an employee to grant BDA access.' });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);
    try {
      const target = availableEmployees.find((emp) => emp.userId === selectedUserId);
      const updated = await api.post<BdaAccessDirectoryResponse>('/bda/access/assign', {
        userId: selectedUserId,
        isInRotation: existingInRotation,
        canUploadExcel: existingCanUpload,
      });

      setMembers(updated.members || []);
      setAvailableEmployees(updated.availableEmployees || []);
      setSelectedUserId('');
      setExistingInRotation(true);
      setExistingCanUpload(false);
      setFeedback({
        type: 'success',
        text: `Granted BDA access to ${target?.fullName || 'employee'}.`,
      });
      onAccessUpdated();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to grant BDA access.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!fullName.trim() || !username.trim() || password.length < 6) {
      setFeedback({
        type: 'error',
        text: 'Please provide Full Name, Username, and a Password (at least 6 characters).',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const updated = await api.post<BdaAccessDirectoryResponse>('/bda/access/create', {
        fullName: fullName.trim(),
        username: username.trim().toLowerCase(),
        email: email.trim() || null,
        password,
        role: canCreateManager ? newRole : 'employee',
        isInRotation: newInRotation,
        canUploadExcel: newCanUpload,
      });

      const createdName = fullName.trim();
      setMembers(updated.members || []);
      setAvailableEmployees(updated.availableEmployees || []);
      setFullName('');
      setUsername('');
      setEmail('');
      setPassword('');
      setNewRole('employee');
      setNewInRotation(true);
      setNewCanUpload(false);
      setFeedback({
        type: 'success',
        text: `Created account for ${createdName} and granted BDA workspace access.`,
      });
      onAccessUpdated();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to create BDA employee account.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleMemberPermission = async (
    member: BdaAccessMember,
    field: 'isInRotation' | 'canUploadExcel'
  ) => {
    if (updatingUserId) return;
    setUpdatingUserId(member.userId);
    setFeedback(null);
    try {
      const updated = await api.patch<BdaAccessDirectoryResponse>(
        `/bda/access/${member.userId}`,
        { [field]: !member[field] }
      );
      setMembers(updated.members || []);
      setAvailableEmployees(updated.availableEmployees || []);
      onAccessUpdated();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to update member permission.',
      });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRemoveAccess = async (member: BdaAccessMember) => {
    if (updatingUserId) return;
    setUpdatingUserId(member.userId);
    setFeedback(null);
    try {
      const updated = await api.delete<BdaAccessDirectoryResponse>(
        `/bda/access/${member.userId}`
      );
      setMembers(updated.members || []);
      setAvailableEmployees(updated.availableEmployees || []);
      setConfirmRemoveId(null);
      setFeedback({
        type: 'success',
        text: `Removed BDA workspace access for ${member.fullName}.`,
      });
      onAccessUpdated();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to remove BDA access.',
      });
    } finally {
      setUpdatingUserId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-150">
      <div className="relative w-full max-w-3xl bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden my-6 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-[#0F2A4A] text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-white/10 border border-white/15">
              <UserPlus className="w-5 h-5 text-blue-300" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                Manage BDA Employee Access
              </h2>
              <p className="text-xs text-blue-200/80">
                Add existing WorkTrack employees or register new staff with BDA workspace &amp; lead access
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6 overflow-y-auto flex-1">
          {feedback && (
            <div
              role="alert"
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
              <span className="text-xs">Loading BDA team access directory...</span>
            </div>
          ) : (
            <>
              {/* Section 1: Add Employee to BDA */}
              <div className="rounded-xl border border-[#E2E8F0] bg-slate-50/70 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-[#0F172A] uppercase tracking-wider flex items-center gap-1.5">
                    <UserPlus className="w-4 h-4 text-[#2563EB]" />
                    Add Employee to BDA Access
                  </h3>

                  <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setAddMode('existing')}
                      className={`px-3 py-1.5 rounded-lg transition-colors ${
                        addMode === 'existing'
                          ? 'bg-[#2563EB] text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Existing Employee ({availableEmployees.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddMode('new')}
                      className={`px-3 py-1.5 rounded-lg transition-colors ${
                        addMode === 'new'
                          ? 'bg-[#2563EB] text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Create New Employee
                    </button>
                  </div>
                </div>

                {addMode === 'existing' ? (
                  availableEmployees.length === 0 ? (
                    <div className="p-4 rounded-xl bg-white border border-slate-200 text-xs text-slate-500 flex items-center justify-between gap-3">
                      <span>All active WorkTrack employees already have BDA access.</span>
                      <button
                        type="button"
                        onClick={() => setAddMode('new')}
                        className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white font-semibold hover:bg-blue-700 shrink-0"
                      >
                        Create New Employee
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleGrantExisting} className="space-y-3.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={employeeSearch}
                            onChange={(e) => setEmployeeSearch(e.target.value)}
                            placeholder="Filter employees by name or dept..."
                            className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>

                        <select
                          value={selectedUserId}
                          onChange={(e) => setSelectedUserId(e.target.value)}
                          required
                          className="w-full px-3 py-2 text-xs font-semibold bg-white text-slate-800 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        >
                          <option value="">Select employee to grant BDA access...</option>
                          {filteredAvailable.map((emp) => (
                            <option key={emp.userId} value={emp.userId}>
                              {emp.fullName} (@{emp.username})
                              {emp.departmentNames.length > 0
                                ? ` — ${emp.departmentNames.join(', ')}`
                                : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={existingInRotation}
                              onChange={(e) => setExistingInRotation(e.target.checked)}
                              className="w-4 h-4 rounded border-slate-300 text-[#2563EB] cursor-pointer"
                            />
                            <span>Include in Lead Rotation (like Ashwini / Navya)</span>
                          </label>

                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={existingCanUpload}
                              onChange={(e) => setExistingCanUpload(e.target.checked)}
                              className="w-4 h-4 rounded border-slate-300 text-emerald-600 cursor-pointer"
                            />
                            <span>Excel Upload Access</span>
                          </label>
                        </div>

                        <button
                          type="submit"
                          disabled={isSubmitting || !selectedUserId}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-sm disabled:opacity-50 transition-colors"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>{isSubmitting ? 'Granting...' : 'Grant BDA Access'}</span>
                        </button>
                      </div>
                    </form>
                  )
                ) : (
                  <form onSubmit={handleCreateNew} className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          Full Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="e.g. Priya Sharma"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          Username <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="e.g. priya.bda"
                          className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          Email (Optional)
                        </label>
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="priya@company.com"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          Initial Password <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Minimum 6 characters"
                            className="w-full pl-3 pr-9 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                            aria-label="Toggle password visibility"
                          >
                            {showPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {canCreateManager && (
                      <div className="flex items-center gap-3 text-xs">
                        <span className="font-bold text-slate-600 uppercase text-[11px]">
                          Account Role:
                        </span>
                        <select
                          value={newRole}
                          onChange={(e) => setNewRole(e.target.value as 'employee' | 'manager')}
                          className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        >
                          <option value="employee">BDA Employee (like Ashwini)</option>
                          <option value="manager">BDA Manager (like Navya / Sanjay)</option>
                        </select>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newInRotation}
                            onChange={(e) => setNewInRotation(e.target.checked)}
                            className="w-4 h-4 rounded border-slate-300 text-[#2563EB] cursor-pointer"
                          />
                          <span>Include in Lead Rotation</span>
                        </label>

                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newCanUpload}
                            onChange={(e) => setNewCanUpload(e.target.checked)}
                            className="w-4 h-4 rounded border-slate-300 text-emerald-600 cursor-pointer"
                          />
                          <span>Excel Upload Access</span>
                        </label>
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-sm disabled:opacity-50 transition-colors"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>{isSubmitting ? 'Creating...' : 'Create & Grant Access'}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Section 2: Current BDA Access Members */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-[#0F172A] uppercase tracking-wider flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#2563EB]" />
                    Current BDA Workspace Members ({members.length})
                  </h3>
                  <span className="text-[11px] text-slate-500 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    Changes take effect immediately
                  </span>
                </div>

                <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#0F2A4A] text-white">
                          <th className="py-2.5 px-3.5 font-semibold">Employee</th>
                          <th className="py-2.5 px-3 font-semibold">Role</th>
                          <th className="py-2.5 px-3 font-semibold text-center">Lead Rotation</th>
                          <th className="py-2.5 px-3 font-semibold text-center">Excel Upload</th>
                          <th className="py-2.5 px-3.5 font-semibold text-right">Access</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {members.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-slate-400">
                              No employees currently assigned to BDA.
                            </td>
                          </tr>
                        ) : (
                          members.map((m) => {
                            const isSelf = m.userId === currentUser?.id;
                            const isBusy = updatingUserId === m.userId;

                            return (
                              <tr key={m.userId} className="hover:bg-slate-50/70">
                                <td className="py-2.5 px-3.5">
                                  <div className="font-bold text-[#0F172A]">
                                    {m.fullName}
                                    {isSelf && (
                                      <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                                        You
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#64748B] font-mono">
                                    @{m.username}
                                  </div>
                                </td>

                                <td className="py-2.5 px-3">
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

                                <td className="py-2.5 px-3 text-center">
                                  <input
                                    type="checkbox"
                                    disabled={isBusy}
                                    checked={m.isInRotation}
                                    onChange={() =>
                                      handleToggleMemberPermission(m, 'isInRotation')
                                    }
                                    className="w-4 h-4 rounded border-slate-300 text-[#2563EB] cursor-pointer disabled:opacity-50"
                                  />
                                </td>

                                <td className="py-2.5 px-3 text-center">
                                  <label className="inline-flex items-center gap-1 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      disabled={isBusy}
                                      checked={m.canUploadExcel}
                                      onChange={() =>
                                        handleToggleMemberPermission(m, 'canUploadExcel')
                                      }
                                      className="w-4 h-4 rounded border-slate-300 text-emerald-600 cursor-pointer disabled:opacity-50"
                                    />
                                    <Upload className="w-3.5 h-3.5 text-slate-400" />
                                  </label>
                                </td>

                                <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                  {isSelf ? (
                                    <span className="text-[11px] text-slate-400 italic">Active</span>
                                  ) : confirmRemoveId === m.userId ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleRemoveAccess(m)}
                                        className="px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                                      >
                                        {isBusy ? '...' : 'Confirm'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setConfirmRemoveId(null)}
                                        className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setConfirmRemoveId(m.userId)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors disabled:opacity-50"
                                      title="Revoke BDA access"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>Remove</span>
                                    </button>
                                  )}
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
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-6 py-3.5 border-t border-[#E2E8F0] bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-[#0F172A] hover:bg-slate-200 rounded-xl transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
