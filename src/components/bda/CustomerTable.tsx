import React from 'react';
import {
  Eye,
  Trash2,
  Phone,
  Mail,
  FolderKanban,
  ChevronLeft,
  ChevronRight,
  Plus,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Building2,
} from 'lucide-react';
import type { BdaCustomer } from '../../types/bda';

interface CustomerTableProps {
  customers: BdaCustomer[];
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onViewCustomer: (customer: BdaCustomer) => void;
  onDeleteCustomer: (customer: BdaCustomer) => void;
  onAddNew: () => void;
  canAddCustomers?: boolean;
  isLoading?: boolean;
  pagination: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
  };
  onPageChange: (page: number) => void;
  canDeleteCustomer: (customer: BdaCustomer) => boolean;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSortChange?: (field: string) => void;
}

export const getBdaStatusBadgeClass = (status: string): string => {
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

export const CustomerTable: React.FC<CustomerTableProps> = ({
  customers,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onViewCustomer,
  onDeleteCustomer,
  onAddNew,
  canAddCustomers = true,
  isLoading = false,
  pagination,
  onPageChange,
  canDeleteCustomer,
  sortBy = 'enquiryDate',
  sortOrder = 'desc',
  onSortChange,
}) => {
  const allSelected =
    customers.length > 0 && customers.every((c) => selectedIds.includes(c.id));
  const someSelected =
    customers.some((c) => selectedIds.includes(c.id)) && !allSelected;

  const renderSortIcon = (field: string) => {
    if (!onSortChange) return null;
    if (sortBy !== field) {
      return <ArrowUpDown className="w-3.5 h-3.5 opacity-50" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-blue-300" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-blue-300" />
    );
  };

  return (
    <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden flex flex-col">
      {/* Simplified Table Container */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#0F2A4A] text-white">
              {/* Selection Checkbox Column (Preserves Export Selected) */}
              <th className="py-3.5 px-4 w-11 text-center">
                <input
                  type="checkbox"
                  aria-label="Select all customers on page"
                  checked={allSelected}
                  ref={(input) => {
                    if (input) input.indeterminate = someSelected;
                  }}
                  onChange={onToggleSelectAll}
                  className="rounded border-slate-400 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
              </th>

              {/* Column 1: Customer / Company */}
              <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">
                {onSortChange ? (
                  <button
                    type="button"
                    onClick={() => onSortChange('customerName')}
                    className="inline-flex items-center gap-1.5 uppercase tracking-wider hover:text-blue-200 transition-colors"
                  >
                    <span>Customer / Company</span>
                    {renderSortIcon('customerName')}
                  </button>
                ) : (
                  'Customer / Company'
                )}
              </th>

              {/* Column 2: Contact Information */}
              <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">
                Contact Information
              </th>

              {/* Column 3: Status */}
              <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">
                {onSortChange ? (
                  <button
                    type="button"
                    onClick={() => onSortChange('followUpStatus')}
                    className="inline-flex items-center gap-1.5 uppercase tracking-wider hover:text-blue-200 transition-colors"
                  >
                    <span>Status</span>
                    {renderSortIcon('followUpStatus')}
                  </button>
                ) : (
                  'Status'
                )}
              </th>

              {/* Column 4: Actions */}
              <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px] text-right">
                Actions
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-slate-400">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                    <span className="text-xs">Loading customer directory...</span>
                  </div>
                </td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-16 text-center">
                  <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                    <div className="p-3 bg-blue-50 text-[#2563EB] rounded-2xl mb-3">
                      <FolderKanban className="w-8 h-8" />
                    </div>
                    <h3 className="font-bold text-[#0F172A] text-base">
                      No Customer Enquiries Found
                    </h3>
                    <p className="text-xs text-[#64748B] mt-1 mb-4">
                      Get started by registering a prospective customer enquiry or clear your active filters.
                    </p>
                    {canAddCustomers && (
                      <button
                        type="button"
                        onClick={onAddNew}
                        className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-sm transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        Register New Customer
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              customers.map((c, idx) => {
                const isSelected = selectedIds.includes(c.id);
                const isEven = idx % 2 === 0;

                return (
                  <tr
                    key={c.id}
                    onClick={() => onViewCustomer(c)}
                    className={`cursor-pointer transition-colors hover:bg-blue-50/60 group ${
                      isSelected
                        ? 'bg-blue-50/70'
                        : isEven
                        ? 'bg-white'
                        : 'bg-slate-50/40'
                    }`}
                  >
                    {/* Checkbox */}
                    <td
                      className="py-3.5 px-4 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Select ${c.customerName}`}
                        checked={isSelected}
                        onChange={() => onToggleSelect(c.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                    </td>

                    {/* 1. Customer / Company */}
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[#0F172A] text-sm group-hover:text-[#2563EB] transition-colors">
                        {c.customerName}
                      </div>
                      {c.companyName && (
                        <div className="flex items-center gap-1.5 text-xs text-[#64748B] mt-0.5 truncate max-w-[280px]">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{c.companyName}</span>
                        </div>
                      )}
                    </td>

                    {/* 2. Contact Information */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-1.5 text-[#0F172A]">
                        <Phone className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                        <span className="font-mono text-xs sm:text-sm font-semibold">
                          {c.phoneNumber}
                        </span>
                      </div>
                      {c.email && (
                        <div className="flex items-center gap-1.5 text-[#64748B] text-xs truncate max-w-[260px] mt-0.5">
                          <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{c.email}</span>
                        </div>
                      )}
                    </td>

                    {/* 3. Status */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-3 py-1 rounded-full text-xs font-bold border ${getBdaStatusBadgeClass(
                          c.followUpStatus
                        )}`}
                      >
                        {c.followUpStatus}
                      </span>
                    </td>

                    {/* 4. Actions */}
                    <td
                      className="py-3.5 px-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewCustomer(c)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#2563EB] bg-blue-50 hover:bg-blue-100 border border-blue-200/80 transition-colors"
                          title="Open detailed customer profile"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View Profile</span>
                        </button>
                        {canDeleteCustomer(c) && (
                          <button
                            type="button"
                            onClick={() => onDeleteCustomer(c)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            title="Delete customer record"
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

      {/* Pagination Footer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 border-t border-[#E2E8F0] bg-slate-50/70 text-xs text-[#64748B]">
        <div>
          Showing{' '}
          <strong className="text-[#0F172A]">
            {customers.length === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1}
          </strong>{' '}
          to{' '}
          <strong className="text-[#0F172A]">
            {Math.min(pagination.page * pagination.limit, pagination.totalCount)}
          </strong>{' '}
          of <strong className="text-[#0F172A]">{pagination.totalCount}</strong>{' '}
          {pagination.totalCount === 1 ? 'enquiry' : 'enquiries'}
          <span className="hidden sm:inline text-slate-400 ml-2">
            &bull; Click any customer row to open full profile
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={pagination.page <= 1}
            onClick={() => onPageChange(pagination.page - 1)}
            className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-2 font-semibold text-[#0F172A]">
            {pagination.page} / {pagination.totalPages}
          </span>
          <button
            type="button"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => onPageChange(pagination.page + 1)}
            className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
