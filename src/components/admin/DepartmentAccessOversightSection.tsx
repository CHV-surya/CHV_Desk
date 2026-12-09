import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert,
  RefreshCw,
  X,
  UserMinus,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  fetchAdminDepartmentAccessOverview,
  adminRevokeDepartmentAccess,
  type AdminAccessOverviewRecord,
} from '../../lib/departmentAccess';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';

export const DepartmentAccessOversightSection: React.FC = () => {
  const navigate = useNavigate();
  const [records, setRecords] = useState<AdminAccessOverviewRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadOverview = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) setIsLoading(true);
      const data = await fetchAdminDepartmentAccessOverview();
      setRecords(data.records || []);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to load department-level access assignments.',
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchAdminDepartmentAccessOverview()
      .then((data) => {
        if (active) setRecords(data.records || []);
      })
      .catch(() => {
        // Non-blocking initial error
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRevokePermission = async (
    record: AdminAccessOverviewRecord,
    permissionKey: string,
    permissionLabel: string
  ) => {
    const key = `${record.userId}:${record.departmentId}:${permissionKey}`;
    if (busyKey) return;
    setBusyKey(key);
    setFeedback(null);

    try {
      const updated = await adminRevokeDepartmentAccess({
        userId: record.userId,
        departmentId: record.departmentId,
        permissionKey,
      });
      setRecords(updated.records || []);
      setFeedback({
        type: 'success',
        message: `Revoked "${permissionLabel}" from ${record.fullName} in ${record.departmentName}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to revoke permission.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevokeDeptManager = async (record: AdminAccessOverviewRecord) => {
    const key = `mgr:${record.userId}:${record.departmentId}`;
    if (busyKey) return;
    setBusyKey(key);
    setFeedback(null);

    try {
      const updated = await adminRevokeDepartmentAccess({
        userId: record.userId,
        departmentId: record.departmentId,
        revokeDepartmentManager: true,
      });
      setRecords(updated.records || []);
      setFeedback({
        type: 'success',
        message: `Revoked ${record.departmentName} Department Manager access for ${record.fullName}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to revoke department manager access.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="glass-card rounded-2xl p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-indigo-600" />
            Department-Level Access &amp; Manager Promotions (Admin Oversight)
          </h2>
          <p className="text-xs sm:text-[13px] text-slate-500 mt-0.5 font-medium">
            Review delegated permissions granted by department managers and revoke access at any time
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/manager/employee-access')}
            icon={<ExternalLink className="w-3.5 h-3.5" />}
          >
            Manage Dept Access
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadOverview(true)}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
          >
            Refresh
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role="alert"
          className={`p-3 rounded-xl text-xs sm:text-sm flex items-center gap-2 font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {isLoading ? (
        <p className="py-6 text-center text-xs text-slate-400">
          Loading department-level access records...
        </p>
      ) : records.length === 0 ? (
        <p className="py-6 text-center text-xs sm:text-sm text-slate-400">
          No department-level Manager promotions or delegated permission overrides have been configured yet.
        </p>
      ) : (
        <div className="overflow-x-auto border border-slate-200/80 rounded-xl">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-3.5">Department</th>
                <th className="py-3 px-3.5">Dept Role</th>
                <th className="py-3 px-4">Delegated Permissions &amp; Granter</th>
                <th className="py-3 px-4 text-right">Admin Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((rec) => {
                const grantedPerms = rec.permissions.filter((p) => p.isGranted);
                const rowKey = `${rec.userId}:${rec.departmentId}`;

                return (
                  <tr key={rowKey} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{rec.fullName}</div>
                      <div className="text-[11px] font-mono text-slate-400">@{rec.username}</div>
                    </td>

                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700">
                        {rec.departmentName}
                      </span>
                    </td>

                    <td className="py-3 px-3.5 whitespace-nowrap">
                      {rec.departmentRole === 'department_manager' ? (
                        <div>
                          <Badge variant="blue" dot size="sm">
                            Dept Manager
                          </Badge>
                          {rec.departmentRoleGrantedByName && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              Promoted by {rec.departmentRoleGrantedByName}
                            </div>
                          )}
                        </div>
                      ) : (
                        <Badge variant="neutral" size="sm">
                          Employee
                        </Badge>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {grantedPerms.length === 0 ? (
                        <span className="text-xs text-slate-400 italic">
                          No active explicit grants
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {grantedPerms.map((p) => {
                            const permBusy = busyKey === `${rowKey}:${p.key}`;
                            return (
                              <span
                                key={p.key}
                                title={
                                  p.grantedByName
                                    ? `Granted by ${p.grantedByName}`
                                    : 'Explicitly granted'
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200"
                              >
                                <span>{p.label}</span>
                                {p.grantedByName && (
                                  <span className="text-[10px] text-blue-500 font-normal">
                                    ({p.grantedByName})
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={Boolean(busyKey)}
                                  onClick={() => handleRevokePermission(rec, p.key, p.label)}
                                  className="ml-0.5 p-0.5 rounded hover:bg-rose-100 text-blue-600 hover:text-rose-600 disabled:opacity-40"
                                  title={`Revoke ${p.label}`}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                                {permBusy && <span className="text-[10px]">...</span>}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {rec.departmentRole === 'department_manager' ? (
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={Boolean(busyKey)}
                          isLoading={busyKey === `mgr:${rowKey}`}
                          onClick={() => handleRevokeDeptManager(rec)}
                          icon={<UserMinus className="w-3.5 h-3.5" />}
                        >
                          Revoke Dept Manager
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
