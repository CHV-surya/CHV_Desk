import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ShieldCheck,
  Building2,
  SlidersHorizontal,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Save,
  Lock,
  UserCheck,
  User,
  Info,
} from 'lucide-react';
import {
  fetchManageableDepartments,
  fetchDepartmentEmployeesAccess,
  updateDepartmentEmployeeAccess,
  type ManageableDepartment,
  type DepartmentEmployeeAccessRow,
  type PermissionDefinition,
  type DepartmentRole,
} from '../../lib/departmentAccess';
import { useAuth } from '../../context/AuthContext';
import { Avatar } from '../../components/common/Avatar';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { SearchInput } from '../../components/common/SearchInput';

export const ManagerEmployeeAccess: React.FC = () => {
  const { activeDepartmentId } = useAuth();

  const [departments, setDepartments] = useState<ManageableDepartment[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<string>('');
  const [catalog, setCatalog] = useState<PermissionDefinition[]>([]);
  const [delegatableKeys, setDelegatableKeys] = useState<Set<string>>(new Set());
  const [canPromoteDeptMgr, setCanPromoteDeptMgr] = useState<boolean>(false);
  const [employees, setEmployees] = useState<DepartmentEmployeeAccessRow[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingDepts, setIsLoadingDepts] = useState(true);
  const [isLoadingEmployees, setIsLoadingEmployees] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Manage Access Modal state
  const [editingEmployee, setEditingEmployee] = useState<DepartmentEmployeeAccessRow | null>(null);
  const [draftDeptRole, setDraftDeptRole] = useState<DepartmentRole>('employee');
  const [draftPermissions, setDraftPermissions] = useState<Record<string, boolean>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4500);
  }, []);

  const loadDepartments = useCallback(async () => {
    setIsLoadingDepts(true);
    setPageError(null);
    try {
      const list = await fetchManageableDepartments();
      setDepartments(list || []);
      if (list.length > 0) {
        // Prefer BDA or currently active department if present
        const preferred =
          list.find((d) => d.id === activeDepartmentId) ||
          list.find((d) => d.slug === 'bda') ||
          list[0];
        setSelectedDeptId((prev) =>
          prev && list.some((d) => d.id === prev) ? prev : preferred.id
        );
      }
    } catch (err: any) {
      setPageError(err?.message || 'Failed to load manageable departments.');
    } finally {
      setIsLoadingDepts(false);
    }
  }, [activeDepartmentId]);

  const loadEmployees = useCallback(async (deptId: string) => {
    if (!deptId) return;
    setIsLoadingEmployees(true);
    setPageError(null);
    try {
      const data = await fetchDepartmentEmployeesAccess(deptId);
      setCatalog(data.catalog || []);
      setDelegatableKeys(new Set(data.delegatableKeys || []));
      setCanPromoteDeptMgr(Boolean(data.canPromoteDepartmentManager));
      setEmployees(data.employees || []);
    } catch (err: any) {
      setPageError(err?.message || 'Failed to load department employee access.');
      setEmployees([]);
      setCatalog([]);
    } finally {
      setIsLoadingEmployees(false);
    }
  }, []);

  useEffect(() => {
    loadDepartments();
  }, [loadDepartments]);

  useEffect(() => {
    if (selectedDeptId) {
      loadEmployees(selectedDeptId);
    }
  }, [selectedDeptId, loadEmployees]);

  const groupedCatalog = useMemo(() => {
    const groups = new Map<string, PermissionDefinition[]>();
    for (const def of catalog) {
      const list = groups.get(def.group) ?? [];
      list.push(def);
      groups.set(def.group, list);
    }
    return Array.from(groups.entries());
  }, [catalog]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.username.toLowerCase().includes(q) ||
        (e.email || '').toLowerCase().includes(q)
    );
  }, [employees, searchQuery]);

  const selectedDept = departments.find((d) => d.id === selectedDeptId) || null;

  const openManageModal = (emp: DepartmentEmployeeAccessRow) => {
    setEditingEmployee(emp);
    setDraftDeptRole(emp.departmentRole);
    setDraftPermissions({ ...emp.permissions });
    setModalError(null);
  };

  const handleTogglePermission = (key: string) => {
    setDraftPermissions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleApplyDeptManagerPreset = () => {
    const next: Record<string, boolean> = { ...draftPermissions };
    for (const def of catalog) {
      if (delegatableKeys.has(def.key)) {
        next[def.key] = def.recommendedForDeptManager;
      }
    }
    setDraftPermissions(next);
  };

  const handleResetStandardEmployee = () => {
    const next: Record<string, boolean> = {};
    for (const def of catalog) {
      next[def.key] = def.defaultForEmployee;
    }
    setDraftDeptRole('employee');
    setDraftPermissions(next);
  };

  const handleSaveAccess = async () => {
    if (!editingEmployee || !selectedDeptId || isSaving) return;
    setIsSaving(true);
    setModalError(null);

    try {
      await updateDepartmentEmployeeAccess(selectedDeptId, editingEmployee.userId, {
        departmentRole: draftDeptRole,
        permissions: draftPermissions,
      });

      const empName = editingEmployee.fullName;
      setEditingEmployee(null);
      await loadEmployees(selectedDeptId);
      showToast(
        'success',
        `Updated ${selectedDept?.name || 'department'} access for ${empName}. Changes apply immediately.`
      );
    } catch (err: any) {
      setModalError(err?.message || 'Failed to update employee permissions.');
    } finally {
      setIsSaving(false);
    }
  };

  const getAccessHighlights = (emp: DepartmentEmployeeAccessRow) => {
    if (catalog.length === 0) return [];
    const elevatedKeys = catalog.filter(
      (def) => !def.defaultForEmployee && emp.permissions[def.key]
    );
    return elevatedKeys.slice(0, 3).map((d) => d.label);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200/80">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
              <ShieldCheck className="w-7 h-7 text-indigo-600" />
              Employee Access
            </h1>
            {selectedDept && (
              <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200">
                {selectedDept.name} Department
              </span>
            )}
          </div>
          <p className="text-sm sm:text-base text-slate-500 font-medium mt-1">
            Delegate department-scoped permissions and manage department-level Manager access without changing global roles
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => selectedDeptId && loadEmployees(selectedDeptId)}
          disabled={isLoadingEmployees}
          icon={<RefreshCw className={`w-4 h-4 ${isLoadingEmployees ? 'animate-spin' : ''}`} />}
        >
          Refresh
        </Button>
      </div>

      {/* Feedback Banner */}
      {toast && (
        <div
          role="alert"
          className={`p-3.5 rounded-xl text-sm flex items-center gap-2.5 font-medium ${
            toast.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {pageError && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-center gap-2.5 font-medium"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
          <span>{pageError}</span>
        </div>
      )}

      {/* Department Selector & Search Toolbar */}
      <div className="glass-card rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex-1 max-w-md">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search employees in department..."
          />
        </div>

        <div className="flex items-center gap-2.5">
          <Building2 className="w-4 h-4 text-slate-400 hidden sm:block" />
          <select
            value={selectedDeptId}
            onChange={(e) => setSelectedDeptId(e.target.value)}
            disabled={isLoadingDepts || departments.length === 0}
            className="px-3.5 py-2 h-10 text-sm font-semibold bg-slate-50 text-slate-700 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
          >
            {departments.length === 0 ? (
              <option value="">No manageable departments</option>
            ) : (
              departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.supportedPermissionsCount > 0
                    ? ` (${d.supportedPermissionsCount} permissions)`
                    : ' (No custom permissions yet)'}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* Info Notice if department has no custom catalog yet */}
      {!isLoadingEmployees && selectedDept && catalog.length === 0 && (
        <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs sm:text-sm flex items-start gap-2.5 font-medium">
          <Info className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
          <span>
            Granular delegated permissions are currently configured for the <strong>BDA</strong> department. You can still view department members and promote/demote department-level Manager status for <strong>{selectedDept.name}</strong>.
          </span>
        </div>
      )}

      {/* Employee Access Table */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200/70 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3.5 px-5 font-bold">Employee Name</th>
                <th className="py-3.5 px-4 font-bold">Department</th>
                <th className="py-3.5 px-4 font-bold">Current Access</th>
                <th className="py-3.5 px-4 font-bold">Manager Status</th>
                <th className="py-3.5 px-5 text-right font-bold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/90">
              {isLoadingDepts || isLoadingEmployees ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400 text-sm">
                    Loading department employees...
                  </td>
                </tr>
              ) : filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400 text-sm">
                    No active employees found in this department.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp) => {
                  const highlights = getAccessHighlights(emp);
                  return (
                    <tr key={emp.userId} className="hover:bg-blue-50/30 transition-colors">
                      {/* Employee Name */}
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <Avatar
                            name={emp.fullName}
                            size="sm"
                            className="w-8 h-8 border border-slate-200 flex-shrink-0 shadow-sm"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 text-sm truncate">
                              {emp.fullName}
                            </div>
                            <div className="text-xs text-slate-400 font-mono">@{emp.username}</div>
                          </div>
                        </div>
                      </td>

                      {/* Department */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 shadow-sm">
                          {emp.departmentName}
                        </span>
                      </td>

                      {/* Current Access */}
                      <td className="py-3.5 px-4">
                        {emp.totalPermissionsCount === 0 ? (
                          <span className="text-xs text-slate-400 italic">Standard access</span>
                        ) : (
                          <div className="space-y-1">
                            <span className="text-xs font-mono font-bold text-slate-700">
                              {emp.grantedCount} / {emp.totalPermissionsCount} permissions active
                            </span>
                            {highlights.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {highlights.map((lbl) => (
                                  <span
                                    key={lbl}
                                    className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/70"
                                  >
                                    {lbl}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Manager Status */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {emp.isGlobalManagerInDept ? (
                          <Badge variant="purple" dot size="md">
                            Global Manager
                          </Badge>
                        ) : emp.departmentRole === 'department_manager' ? (
                          <div>
                            <Badge variant="blue" dot size="md">
                              Department Manager
                            </Badge>
                            {emp.departmentRoleGrantedByName && (
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                By {emp.departmentRoleGrantedByName}
                              </div>
                            )}
                          </div>
                        ) : (
                          <Badge variant="neutral" size="md">
                            Employee
                          </Badge>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {emp.canBeManaged ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openManageModal(emp)}
                            icon={<SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />}
                          >
                            Manage Access
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-400 font-medium px-2">
                            <Lock className="w-3.5 h-3.5" />
                            {emp.isGlobalManagerInDept ? 'Protected' : 'Current User'}
                          </span>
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

      {/* Manage Access Modal */}
      <Modal
        isOpen={Boolean(editingEmployee)}
        onClose={() => {
          if (!isSaving) setEditingEmployee(null);
        }}
        title={editingEmployee ? `Manage Access — ${editingEmployee.fullName}` : 'Manage Access'}
        subtitle={
          editingEmployee
            ? `Department: ${editingEmployee.departmentName} • @${editingEmployee.username}`
            : ''
        }
        maxWidth="lg"
      >
        {editingEmployee && (
          <div className="space-y-5">
            {modalError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-center gap-2 font-semibold"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            {/* Department-scoped Role Selection */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                  Department Role ({editingEmployee.departmentName} Only)
                </h4>
                <span className="text-[11px] text-slate-500 font-medium">
                  Global WorkTrack role stays &ldquo;employee&rdquo;
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={isSaving || !canPromoteDeptMgr}
                  onClick={() => setDraftDeptRole('employee')}
                  className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 ${
                    draftDeptRole === 'employee'
                      ? 'bg-white border-blue-500 ring-2 ring-blue-500/15 shadow-sm'
                      : 'bg-white/60 border-slate-200 hover:border-slate-300'
                  } disabled:opacity-60`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                      draftDeptRole === 'employee'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <User className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">Employee</div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Standard department member with only selected permissions below
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isSaving || !canPromoteDeptMgr}
                  onClick={() => setDraftDeptRole('department_manager')}
                  className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 ${
                    draftDeptRole === 'department_manager'
                      ? 'bg-indigo-50/70 border-indigo-500 ring-2 ring-indigo-500/15 shadow-sm'
                      : 'bg-white/60 border-slate-200 hover:border-slate-300'
                  } disabled:opacity-60`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                      draftDeptRole === 'department_manager'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">Department Manager</div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Manager status strictly inside {editingEmployee.departmentName}; receives only explicitly granted permissions
                    </p>
                  </div>
                </button>
              </div>

              {catalog.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleApplyDeptManagerPreset}
                    className="px-3 py-1.5 text-xs font-bold rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 transition-colors"
                  >
                    Select Recommended Dept Manager Permissions
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleResetStandardEmployee}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 transition-colors"
                  >
                    Reset to Standard Employee Defaults
                  </button>
                </div>
              )}
            </div>

            {/* Grouped Permissions Checkboxes */}
            {groupedCatalog.length > 0 && (
              <div className="space-y-4 max-h-[42vh] overflow-y-auto pr-1">
                {groupedCatalog.map(([groupName, items]) => (
                  <div
                    key={groupName}
                    className="rounded-xl border border-slate-200/80 overflow-hidden bg-white"
                  >
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200/70">
                      <h5 className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                        {groupName}
                      </h5>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {items.map((def) => {
                        const checked = Boolean(draftPermissions[def.key]);
                        const canDelegate = delegatableKeys.has(def.key);
                        const overrideMeta = editingEmployee.explicitOverrides[def.key];

                        return (
                          <label
                            key={def.key}
                            className={`flex items-start gap-3 px-4 py-3 transition-colors ${
                              canDelegate
                                ? 'cursor-pointer hover:bg-blue-50/30'
                                : 'opacity-60 cursor-not-allowed bg-slate-50/40'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!canDelegate || isSaving}
                              onChange={() => handleTogglePermission(def.key)}
                              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs sm:text-sm font-bold text-slate-900">
                                  {def.label}
                                </span>
                                {def.defaultForEmployee && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                    Baseline
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                                {def.description}
                              </p>
                              {overrideMeta?.grantedByName && (
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                  Last {overrideMeta.isGranted ? 'granted' : 'revoked'} by{' '}
                                  {overrideMeta.grantedByName}
                                </p>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="md"
                disabled={isSaving}
                onClick={() => setEditingEmployee(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={isSaving}
                isLoading={isSaving}
                onClick={handleSaveAccess}
                icon={<Save className="w-4 h-4" />}
              >
                Save Access
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
