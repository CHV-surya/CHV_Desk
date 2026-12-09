import React, { useState, useCallback } from 'react';
import {
  Wallet,
  SlidersHorizontal,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import { MonthlyPaymentsTab } from '../../components/payments/MonthlyPaymentsTab';
import { ManageRecordsTab } from '../../components/payments/ManageRecordsTab';

export const Payments: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'monthly' | 'manage'>('monthly');
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  }, []);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl text-sm font-medium ${
            toast.type === 'success'
              ? 'bg-emerald-600 text-white'
              : 'bg-rose-600 text-white'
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
              Payments &amp; Monthly Finance
            </h1>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-blue-50 text-[#2563EB] border border-blue-200">
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin Only
            </span>
          </div>
          <p className="text-sm sm:text-base text-[#64748B] font-medium mt-1">
            Track monthly client payments received, employee salaries, expenses, and remaining monthly budget
          </p>
        </div>
      </div>

      {/* Two Main Tabs: Monthly Payments & Manage Records */}
      <div className="flex items-center gap-2 border-b border-[#E2E8F0]">
        <button
          type="button"
          onClick={() => setActiveTab('monthly')}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-bold border-b-2 transition-all -mb-px ${
            activeTab === 'monthly'
              ? 'border-[#2563EB] text-[#2563EB]'
              : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>Monthly Payments</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('manage')}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-bold border-b-2 transition-all -mb-px ${
            activeTab === 'manage'
              ? 'border-[#2563EB] text-[#2563EB]'
              : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Manage Records</span>
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'monthly' ? (
        <MonthlyPaymentsTab onNotify={showToast} refreshSignal={refreshSignal} />
      ) : (
        <ManageRecordsTab
          onNotify={showToast}
          onMasterDataChanged={() => setRefreshSignal((n) => n + 1)}
        />
      )}
    </div>
  );
};
