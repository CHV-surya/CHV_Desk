import React, { useState, useEffect, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  RefreshCw,
  Building2,
  Users,
  Receipt,
  Wallet,
  Plus,
  Check,
  AlertCircle,
  TrendingUp,
  TrendingDown,
  Minus,
  History,
} from 'lucide-react';
import { api } from '../../lib/api';
import { MONTH_NAMES, formatINR, getCurrentISTPeriod, getMonthLabel } from '../../lib/payments';
import type {
  MonthlyPaymentsResponse,
  MonthlyClientPaymentRow,
  MonthlySalaryRow,
  MonthlyExpenseRow,
  MonthlyFinancialSummary,
} from '../../types/payments';

interface MonthlyPaymentsTabProps {
  onNotify: (type: 'success' | 'error', message: string) => void;
  refreshSignal?: number;
}

export const MonthlyPaymentsTab: React.FC<MonthlyPaymentsTabProps> = ({
  onNotify,
  refreshSignal = 0,
}) => {
  const currentIST = getCurrentISTPeriod();
  const [selectedYear, setSelectedYear] = useState<number>(currentIST.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentIST.month);

  const [data, setData] = useState<MonthlyPaymentsResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Local draft string maps so typing numbers feels smooth without fighting cursor/formatting
  const [clientDrafts, setClientDrafts] = useState<
    Record<string, { monthlyPayment: string; pendingAmount: string }>
  >({});
  const [clientRowErrors, setClientRowErrors] = useState<Record<string, string>>({});
  const [salaryDrafts, setSalaryDrafts] = useState<Record<string, string>>({});
  const [salaryRowErrors, setSalaryRowErrors] = useState<Record<string, string>>({});
  const [expenseDrafts, setExpenseDrafts] = useState<Record<string, string>>({});
  const [expenseRowErrors, setExpenseRowErrors] = useState<Record<string, string>>({});

  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  // Direct "Add Expense" inline form inside Section C
  const [newExpenseName, setNewExpenseName] = useState('');
  const [newExpenseAmount, setNewExpenseAmount] = useState('');
  const [isAddingExpense, setIsAddingExpense] = useState(false);

  const syncDraftsFromData = useCallback((res: MonthlyPaymentsResponse) => {
    const cDrafts: Record<string, { monthlyPayment: string; pendingAmount: string }> = {};
    for (const c of res.clients) {
      cDrafts[c.id] = {
        monthlyPayment: String(c.monthlyPayment),
        pendingAmount: String(c.pendingAmount),
      };
    }
    setClientDrafts(cDrafts);
    setClientRowErrors({});

    const sDrafts: Record<string, string> = {};
    for (const s of res.salaries) {
      sDrafts[s.id] = String(s.salaryAmount);
    }
    setSalaryDrafts(sDrafts);
    setSalaryRowErrors({});

    const eDrafts: Record<string, string> = {};
    for (const e of res.expenses) {
      eDrafts[e.id] = String(e.amount);
    }
    setExpenseDrafts(eDrafts);
    setExpenseRowErrors({});
  }, []);

  const fetchMonthlyData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await api.get<MonthlyPaymentsResponse>(
        `/payments/monthly/${selectedYear}/${selectedMonth}`
      );
      setData(res);
      syncDraftsFromData(res);
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load monthly financial records.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedYear, selectedMonth, syncDraftsFromData]);

  useEffect(() => {
    fetchMonthlyData();
  }, [fetchMonthlyData, refreshSignal]);

  const markJustSaved = (id: string) => {
    setSavedId(id);
    setTimeout(() => {
      setSavedId((prev) => (prev === id ? null : prev));
    }, 1500);
  };

  // Month Navigation
  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedMonth(12);
      setSelectedYear((y) => y - 1);
    } else {
      setSelectedMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedMonth(1);
      setSelectedYear((y) => y + 1);
    } else {
      setSelectedMonth((m) => m + 1);
    }
  };

  const isViewingCurrentMonth =
    selectedYear === currentIST.year && selectedMonth === currentIST.month;

  const yearOptions: number[] = [];
  for (let y = currentIST.year - 4; y <= currentIST.year + 2; y++) {
    yearOptions.push(y);
  }

  // Save Client Payment Row
  const handleSaveClientRow = async (row: MonthlyClientPaymentRow) => {
    const draft = clientDrafts[row.id];
    if (!draft) return;

    const monthlyVal = Number(draft.monthlyPayment);
    const pendingVal = Number(draft.pendingAmount);

    if (!Number.isFinite(monthlyVal) || monthlyVal < 0) {
      setClientRowErrors((prev) => ({
        ...prev,
        [row.id]: 'Monthly payment must be a valid non-negative amount.',
      }));
      return;
    }
    if (!Number.isFinite(pendingVal) || pendingVal < 0) {
      setClientRowErrors((prev) => ({
        ...prev,
        [row.id]: 'Pending amount must be a valid non-negative amount.',
      }));
      return;
    }
    if (pendingVal > monthlyVal) {
      setClientRowErrors((prev) => ({
        ...prev,
        [row.id]: 'Pending amount cannot exceed Monthly Payment.',
      }));
      return;
    }

    if (monthlyVal === row.monthlyPayment && pendingVal === row.pendingAmount) {
      setClientRowErrors((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      return;
    }

    try {
      setSavingId(row.id);
      setClientRowErrors((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });

      const res = await api.patch<{
        record: MonthlyClientPaymentRow;
        summary: MonthlyFinancialSummary;
      }>(`/payments/monthly/clients/${row.id}`, {
        monthlyPayment: monthlyVal,
        pendingAmount: pendingVal,
      });

      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          clients: prev.clients.map((c) =>
            c.id === row.id
              ? {
                  ...c,
                  monthlyPayment: res.record.monthlyPayment,
                  pendingAmount: res.record.pendingAmount,
                  paidAmount: res.record.paidAmount,
                  updatedAt: res.record.updatedAt,
                }
              : c
          ),
          summary: res.summary,
        };
      });
      setClientDrafts((prev) => ({
        ...prev,
        [row.id]: {
          monthlyPayment: String(res.record.monthlyPayment),
          pendingAmount: String(res.record.pendingAmount),
        },
      }));
      markJustSaved(row.id);
    } catch (err: any) {
      const msg = err?.message || 'Failed to update client payment.';
      setClientRowErrors((prev) => ({ ...prev, [row.id]: msg }));
      onNotify('error', msg);
    } finally {
      setSavingId(null);
    }
  };

  // Save Salary Row
  const handleSaveSalaryRow = async (row: MonthlySalaryRow) => {
    const raw = salaryDrafts[row.id];
    if (raw === undefined) return;

    const salaryVal = Number(raw);
    if (!Number.isFinite(salaryVal) || salaryVal < 0) {
      setSalaryRowErrors((prev) => ({
        ...prev,
        [row.id]: 'Salary must be a valid non-negative amount.',
      }));
      return;
    }
    if (salaryVal === row.salaryAmount) {
      setSalaryRowErrors((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      return;
    }

    try {
      setSavingId(row.id);
      setSalaryRowErrors((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });

      const res = await api.patch<{
        record: MonthlySalaryRow;
        summary: MonthlyFinancialSummary;
      }>(`/payments/monthly/salaries/${row.id}`, {
        salaryAmount: salaryVal,
      });

      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          salaries: prev.salaries.map((s) =>
            s.id === row.id
              ? { ...s, salaryAmount: res.record.salaryAmount, updatedAt: res.record.updatedAt }
              : s
          ),
          summary: res.summary,
        };
      });
      setSalaryDrafts((prev) => ({ ...prev, [row.id]: String(res.record.salaryAmount) }));
      markJustSaved(row.id);
    } catch (err: any) {
      const msg = err?.message || 'Failed to update salary amount.';
      setSalaryRowErrors((prev) => ({ ...prev, [row.id]: msg }));
      onNotify('error', msg);
    } finally {
      setSavingId(null);
    }
  };

  // Save Expense Row
  const handleSaveExpenseRow = async (row: MonthlyExpenseRow) => {
    const raw = expenseDrafts[row.id];
    if (raw === undefined) return;

    const amountVal = Number(raw);
    if (!Number.isFinite(amountVal) || amountVal < 0) {
      setExpenseRowErrors((prev) => ({
        ...prev,
        [row.id]: 'Expense amount must be a valid non-negative number.',
      }));
      return;
    }
    if (amountVal === row.amount) {
      setExpenseRowErrors((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      return;
    }

    try {
      setSavingId(row.id);
      setExpenseRowErrors((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });

      const res = await api.patch<{
        record: MonthlyExpenseRow;
        summary: MonthlyFinancialSummary;
      }>(`/payments/monthly/expenses/${row.id}`, {
        amount: amountVal,
      });

      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          expenses: prev.expenses.map((e) =>
            e.id === row.id
              ? { ...e, amount: res.record.amount, updatedAt: res.record.updatedAt }
              : e
          ),
          summary: res.summary,
        };
      });
      setExpenseDrafts((prev) => ({ ...prev, [row.id]: String(res.record.amount) }));
      markJustSaved(row.id);
    } catch (err: any) {
      const msg = err?.message || 'Failed to update expense amount.';
      setExpenseRowErrors((prev) => ({ ...prev, [row.id]: msg }));
      onNotify('error', msg);
    } finally {
      setSavingId(null);
    }
  };

  // Direct Add Expense from Section C
  const handleAddDirectExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newExpenseName.trim();
    const amountVal = newExpenseAmount.trim() === '' ? 0 : Number(newExpenseAmount);
    if (!trimmed) {
      onNotify('error', 'Please enter an expense name.');
      return;
    }
    if (!Number.isFinite(amountVal) || amountVal < 0) {
      onNotify('error', 'Expense amount must be a valid non-negative number.');
      return;
    }

    try {
      setIsAddingExpense(true);
      const updatedMonth = await api.post<MonthlyPaymentsResponse>(
        `/payments/monthly/${selectedYear}/${selectedMonth}/expenses`,
        { name: trimmed, amount: amountVal }
      );
      setData(updatedMonth);
      syncDraftsFromData(updatedMonth);
      setNewExpenseName('');
      setNewExpenseAmount('');
      onNotify('success', `Expense "${trimmed}" added for ${getMonthLabel(selectedYear, selectedMonth)}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to add expense.');
    } finally {
      setIsAddingExpense(false);
    }
  };

  const summary = data?.summary ?? {
    totalExpectedClientPayments: 0,
    totalClientPending: 0,
    totalClientReceived: 0,
    totalSalaries: 0,
    totalExpenses: 0,
    remainingBudget: 0,
  };

  const budgetState: 'positive' | 'negative' | 'zero' =
    summary.remainingBudget > 0
      ? 'positive'
      : summary.remainingBudget < 0
      ? 'negative'
      : 'zero';

  return (
    <div className="space-y-6">
      {/* Month & Year Selector Bar */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="p-2 rounded-xl bg-blue-50 text-[#2563EB] border border-blue-100">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A]">
                {getMonthLabel(selectedYear, selectedMonth)}
              </h2>
              {data?.isHistoricalMonth && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                  <History className="w-3 h-3" />
                  Historical Record
                </span>
              )}
            </div>
            <p className="text-xs text-[#64748B]">
              Independent monthly ledger &mdash; changes here never overwrite other months
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handlePrevMonth}
            className="p-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] transition-colors"
            title="Previous month"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <select
            aria-label="Select month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
          >
            {MONTH_NAMES.map((name, idx) => (
              <option key={name} value={idx + 1}>
                {name}
              </option>
            ))}
          </select>

          <select
            aria-label="Select year"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleNextMonth}
            className="p-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] transition-colors"
            title="Next month"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {!isViewingCurrentMonth && (
            <button
              type="button"
              onClick={() => {
                setSelectedYear(currentIST.year);
                setSelectedMonth(currentIST.month);
              }}
              className="px-3 py-2 text-xs font-semibold rounded-xl bg-blue-50 hover:bg-blue-100 text-[#2563EB] border border-blue-200 transition-colors"
            >
              Current Month
            </button>
          )}

          <button
            type="button"
            onClick={fetchMonthlyData}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2.5 text-sm font-medium">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {isLoading && !data ? (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
          <div className="w-7 h-7 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin" />
          <span className="text-sm font-medium">
            Loading {getMonthLabel(selectedYear, selectedMonth)} financial sheet...
          </span>
        </div>
      ) : (
        <>
          {/* ─── SECTION A: CLIENT PAYMENTS ─── */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-blue-50 text-[#2563EB]">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                    Client Payments
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Edit Monthly Payment or Pending directly &mdash; Paid calculates automatically (Monthly Payment &minus; Pending)
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A] self-start sm:self-center">
                {data?.clients.length || 0} Clients
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-[#0F2A4A] text-white text-xs uppercase tracking-wider">
                    <th className="py-3 px-4 font-semibold">Client Name</th>
                    <th className="py-3 px-4 font-semibold text-right">Monthly Payment (₹)</th>
                    <th className="py-3 px-4 font-semibold text-right">Pending (₹)</th>
                    <th className="py-3 px-4 font-semibold text-right">Paid (Auto)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!data || data.clients.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-xs text-slate-400">
                        No clients configured yet. Add clients in the <strong>Manage Records</strong> tab.
                      </td>
                    </tr>
                  ) : (
                    data.clients.map((row) => {
                      const draft = clientDrafts[row.id] ?? {
                        monthlyPayment: String(row.monthlyPayment),
                        pendingAmount: String(row.pendingAmount),
                      };
                      const draftMonthly = Number(draft.monthlyPayment);
                      const draftPending = Number(draft.pendingAmount);
                      const isValidPreview =
                        Number.isFinite(draftMonthly) &&
                        Number.isFinite(draftPending) &&
                        draftMonthly >= 0 &&
                        draftPending >= 0 &&
                        draftPending <= draftMonthly;
                      const previewPaid = isValidPreview ? draftMonthly - draftPending : row.paidAmount;
                      const isDirty =
                        draftMonthly !== row.monthlyPayment || draftPending !== row.pendingAmount;
                      const rowErr = clientRowErrors[row.id];

                      return (
                        <React.Fragment key={row.id}>
                          <tr className="hover:bg-blue-50/30 transition-colors">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-[#0F172A]">{row.clientName}</span>
                                {!row.isClientActive && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                                    Inactive
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <span className="text-xs text-slate-400 font-semibold">₹</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={draft.monthlyPayment}
                                  onChange={(e) =>
                                    setClientDrafts((prev) => ({
                                      ...prev,
                                      [row.id]: { ...draft, monthlyPayment: e.target.value },
                                    }))
                                  }
                                  onBlur={() => handleSaveClientRow(row)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  className="w-32 text-right font-mono font-semibold text-sm px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
                                />
                              </div>
                            </td>

                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <span className="text-xs text-slate-400 font-semibold">₹</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={draft.pendingAmount}
                                  onChange={(e) =>
                                    setClientDrafts((prev) => ({
                                      ...prev,
                                      [row.id]: { ...draft, pendingAmount: e.target.value },
                                    }))
                                  }
                                  onBlur={() => handleSaveClientRow(row)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  className={`w-32 text-right font-mono font-semibold text-sm px-2.5 py-1.5 rounded-lg border bg-white text-amber-700 focus:outline-none focus:ring-2 ${
                                    rowErr
                                      ? 'border-rose-400 focus:ring-rose-500/20'
                                      : 'border-[#E2E8F0] focus:ring-blue-500/20 focus:border-[#2563EB]'
                                  }`}
                                />
                              </div>
                            </td>

                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-2">
                                <span className="font-mono font-bold text-emerald-700 text-sm">
                                  {formatINR(previewPaid)}
                                </span>
                                {savingId === row.id ? (
                                  <span className="w-3.5 h-3.5 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin inline-block" />
                                ) : savedId === row.id ? (
                                  <Check className="w-4 h-4 text-emerald-600" />
                                ) : isDirty ? (
                                  <button
                                    type="button"
                                    onClick={() => handleSaveClientRow(row)}
                                    className="px-2 py-0.5 text-[11px] font-semibold bg-[#2563EB] text-white rounded-md hover:bg-blue-700"
                                  >
                                    Save
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                          {rowErr && (
                            <tr className="bg-rose-50/70">
                              <td colSpan={4} className="px-4 py-1.5 text-xs font-semibold text-rose-700">
                                {rowErr}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
                {data && data.clients.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-100/90 border-t-2 border-slate-200 font-extrabold text-[#0F172A]">
                      <td className="py-3.5 px-4 text-xs uppercase tracking-wider">Total</td>
                      <td className="py-3.5 px-4 text-right font-mono">
                        {formatINR(summary.totalExpectedClientPayments)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-amber-700">
                        {formatINR(summary.totalClientPending)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-emerald-700 text-base">
                        {formatINR(summary.totalClientReceived)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* ─── SECTION B & C: SALARIES AND MONTHLY EXPENSES ─── */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* SECTION B: EMPLOYEE SALARIES */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2 bg-slate-50/60">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                      Employee Salaries
                    </h3>
                    <p className="text-xs text-[#64748B]">
                      Registered WorkTrack staff &amp; manually added financial-only employees
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A]">
                  {data?.salaries.length || 0} Staff
                </span>
              </div>

              <div className="overflow-x-auto flex-1">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#0F2A4A] text-white text-xs uppercase tracking-wider">
                      <th className="py-3 px-4 font-semibold">Employee Name</th>
                      <th className="py-3 px-4 font-semibold text-right">Monthly Salary (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!data || data.salaries.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="py-10 text-center text-xs text-slate-400">
                          No salary entries found for this month.
                        </td>
                      </tr>
                    ) : (
                      data.salaries.map((row) => {
                        const rawVal = salaryDrafts[row.id] ?? String(row.salaryAmount);
                        const numVal = Number(rawVal);
                        const isDirty = Number.isFinite(numVal) && numVal !== row.salaryAmount;
                        const rowErr = salaryRowErrors[row.id];

                        return (
                          <React.Fragment key={row.id}>
                            <tr className="hover:bg-blue-50/30 transition-colors">
                              <td className="py-3 px-4">
                                <div className="font-bold text-[#0F172A]">{row.employeeName}</div>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  <span
                                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                      row.employeeType === 'registered'
                                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                                        : 'bg-purple-50 text-purple-700 border-purple-200'
                                    }`}
                                  >
                                    {row.employeeType === 'registered'
                                      ? 'Registered Employee'
                                      : 'Manual Entry'}
                                  </span>
                                  {row.username && (
                                    <span className="text-[11px] font-mono text-slate-400">
                                      @{row.username}
                                    </span>
                                  )}
                                  {!row.isEmployeeActive && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                      Inactive
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <span className="text-xs text-slate-400 font-semibold">₹</span>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={rawVal}
                                    onChange={(e) =>
                                      setSalaryDrafts((prev) => ({
                                        ...prev,
                                        [row.id]: e.target.value,
                                      }))
                                    }
                                    onBlur={() => handleSaveSalaryRow(row)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') e.currentTarget.blur();
                                    }}
                                    className="w-32 text-right font-mono font-semibold text-sm px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
                                  />
                                  {savingId === row.id ? (
                                    <span className="w-3.5 h-3.5 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin inline-block" />
                                  ) : savedId === row.id ? (
                                    <Check className="w-4 h-4 text-emerald-600" />
                                  ) : isDirty ? (
                                    <button
                                      type="button"
                                      onClick={() => handleSaveSalaryRow(row)}
                                      className="px-2 py-0.5 text-[11px] font-semibold bg-[#2563EB] text-white rounded-md hover:bg-blue-700"
                                    >
                                      Save
                                    </button>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                            {rowErr && (
                              <tr className="bg-rose-50/70">
                                <td colSpan={2} className="px-4 py-1.5 text-xs font-semibold text-rose-700">
                                  {rowErr}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100/90 border-t-2 border-slate-200 font-extrabold text-[#0F172A]">
                      <td className="py-3.5 px-4 text-xs uppercase tracking-wider">
                        Total Salaries
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-base">
                        {formatINR(summary.totalSalaries)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* SECTION C: MONTHLY EXPENSES */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2 bg-slate-50/60">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
                    <Receipt className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                      Monthly Expenses
                    </h3>
                    <p className="text-xs text-[#64748B]">
                      Enter monthly amounts or add a new expense category directly
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A]">
                  {data?.expenses.length || 0} Items
                </span>
              </div>

              <div className="overflow-x-auto flex-1">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#0F2A4A] text-white text-xs uppercase tracking-wider">
                      <th className="py-3 px-4 font-semibold">Expense Name</th>
                      <th className="py-3 px-4 font-semibold text-right">Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!data || data.expenses.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="py-8 text-center text-xs text-slate-400">
                          No expense categories added yet. Add one below or in <strong>Manage Records</strong>.
                        </td>
                      </tr>
                    ) : (
                      data.expenses.map((row) => {
                        const rawVal = expenseDrafts[row.id] ?? String(row.amount);
                        const numVal = Number(rawVal);
                        const isDirty = Number.isFinite(numVal) && numVal !== row.amount;
                        const rowErr = expenseRowErrors[row.id];

                        return (
                          <React.Fragment key={row.id}>
                            <tr className="hover:bg-blue-50/30 transition-colors">
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-[#0F172A]">
                                    {row.expenseName}
                                  </span>
                                  {!row.isCategoryActive && (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                                      Inactive
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <span className="text-xs text-slate-400 font-semibold">₹</span>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={rawVal}
                                    onChange={(e) =>
                                      setExpenseDrafts((prev) => ({
                                        ...prev,
                                        [row.id]: e.target.value,
                                      }))
                                    }
                                    onBlur={() => handleSaveExpenseRow(row)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') e.currentTarget.blur();
                                    }}
                                    className="w-32 text-right font-mono font-semibold text-sm px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
                                  />
                                  {savingId === row.id ? (
                                    <span className="w-3.5 h-3.5 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin inline-block" />
                                  ) : savedId === row.id ? (
                                    <Check className="w-4 h-4 text-emerald-600" />
                                  ) : isDirty ? (
                                    <button
                                      type="button"
                                      onClick={() => handleSaveExpenseRow(row)}
                                      className="px-2 py-0.5 text-[11px] font-semibold bg-[#2563EB] text-white rounded-md hover:bg-blue-700"
                                    >
                                      Save
                                    </button>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                            {rowErr && (
                              <tr className="bg-rose-50/70">
                                <td colSpan={2} className="px-4 py-1.5 text-xs font-semibold text-rose-700">
                                  {rowErr}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100/90 border-t-2 border-slate-200 font-extrabold text-[#0F172A]">
                      <td className="py-3.5 px-4 text-xs uppercase tracking-wider">
                        Total Expenses
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-base">
                        {formatINR(summary.totalExpenses)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Quick Add Expense Form inside Section C */}
              <form
                onSubmit={handleAddDirectExpense}
                className="p-4 border-t border-[#E2E8F0] bg-slate-50/70 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                <input
                  type="text"
                  value={newExpenseName}
                  onChange={(e) => setNewExpenseName(e.target.value)}
                  placeholder="Add expense (e.g. Office Rent, Internet)..."
                  className="flex-1 text-xs sm:text-sm px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
                />
                <div className="flex items-center gap-2">
                  <div className="relative w-32">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                      ₹
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={newExpenseAmount}
                      onChange={(e) => setNewExpenseAmount(e.target.value)}
                      placeholder="0"
                      className="w-full pl-6 pr-2.5 py-2 text-right font-mono text-xs sm:text-sm rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isAddingExpense || !newExpenseName.trim()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-sm disabled:opacity-50 transition-colors shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isAddingExpense ? 'Adding...' : 'Add Expense'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* ─── SECTION D: FINAL MONTHLY BUDGET ─── */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[#0F2A4A] text-white">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A]">
                    Final Monthly Budget &mdash; {getMonthLabel(selectedYear, selectedMonth)}
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Calculated strictly from actual Client Payments Received minus Salaries and Expenses
                  </p>
                </div>
              </div>
            </div>

            {/* 4 Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-2xl border border-[#E2E8F0] bg-slate-50/70">
                <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                  Total Expected Client Payments
                </span>
                <p className="text-xl sm:text-2xl font-extrabold font-mono text-[#0F172A] mt-1.5">
                  {formatINR(summary.totalExpectedClientPayments)}
                </p>
                <p className="text-[11px] text-amber-700 font-semibold mt-1">
                  Pending: {formatINR(summary.totalClientPending)}
                </p>
              </div>

              <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/60">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Total Client Payments Received
                </span>
                <p className="text-xl sm:text-2xl font-extrabold font-mono text-emerald-800 mt-1.5">
                  {formatINR(summary.totalClientReceived)}
                </p>
                <p className="text-[11px] text-emerald-700 font-medium mt-1">
                  Actual income used for budget
                </p>
              </div>

              <div className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/50">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                  Total Salaries
                </span>
                <p className="text-xl sm:text-2xl font-extrabold font-mono text-indigo-900 mt-1.5">
                  {formatINR(summary.totalSalaries)}
                </p>
                <p className="text-[11px] text-indigo-600 font-medium mt-1">
                  {data?.salaries.length || 0} employee record(s)
                </p>
              </div>

              <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-800">
                  Total Expenses
                </span>
                <p className="text-xl sm:text-2xl font-extrabold font-mono text-amber-900 mt-1.5">
                  {formatINR(summary.totalExpenses)}
                </p>
                <p className="text-[11px] text-amber-700 font-medium mt-1">
                  {data?.expenses.length || 0} expense item(s)
                </p>
              </div>
            </div>

            {/* Prominent Remaining Budget Summary */}
            <div
              className={`rounded-2xl border-2 p-5 sm:p-6 transition-colors ${
                budgetState === 'positive'
                  ? 'bg-emerald-50/80 border-emerald-300'
                  : budgetState === 'negative'
                  ? 'bg-rose-50/80 border-rose-300'
                  : 'bg-slate-50 border-slate-300'
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center gap-2">
                    {budgetState === 'positive' ? (
                      <TrendingUp className="w-5 h-5 text-emerald-600" />
                    ) : budgetState === 'negative' ? (
                      <TrendingDown className="w-5 h-5 text-rose-600" />
                    ) : (
                      <Minus className="w-5 h-5 text-slate-500" />
                    )}
                    <span
                      className={`text-xs font-extrabold uppercase tracking-wider ${
                        budgetState === 'positive'
                          ? 'text-emerald-800'
                          : budgetState === 'negative'
                          ? 'text-rose-800'
                          : 'text-slate-700'
                      }`}
                    >
                      Remaining Budget
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 text-xs font-medium text-[#0F172A]">
                    <div className="flex items-center justify-between sm:justify-start sm:gap-2 bg-white/80 px-3 py-2 rounded-xl border border-black/5">
                      <span className="text-[#64748B]">Client Received:</span>
                      <span className="font-mono font-bold text-emerald-700">
                        {formatINR(summary.totalClientReceived)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between sm:justify-start sm:gap-2 bg-white/80 px-3 py-2 rounded-xl border border-black/5">
                      <span className="text-[#64748B]">Salaries:</span>
                      <span className="font-mono font-bold text-rose-700">
                        -{formatINR(summary.totalSalaries)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between sm:justify-start sm:gap-2 bg-white/80 px-3 py-2 rounded-xl border border-black/5">
                      <span className="text-[#64748B]">Expenses:</span>
                      <span className="font-mono font-bold text-rose-700">
                        -{formatINR(summary.totalExpenses)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-left lg:text-right shrink-0">
                  <span
                    className={`text-xs font-bold uppercase tracking-wider block ${
                      budgetState === 'positive'
                        ? 'text-emerald-700'
                        : budgetState === 'negative'
                        ? 'text-rose-700'
                        : 'text-slate-600'
                    }`}
                  >
                    {budgetState === 'positive'
                      ? 'Net Surplus'
                      : budgetState === 'negative'
                      ? 'Net Deficit'
                      : 'Balanced (Break-even)'}
                  </span>
                  <p
                    className={`text-3xl sm:text-4xl font-extrabold font-mono tracking-tight mt-0.5 ${
                      budgetState === 'positive'
                        ? 'text-emerald-700'
                        : budgetState === 'negative'
                        ? 'text-rose-700'
                        : 'text-slate-800'
                    }`}
                  >
                    {formatINR(summary.remainingBudget)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
