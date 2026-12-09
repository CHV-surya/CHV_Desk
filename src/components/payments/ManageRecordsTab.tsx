import React, { useState, useEffect, useCallback } from 'react';
import {
  Building2,
  Users,
  Receipt,
  Plus,
  Edit2,
  Check,
  X,
  Power,
  RefreshCw,
  UserPlus,
  Info,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatINR } from '../../lib/payments';
import type {
  PaymentClient,
  SalaryEmployeeItem,
  SalaryEmployeesResponse,
  PaymentExpenseCategory,
} from '../../types/payments';

interface ManageRecordsTabProps {
  onNotify: (type: 'success' | 'error', message: string) => void;
  onMasterDataChanged: () => void;
}

export const ManageRecordsTab: React.FC<ManageRecordsTabProps> = ({
  onNotify,
  onMasterDataChanged,
}) => {
  const [clients, setClients] = useState<PaymentClient[]>([]);
  const [employees, setEmployees] = useState<SalaryEmployeeItem[]>([]);
  const [categories, setCategories] = useState<PaymentExpenseCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Add Client state
  const [newClientName, setNewClientName] = useState('');
  const [newClientDefault, setNewClientDefault] = useState('');
  const [isAddingClient, setIsAddingClient] = useState(false);

  // Edit Client state
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [editClientName, setEditClientName] = useState('');
  const [editClientDefault, setEditClientDefault] = useState('');
  const [isSavingClient, setIsSavingClient] = useState(false);

  // Add Manual Employee state
  const [showAddManualForm, setShowAddManualForm] = useState(false);
  const [newManualName, setNewManualName] = useState('');
  const [newManualSalary, setNewManualSalary] = useState('');
  const [isAddingManual, setIsAddingManual] = useState(false);

  // Edit Salary row state (both Registered & Manual)
  const [editingEmpKey, setEditingEmpKey] = useState<string | null>(null);
  const [editEmpName, setEditEmpName] = useState('');
  const [editEmpSalary, setEditEmpSalary] = useState('');
  const [isSavingEmp, setIsSavingEmp] = useState(false);

  // Add Expense Category state
  const [newExpenseName, setNewExpenseName] = useState('');
  const [isAddingExpense, setIsAddingExpense] = useState(false);

  // Edit Expense Category state
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [isSavingCat, setIsSavingCat] = useState(false);

  const fetchAllMasterRecords = useCallback(async () => {
    setIsLoading(true);
    try {
      const [clientsRes, empsRes, catsRes] = await Promise.all([
        api.get<{ clients: PaymentClient[] }>('/payments/clients'),
        api.get<SalaryEmployeesResponse>('/payments/employees'),
        api.get<{ categories: PaymentExpenseCategory[] }>('/payments/expenses'),
      ]);
      setClients(clientsRes.clients || []);
      setEmployees(empsRes.employees || []);
      setCategories(catsRes.categories || []);
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to load financial master records.');
    } finally {
      setIsLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    fetchAllMasterRecords();
  }, [fetchAllMasterRecords]);

  // ─── CLIENT HANDLERS ───

  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newClientName.trim();
    const amount = newClientDefault.trim() === '' ? 0 : Number(newClientDefault);
    if (!name) {
      onNotify('error', 'Client name is required.');
      return;
    }
    if (!Number.isFinite(amount) || amount < 0) {
      onNotify('error', 'Default monthly payment must be a valid non-negative number.');
      return;
    }

    try {
      setIsAddingClient(true);
      await api.post('/payments/clients', { name, defaultMonthlyPayment: amount });
      setNewClientName('');
      setNewClientDefault('');
      onNotify('success', `Client "${name}" added successfully.`);
      await fetchAllMasterRecords();
      onMasterDataChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to add client.');
    } finally {
      setIsAddingClient(false);
    }
  };

  const handleSaveClientEdit = async (clientId: string) => {
    const name = editClientName.trim();
    const amount = Number(editClientDefault);
    if (!name) {
      onNotify('error', 'Client name cannot be empty.');
      return;
    }
    if (!Number.isFinite(amount) || amount < 0) {
      onNotify('error', 'Default monthly payment must be non-negative.');
      return;
    }

    try {
      setIsSavingClient(true);
      await api.patch(`/payments/clients/${clientId}`, {
        name,
        defaultMonthlyPayment: amount,
      });
      setEditingClientId(null);
      onNotify('success', 'Client default updated (applies to future months only).');
      await fetchAllMasterRecords();
      onMasterDataChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to update client.');
    } finally {
      setIsSavingClient(false);
    }
  };

  const handleToggleClientActive = async (client: PaymentClient) => {
    try {
      if (client.isActive) {
        await api.delete(`/payments/clients/${client.id}`);
        onNotify('success', `Client "${client.name}" deactivated (historical records preserved).`);
      } else {
        await api.patch(`/payments/clients/${client.id}`, { isActive: true });
        onNotify('success', `Client "${client.name}" reactivated.`);
      }
      await fetchAllMasterRecords();
      onMasterDataChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to update client status.');
    }
  };

  // ─── SALARY HANDLERS ───

  const handleAddManualEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newManualName.trim();
    const salary = newManualSalary.trim() === '' ? 0 : Number(newManualSalary);
    if (!name) {
      onNotify('error', 'Employee name is required.');
      return;
    }
    if (!Number.isFinite(salary) || salary < 0) {
      onNotify('error', 'Default monthly salary must be a valid non-negative number.');
      return;
    }

    try {
      setIsAddingManual(true);
      await api.post('/payments/employees/manual', {
        name,
        defaultMonthlySalary: salary,
      });
      setNewManualName('');
      setNewManualSalary('');
      setShowAddManualForm(false);
      onNotify('success', `Manual financial employee "${name}" added (no WorkTrack account created).`);
      await fetchAllMasterRecords();
      onMasterDataChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to add manual employee.');
    } finally {
      setIsAddingManual(false);
    }
  };

  const handleSaveEmployeeDefault = async (emp: SalaryEmployeeItem) => {
    const salary = Number(editEmpSalary);
    if (!Number.isFinite(salary) || salary < 0) {
      onNotify('error', 'Default monthly salary must be a valid non-negative number.');
      return;
    }

    try {
      setIsSavingEmp(true);
      if (emp.employeeType === 'registered') {
        await api.patch(`/payments/employees/${emp.id}/default-salary`, {
          defaultMonthlySalary: salary,
        });
      } else {
        const trimmedName = editEmpName.trim();
        if (!trimmedName) {
          onNotify('error', 'Employee name cannot be empty.');
          setIsSavingEmp(false);
          return;
        }
        await api.patch(`/payments/employees/manual/${emp.id}`, {
          name: trimmedName,
          defaultMonthlySalary: salary,
        });
      }
      setEditingEmpKey(null);
      onNotify('success', 'Default monthly salary updated (historical months unchanged).');
      await fetchAllMasterRecords();
      onMasterDataChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to update default salary.');
    } finally {
      setIsSavingEmp(false);
    }
  };

  const handleToggleManualEmployeeActive = async (emp: SalaryEmployeeItem) => {
    if (emp.employeeType !== 'manual') return;
    try {
      if (emp.isActive) {
        await api.delete(`/payments/employees/manual/${emp.id}`);
        onNotify('success', `Manual employee "${emp.name}" deactivated (historical records preserved).`);
      } else {
        await api.patch(`/payments/employees/manual/${emp.id}`, { isActive: true });
        onNotify('success', `Manual employee "${emp.name}" reactivated.`);
      }
      await fetchAllMasterRecords();
      onMasterDataChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to update manual employee status.');
    }
  };

  // ─── EXPENSE CATEGORY HANDLERS ───

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newExpenseName.trim();
    if (!name) {
      onNotify('error', 'Expense name is required.');
      return;
    }
    try {
      setIsAddingExpense(true);
      await api.post('/payments/expenses', { name });
      setNewExpenseName('');
      onNotify('success', `Expense category "${name}" added.`);
      await fetchAllMasterRecords();
      onMasterDataChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to add expense category.');
    } finally {
      setIsAddingExpense(false);
    }
  };

  const handleSaveCategoryEdit = async (catId: string) => {
    const name = editCatName.trim();
    if (!name) {
      onNotify('error', 'Expense name cannot be empty.');
      return;
    }
    try {
      setIsSavingCat(true);
      await api.patch(`/payments/expenses/${catId}`, { name });
      setEditingCatId(null);
      onNotify('success', 'Expense category renamed (historical records preserved).');
      await fetchAllMasterRecords();
      onMasterDataChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to update expense category.');
    } finally {
      setIsSavingCat(false);
    }
  };

  const handleToggleCategoryActive = async (cat: PaymentExpenseCategory) => {
    try {
      if (cat.isActive) {
        await api.delete(`/payments/expenses/${cat.id}`);
        onNotify('success', `Expense "${cat.name}" deactivated (historical amounts preserved).`);
      } else {
        await api.patch(`/payments/expenses/${cat.id}`, { isActive: true });
        onNotify('success', `Expense "${cat.name}" reactivated.`);
      }
      await fetchAllMasterRecords();
      onMasterDataChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to update expense status.');
    }
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
        <div className="w-7 h-7 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin" />
        <span className="text-sm font-medium">Loading financial master records...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Info Banner */}
      <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200/80 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs sm:text-sm text-blue-950">
          <Info className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Historical Data Protection:</strong> Changes made to default client payments, default salaries, or expense categories apply only to newly initialized months. Previously saved monthly records remain untouched.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchAllMasterRecords}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-white border border-blue-200 text-[#0F172A] hover:bg-blue-50 shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* ─── SECTION A: MANAGE CLIENTS ─── */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-50 text-[#2563EB]">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">Manage Clients</h3>
              <p className="text-xs text-[#64748B]">
                Independent financial client master list with default monthly payments
              </p>
            </div>
          </div>
          <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A]">
            {clients.filter((c) => c.isActive).length} Active / {clients.length} Total
          </span>
        </div>

        {/* Add Client Form */}
        <form
          onSubmit={handleAddClient}
          className="p-4 border-b border-[#E2E8F0] bg-slate-50/30 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            value={newClientName}
            onChange={(e) => setNewClientName(e.target.value)}
            placeholder="Client Name (e.g. Acme Pvt Ltd)..."
            className="flex-1 text-sm px-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
          />
          <div className="relative sm:w-52">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
              ₹
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={newClientDefault}
              onChange={(e) => setNewClientDefault(e.target.value)}
              placeholder="Default Monthly Payment"
              className="w-full pl-7 pr-3 py-2 text-sm font-mono rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
            />
          </div>
          <button
            type="submit"
            disabled={isAddingClient || !newClientName.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-sm disabled:opacity-50 transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{isAddingClient ? 'Adding...' : 'Add Client'}</span>
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#0F2A4A] text-white text-xs uppercase tracking-wider">
                <th className="py-3 px-4 font-semibold">Client Name</th>
                <th className="py-3 px-4 font-semibold text-right">Default Monthly Payment</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-slate-400">
                    No financial clients added yet. Add your first client above.
                  </td>
                </tr>
              ) : (
                clients.map((client) => {
                  const isEditing = editingClientId === client.id;
                  return (
                    <tr key={client.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editClientName}
                            onChange={(e) => setEditClientName(e.target.value)}
                            className="w-full text-sm px-2.5 py-1.5 rounded-lg border border-[#2563EB] bg-white text-[#0F172A]"
                          />
                        ) : (
                          <span className="font-bold text-[#0F172A]">{client.name}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#0F172A]">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={editClientDefault}
                            onChange={(e) => setEditClientDefault(e.target.value)}
                            className="w-36 text-right text-sm font-mono px-2.5 py-1.5 rounded-lg border border-[#2563EB] bg-white text-[#0F172A]"
                          />
                        ) : (
                          formatINR(client.defaultMonthlyPayment)
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                            client.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {client.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isSavingClient}
                              onClick={() => handleSaveClientEdit(client.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingClientId(null)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingClientId(client.id);
                                setEditClientName(client.name);
                                setEditClientDefault(String(client.defaultMonthlyPayment));
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#2563EB] bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200/70"
                            >
                              <Edit2 className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleClientActive(client)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                                client.isActive
                                  ? 'text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200'
                                  : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                              }`}
                            >
                              <Power className="w-3 h-3" />
                              {client.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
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

      {/* ─── SECTION B: MANAGE SALARIES ─── */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">Manage Salaries</h3>
              <p className="text-xs text-[#64748B]">
                Registered WorkTrack employees load automatically &bull; Add financial-only employees manually if needed
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAddManualForm((v) => !v)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-sm transition-colors shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add Employee Manually</span>
          </button>
        </div>

        {/* Manual Financial-Only Employee Form */}
        {showAddManualForm && (
          <form
            onSubmit={handleAddManualEmployee}
            className="p-4 border-b border-indigo-200/70 bg-indigo-50/40 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-indigo-900">
                Add Financial-Only Employee (No WorkTrack login, role, or dashboard access is created)
              </span>
              <button
                type="button"
                onClick={() => setShowAddManualForm(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <input
                type="text"
                value={newManualName}
                onChange={(e) => setNewManualName(e.target.value)}
                placeholder="Employee Full Name..."
                className="flex-1 text-sm px-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
              />
              <div className="relative sm:w-52">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                  ₹
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={newManualSalary}
                  onChange={(e) => setNewManualSalary(e.target.value)}
                  placeholder="Default Monthly Salary"
                  className="w-full pl-7 pr-3 py-2 text-sm font-mono rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
                />
              </div>
              <button
                type="submit"
                disabled={isAddingManual || !newManualName.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm disabled:opacity-50 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{isAddingManual ? 'Saving...' : 'Save Employee'}</span>
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#0F2A4A] text-white text-xs uppercase tracking-wider">
                <th className="py-3 px-4 font-semibold">Employee Name</th>
                <th className="py-3 px-4 font-semibold">Employee Type</th>
                <th className="py-3 px-4 font-semibold text-right">Default Monthly Salary</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-slate-400">
                    No employees found.
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const empKey = `${emp.employeeType}:${emp.id}`;
                  const isEditing = editingEmpKey === empKey;
                  return (
                    <tr key={empKey} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        {isEditing && emp.employeeType === 'manual' ? (
                          <input
                            type="text"
                            value={editEmpName}
                            onChange={(e) => setEditEmpName(e.target.value)}
                            className="w-full text-sm px-2.5 py-1.5 rounded-lg border border-[#2563EB] bg-white text-[#0F172A]"
                          />
                        ) : (
                          <div>
                            <div className="font-bold text-[#0F172A]">{emp.name}</div>
                            {emp.username && (
                              <span className="text-[11px] font-mono text-slate-400">
                                @{emp.username}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                              emp.employeeType === 'registered'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-purple-50 text-purple-700 border-purple-200'
                            }`}
                          >
                            {emp.employeeType === 'registered'
                              ? 'Registered Employee'
                              : 'Manually Added Employee'}
                          </span>
                          {!emp.isActive && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                              Inactive
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#0F172A]">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={editEmpSalary}
                            onChange={(e) => setEditEmpSalary(e.target.value)}
                            className="w-36 text-right text-sm font-mono px-2.5 py-1.5 rounded-lg border border-[#2563EB] bg-white text-[#0F172A]"
                          />
                        ) : (
                          formatINR(emp.defaultMonthlySalary)
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isSavingEmp}
                              onClick={() => handleSaveEmployeeDefault(emp)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingEmpKey(null)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEmpKey(empKey);
                                setEditEmpName(emp.name);
                                setEditEmpSalary(String(emp.defaultMonthlySalary));
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#2563EB] bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200/70"
                            >
                              <Edit2 className="w-3 h-3" />
                              Edit Salary
                            </button>
                            {emp.employeeType === 'manual' && (
                              <button
                                type="button"
                                onClick={() => handleToggleManualEmployeeActive(emp)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                                  emp.isActive
                                    ? 'text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200'
                                    : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                                }`}
                              >
                                <Power className="w-3 h-3" />
                                {emp.isActive ? 'Deactivate' : 'Activate'}
                              </button>
                            )}
                          </div>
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

      {/* ─── SECTION C: MANAGE EXPENSES ─── */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Receipt className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">Manage Expenses</h3>
              <p className="text-xs text-[#64748B]">
                Master expense categories reused each month &mdash; actual amounts are entered per month
              </p>
            </div>
          </div>
          <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A]">
            {categories.filter((c) => c.isActive).length} Active / {categories.length} Total
          </span>
        </div>

        {/* Add Expense Form */}
        <form
          onSubmit={handleAddCategory}
          className="p-4 border-b border-[#E2E8F0] bg-slate-50/30 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            value={newExpenseName}
            onChange={(e) => setNewExpenseName(e.target.value)}
            placeholder="Expense Name (e.g. Office Rent, Internet, Electricity)..."
            className="flex-1 text-sm px-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]"
          />
          <button
            type="submit"
            disabled={isAddingExpense || !newExpenseName.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-sm disabled:opacity-50 transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{isAddingExpense ? 'Adding...' : 'Add Expense'}</span>
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#0F2A4A] text-white text-xs uppercase tracking-wider">
                <th className="py-3 px-4 font-semibold">Expense Name</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {categories.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-xs text-slate-400">
                    No expense categories added yet. Add categories like Office Rent, Internet, or Electricity above.
                  </td>
                </tr>
              ) : (
                categories.map((cat) => {
                  const isEditing = editingCatId === cat.id;
                  return (
                    <tr key={cat.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editCatName}
                            onChange={(e) => setEditCatName(e.target.value)}
                            className="w-full max-w-md text-sm px-2.5 py-1.5 rounded-lg border border-[#2563EB] bg-white text-[#0F172A]"
                          />
                        ) : (
                          <span className="font-bold text-[#0F172A]">{cat.name}</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                            cat.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {cat.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isSavingCat}
                              onClick={() => handleSaveCategoryEdit(cat.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCatId(null)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(cat.id);
                                setEditCatName(cat.name);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#2563EB] bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200/70"
                            >
                              <Edit2 className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleCategoryActive(cat)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                                cat.isActive
                                  ? 'text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200'
                                  : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                              }`}
                            >
                              <Power className="w-3 h-3" />
                              {cat.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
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
  );
};
