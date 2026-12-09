import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Calendar,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { api } from '../../lib/api';
import type {
  BdaCustomer,
  BdaSummary,
  BdaPermissions,
  BdaConfigResponse,
  BdaTeamMemberConfig,
  CreateCustomerPayload,
} from '../../types/bda';
import { BdaOverviewCards } from '../../components/bda/BdaOverviewCards';
import { BdaExcelToolbar } from '../../components/bda/BdaExcelToolbar';
import { CustomerTable } from '../../components/bda/CustomerTable';
import { CustomerFormModal } from '../../components/bda/CustomerFormModal';
import { CustomerDetailsModal } from '../../components/bda/CustomerDetailsModal';
import { BdaImportModal } from '../../components/bda/BdaImportModal';
import { BdaAssignmentConfigModal } from '../../components/bda/BdaAssignmentConfigModal';
import { BdaAccessModal } from '../../components/bda/BdaAccessModal';
import { MeetingScheduleTab } from '../../components/bda/MeetingScheduleTab';

export const BdaWorkspacePage: React.FC = () => {
  const { currentUser, isAdmin } = useAuth();
  const { refreshData: refreshDataContext } = useData();

  // Role & capability permissions fetched from backend
  const [permissions, setPermissions] = useState<BdaPermissions | null>(null);
  const [isLoadingPermissions, setIsLoadingPermissions] = useState(true);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  // Two Main Tabs inside existing BDA Workspace
  const [activeTab, setActiveTab] = useState<'enquiries' | 'meetings'>(
    isAdmin ? 'meetings' : 'enquiries'
  );

  // Team members (for assignment dropdowns & manager filter)
  const [teamMembers, setTeamMembers] = useState<BdaTeamMemberConfig[]>([]);

  // Customer Enquiries State
  const [summary, setSummary] = useState<BdaSummary | null>(null);
  const [customers, setCustomers] = useState<BdaCustomer[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [isLoadingCustomers, setIsLoadingCustomers] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Filters, Sorting & Pagination
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [leadSourceFilter, setLeadSourceFilter] = useState('all');
  const [assignedToFilter, setAssignedToFilter] = useState('all');
  const [sortBy, setSortBy] = useState<string>('enquiryDate');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    totalCount: 0,
    totalPages: 1,
  });

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [viewingCustomer, setViewingCustomer] = useState<BdaCustomer | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [isAccessModalOpen, setIsAccessModalOpen] = useState(false);
  const [deletingCustomer, setDeletingCustomer] = useState<BdaCustomer | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Toast / feedback message
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  }, []);

  // Load backend permissions
  const fetchPermissions = useCallback(async () => {
    setIsLoadingPermissions(true);
    setPermissionError(null);
    try {
      const perms = await api.get<BdaPermissions>('/bda/permissions');
      setPermissions(perms);
      if (perms.isAdminMeetingOnly || !perms.canAccessEnquiries) {
        setActiveTab('meetings');
      }
    } catch (err: any) {
      setPermissionError(err?.message || 'Unable to verify BDA workspace permissions.');
    } finally {
      setIsLoadingPermissions(false);
    }
  }, []);

  useEffect(() => {
    fetchPermissions();
  }, [fetchPermissions]);

  // Fetch team members for assignment dropdowns (BDA members/managers only, NEVER for Admin)
  const fetchTeamConfig = useCallback(async () => {
    if (!permissions?.canAccessEnquiries) return;
    try {
      const cfg = await api.get<BdaConfigResponse>('/bda/config');
      setTeamMembers(cfg.members || []);
    } catch {
      // Non-critical if user cannot load full team config
    }
  }, [permissions?.canAccessEnquiries]);

  useEffect(() => {
    fetchTeamConfig();
  }, [fetchTeamConfig]);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [statusFilter, projectFilter, leadSourceFilter, assignedToFilter]);

  // Fetch summary (BDA members/managers only)
  const fetchSummary = useCallback(async () => {
    if (!permissions?.canAccessEnquiries) return;
    try {
      setIsLoadingSummary(true);
      const data = await api.get<BdaSummary>('/bda/summary');
      setSummary(data);
    } catch (err: any) {
      console.error('Failed to load BDA summary:', err);
    } finally {
      setIsLoadingSummary(false);
    }
  }, [permissions?.canAccessEnquiries]);

  // Fetch customers (BDA members/managers only)
  const fetchCustomers = useCallback(async () => {
    if (!permissions?.canAccessEnquiries) return;
    try {
      setIsLoadingCustomers(true);
      const res = await api.get<{ items: BdaCustomer[]; pagination: any }>('/bda/customers', {
        search: debouncedSearch,
        status: statusFilter,
        projectId: projectFilter,
        leadSource: leadSourceFilter,
        assignedTo:
          permissions.canViewAllCustomers || permissions.isBdaManager
            ? assignedToFilter
            : undefined,
        sortBy,
        sortOrder,
        page,
        limit,
      });

      setCustomers(res.items || []);
      if (res.pagination) {
        setPagination(res.pagination);
      }
    } catch (err: any) {
      console.error('Failed to fetch customers:', err);
      showToast('error', err.message || 'Failed to load customer directory');
    } finally {
      setIsLoadingCustomers(false);
    }
  }, [
    permissions?.canAccessEnquiries,
    permissions?.canViewAllCustomers,
    permissions?.isBdaManager,
    debouncedSearch,
    statusFilter,
    projectFilter,
    leadSourceFilter,
    assignedToFilter,
    sortBy,
    sortOrder,
    page,
    limit,
    showToast,
  ]);

  useEffect(() => {
    if (permissions?.canAccessEnquiries) {
      fetchSummary();
    }
  }, [permissions?.canAccessEnquiries, fetchSummary]);

  useEffect(() => {
    if (permissions?.canAccessEnquiries) {
      fetchCustomers();
    }
  }, [permissions?.canAccessEnquiries, fetchCustomers]);

  // Checkbox selection handlers
  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    if (customers.length === 0) return;
    const allSelectedOnPage = customers.every((c) => selectedIds.includes(c.id));
    if (allSelectedOnPage) {
      const pageIds = new Set(customers.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIds.has(id)));
    } else {
      const pageIds = customers.map((c) => c.id);
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  // Permission helpers matching backend granular permissions
  const canEdit = (customer: BdaCustomer) => {
    if (!permissions?.canAccessEnquiries) return false;
    if (permissions.canEditCustomers === false) return false;
    if (permissions.canViewAllCustomers) return true;
    if (customer.assignedTo) return customer.assignedTo === currentUser?.id;
    return customer.createdBy === currentUser?.id;
  };

  const canDelete = (customer: BdaCustomer) => {
    if (!permissions?.canAccessEnquiries) return false;
    if (permissions.canDeleteCustomers === false) return false;
    if (permissions.canViewAllCustomers) return true;
    if (customer.assignedTo) return customer.assignedTo === currentUser?.id;
    return customer.createdBy === currentUser?.id;
  };

  // CRUD Handlers
  const handleCreateCustomer = async (data: CreateCustomerPayload) => {
    await api.post('/bda/customers', data);
    showToast('success', 'Customer enquiry registered successfully');
    fetchSummary();
    fetchCustomers();
    refreshDataContext();
  };

  const handleProfileUpdated = (updated: BdaCustomer) => {
    setViewingCustomer(updated);
    setCustomers((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
    fetchSummary();
    fetchCustomers();
    refreshDataContext();
  };

  const handleReassignCustomer = async (
    customerId: string,
    newAssigneeId: string | null
  ): Promise<BdaCustomer> => {
    const updated = await api.post<BdaCustomer>(`/bda/customers/${customerId}/assign`, {
      assignedTo: newAssigneeId,
    });
    showToast('success', 'Customer assignment updated');
    setViewingCustomer(updated);
    fetchSummary();
    fetchCustomers();
    return updated;
  };

  const handleSortChange = (field: string) => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
    setPage(1);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingCustomer) return;
    try {
      setIsDeleting(true);
      await api.delete(`/bda/customers/${deletingCustomer.id}`);
      showToast('success', 'Customer record deleted');
      setDeletingCustomer(null);
      setSelectedIds((prev) => prev.filter((id) => id !== deletingCustomer.id));
      fetchSummary();
      fetchCustomers();
    } catch (err: any) {
      showToast('error', err.message || 'Failed to delete customer record');
    } finally {
      setIsDeleting(false);
    }
  };

  // Export handlers
  const handleExportAll = async () => {
    try {
      setIsExporting(true);
      await api.downloadBlob('/bda/export', 'BDA_Customers_All.xlsx');
      showToast('success', 'Exported customer records');
    } catch (err: any) {
      showToast('error', err.message || 'Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportFiltered = async () => {
    try {
      setIsExporting(true);
      const params = new URLSearchParams();
      if (debouncedSearch) params.append('search', debouncedSearch);
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (projectFilter !== 'all') params.append('projectId', projectFilter);
      if (leadSourceFilter !== 'all') params.append('leadSource', leadSourceFilter);

      const qs = params.toString() ? `?${params.toString()}` : '';
      await api.downloadBlob(`/bda/export${qs}`, 'BDA_Customers_Filtered.xlsx');
      showToast('success', 'Exported filtered customer list');
    } catch (err: any) {
      showToast('error', err.message || 'Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportSelected = async () => {
    if (selectedIds.length === 0) return;
    try {
      setIsExporting(true);
      await api.postDownloadBlob(
        '/bda/export',
        { customerIds: selectedIds },
        `BDA_Customers_Selected_${selectedIds.length}.xlsx`
      );
      showToast('success', `Exported ${selectedIds.length} selected records`);
    } catch (err: any) {
      showToast('error', err.message || 'Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  if (isLoadingPermissions) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
        <div className="w-7 h-7 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin" />
        <span className="text-sm font-medium">Loading BDA Workspace...</span>
      </div>
    );
  }

  if (permissionError || !permissions) {
    return (
      <div className="p-6 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-3">
        <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
        <div>
          <h2 className="font-bold text-sm">Access Restricted</h2>
          <p className="text-xs mt-0.5">
            {permissionError || 'You do not have permission to access the BDA workspace.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl text-sm font-medium transition-all ${
            toast.type === 'success'
              ? 'bg-emerald-600 text-white'
              : 'bg-red-600 text-white'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[#E2E8F0]">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight">
              BDA Customer &amp; Project Workspace
            </h1>
            {permissions.canAccessEnquiries && activeTab === 'enquiries' && (
              <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 shadow-2xs">
                {pagination.totalCount} {pagination.totalCount === 1 ? 'Enquiry' : 'Enquiries'}
              </span>
            )}
            {permissions.departmentRole === 'department_manager' && !isAdmin && currentUser?.role === 'employee' && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200">
                <ShieldCheck className="w-3.5 h-3.5" />
                BDA Department Manager
              </span>
            )}
            {permissions.isAdminMeetingOnly && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-200">
                <ShieldCheck className="w-3.5 h-3.5" />
                Meeting Schedule Access
              </span>
            )}
          </div>
          <p className="text-sm sm:text-base text-[#64748B] font-medium mt-1">
            {permissions.isAdminMeetingOnly
              ? 'Shared BDA department meeting schedule — view and create client meetings'
              : 'Business Development CRM, customer enquiries, Excel lead assignment, and shared meeting schedule'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {permissions.canManageAccess && (
            <button
              type="button"
              onClick={() => setIsAccessModalOpen(true)}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white shadow-sm transition-colors shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Manage BDA Access</span>
            </button>
          )}

          {permissions.canAccessEnquiries && activeTab === 'enquiries' && (
            <button
              type="button"
              onClick={() => {
                fetchSummary();
                fetchCustomers();
              }}
              disabled={isLoadingCustomers}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] shadow-sm transition-colors shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCustomers ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Workspace Tabs: Customer Enquiries & Meeting Schedule */}
      <div className="flex items-center gap-2 border-b border-[#E2E8F0]">
        {permissions.canAccessEnquiries && (
          <button
            type="button"
            onClick={() => setActiveTab('enquiries')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-bold border-b-2 transition-all -mb-px ${
              activeTab === 'enquiries'
                ? 'border-[#2563EB] text-[#2563EB]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Customer Enquiries</span>
          </button>
        )}

        {permissions.canAccessMeetings && (
          <button
            type="button"
            onClick={() => setActiveTab('meetings')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-bold border-b-2 transition-all -mb-px ${
              activeTab === 'meetings'
                ? 'border-[#2563EB] text-[#2563EB]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>Meeting Schedule</span>
          </button>
        )}
      </div>

      {/* TAB 1: CUSTOMER ENQUIRIES (BDA Employees & Managers Only) */}
      {activeTab === 'enquiries' && permissions.canAccessEnquiries && (
        <>
          <BdaOverviewCards
            summary={summary}
            activeStatusFilter={statusFilter}
            onSelectStatus={(st) => setStatusFilter(st)}
            isLoading={isLoadingSummary}
          />

          <BdaExcelToolbar
            search={search}
            onSearchChange={setSearch}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            projectFilter={projectFilter}
            onProjectFilterChange={setProjectFilter}
            leadSourceFilter={leadSourceFilter}
            onLeadSourceFilterChange={setLeadSourceFilter}
            assignedToFilter={assignedToFilter}
            onAssignedToFilterChange={setAssignedToFilter}
            teamMembers={teamMembers}
            canViewAllCustomers={Boolean(permissions.canViewAllCustomers)}
            canAddCustomers={permissions.canAddCustomers !== false}
            canExportExcel={permissions.canExportExcel !== false}
            canUploadExcel={permissions.canUploadExcel}
            canManageConfig={permissions.canManageConfig}
            onOpenConfig={() => setIsConfigModalOpen(true)}
            selectedCount={selectedIds.length}
            onExportAll={handleExportAll}
            onExportFiltered={handleExportFiltered}
            onExportSelected={handleExportSelected}
            onOpenImport={() => setIsImportModalOpen(true)}
            onOpenAddCustomer={() => setIsAddModalOpen(true)}
            isExporting={isExporting}
          />

          <CustomerTable
            customers={customers}
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
            onToggleSelectAll={handleToggleSelectAll}
            onViewCustomer={setViewingCustomer}
            onDeleteCustomer={setDeletingCustomer}
            onAddNew={() => setIsAddModalOpen(true)}
            canAddCustomers={permissions.canAddCustomers !== false}
            isLoading={isLoadingCustomers}
            pagination={pagination}
            onPageChange={setPage}
            canDeleteCustomer={canDelete}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSortChange={handleSortChange}
          />
        </>
      )}

      {/* TAB 2: SHARED MEETING SCHEDULE (BDA Employees, Managers & Admin) */}
      {activeTab === 'meetings' && permissions.canAccessMeetings && (
        <MeetingScheduleTab
          isAdminMeetingOnly={permissions.isAdminMeetingOnly}
          isBdaManager={permissions.isBdaManager}
          canCreateMeetings={permissions.canCreateMeetings !== false}
          canManageMeetings={Boolean(permissions.canManageMeetings)}
          linkableCustomers={permissions.canAccessEnquiries ? customers : []}
          onNotify={showToast}
        />
      )}

      {/* BDA Employee Access Modal (Available to both Admin and BDA Manager) */}
      {permissions.canManageAccess && (
        <BdaAccessModal
          isOpen={isAccessModalOpen}
          onClose={() => setIsAccessModalOpen(false)}
          onAccessUpdated={() => {
            fetchPermissions();
            fetchTeamConfig();
            refreshDataContext();
          }}
        />
      )}

      {/* MODALS (BDA Customer Enquiries Only — Never mounted for Admin) */}
      {permissions.canAccessEnquiries && (
        <>
          <CustomerFormModal
            isOpen={isAddModalOpen}
            onClose={() => setIsAddModalOpen(false)}
            onSubmit={handleCreateCustomer}
            title="Register New Customer Enquiry"
            canAssign={permissions.canAssignCustomers}
            teamMembers={teamMembers}
          />

          {viewingCustomer && (
            <CustomerDetailsModal
              key={viewingCustomer.id}
              isOpen={true}
              onClose={() => setViewingCustomer(null)}
              customer={viewingCustomer}
              onCustomerUpdated={handleProfileUpdated}
              onDeleteCustomer={setDeletingCustomer}
              canEditFallback={canEdit(viewingCustomer)}
              canReassignFallback={Boolean(permissions.canReassignCustomers)}
              canDeleteFallback={canDelete(viewingCustomer)}
              teamMembers={teamMembers}
              onReassign={handleReassignCustomer}
            />
          )}

          {permissions.canUploadExcel && (
            <BdaImportModal
              isOpen={isImportModalOpen}
              onClose={() => setIsImportModalOpen(false)}
              onSuccess={() => {
                fetchSummary();
                fetchCustomers();
              }}
            />
          )}

          {permissions.canManageConfig && (
            <BdaAssignmentConfigModal
              isOpen={isConfigModalOpen}
              onClose={() => setIsConfigModalOpen(false)}
              onOpenAccessModal={() => {
                setIsConfigModalOpen(false);
                setIsAccessModalOpen(true);
              }}
              onConfigUpdated={() => {
                fetchPermissions();
                fetchTeamConfig();
              }}
            />
          )}

          {deletingCustomer && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
              <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl p-6 space-y-4">
                <h3 className="text-base font-bold text-[#0F172A]">
                  Delete Customer Record?
                </h3>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  Are you sure you want to permanently delete the enquiry record for{' '}
                  <strong className="text-[#0F172A]">
                    &ldquo;{deletingCustomer.customerName}&rdquo;
                  </strong>
                  ? This action cannot be undone.
                </p>
                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeletingCustomer(null)}
                    disabled={isDeleting}
                    className="px-3.5 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-slate-100 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteConfirm}
                    disabled={isDeleting}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs disabled:opacity-50"
                  >
                    {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
