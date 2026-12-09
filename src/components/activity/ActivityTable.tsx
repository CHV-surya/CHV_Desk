import React, { useState } from 'react';
import { MapPin } from 'lucide-react';
import { DailyActivity } from '../../types';
import { getDisplayLocationLabel } from '../../lib/geolocation';
import { Badge } from '../common/Badge';
import { ActivityDetailModal } from './ActivityDetailModal';
import { LocationDetailModal, LocationDetailRecord } from './LocationDetailModal';

interface ActivityTableProps {
  activities: DailyActivity[];
  showEmployeeName?: boolean;
  showLocation?: boolean;
}

export const ActivityTable: React.FC<ActivityTableProps> = ({
  activities,
  showEmployeeName = true,
  showLocation = false,
}) => {
  const [selectedActivity, setSelectedActivity] = useState<DailyActivity | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<LocationDetailRecord | null>(null);

  const totalCols = 8 + (showEmployeeName ? 1 : 0) + (showLocation ? 2 : 0);

  return (
    <div className="glass-card rounded-2xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50/70 border-b border-slate-200/70 text-xs font-bold text-slate-500 uppercase tracking-wider">
              <th className="py-3.5 px-4 font-bold">Date</th>
              {showEmployeeName && <th className="py-3.5 px-4 font-bold">Employee</th>}
              <th className="py-3.5 px-3.5 font-bold">Department</th>
              <th className="py-3.5 px-3.5 font-bold">Join Time</th>
              <th className="py-3.5 px-3.5 font-bold">End Time</th>
              <th className="py-3.5 px-3.5 font-bold">Duration</th>
              <th className="py-3.5 px-3.5 font-bold">Status</th>
              {showLocation && <th className="py-3.5 px-3.5 font-bold">JOIN Location</th>}
              {showLocation && <th className="py-3.5 px-3.5 font-bold">END Location</th>}
              <th className="py-3.5 px-4 font-bold">Notes Summary</th>
              <th className="py-3.5 px-4 text-right font-bold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100/90">
            {activities.length === 0 ? (
              <tr>
                <td
                  colSpan={totalCols}
                  className="py-12 text-center text-slate-400 text-sm"
                >
                  No daily activity records found.
                </td>
              </tr>
            ) : (
              activities.map((act) => {
                const joinLocationLabel = getDisplayLocationLabel(act);
                const hasJoinLocation =
                  typeof act.latitude === 'number' &&
                  typeof act.longitude === 'number';

                const endLocationLabel = getDisplayLocationLabel({
                  latitude: act.endLatitude,
                  longitude: act.endLongitude,
                  locationLabel: act.endLocationLabel,
                });
                const hasEndLocation =
                  typeof act.endLatitude === 'number' &&
                  typeof act.endLongitude === 'number';

                return (
                <tr key={act.id} className="hover:bg-blue-50/30 transition-colors">
                  {/* Date */}
                  <td className="py-3.5 px-4 font-mono text-xs sm:text-[13px] text-slate-700 font-medium">
                    {act.date}
                  </td>

                  {/* Employee Name (if admin view) */}
                  {showEmployeeName && (
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs border border-slate-200 flex-shrink-0 shadow-sm">
                          {act.employeeName.charAt(0)}
                        </div>
                        <span className="font-bold text-slate-900 text-sm sm:text-[15px] truncate">
                          {act.employeeName}
                        </span>
                      </div>
                    </td>
                  )}

                  {/* Department */}
                  <td className="py-3.5 px-3.5">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 shadow-sm">
                      {act.departmentName}
                    </span>
                  </td>

                  {/* Join Time */}
                  <td className="py-3.5 px-3.5 font-mono text-xs sm:text-[13px] text-slate-700 font-medium">
                    {act.joinTime || <span className="text-slate-300 font-sans">—</span>}
                  </td>

                  {/* End Time */}
                  <td className="py-3.5 px-3.5 font-mono text-xs sm:text-[13px] text-slate-700 font-medium">
                    {act.endTime || <span className="text-slate-300 font-sans">—</span>}
                  </td>

                  {/* Working Hours */}
                  <td className="py-3.5 px-3.5 font-mono font-bold text-xs sm:text-[13px] text-emerald-700">
                    {act.workingHours || (act.joinTime ? <span className="text-blue-600 font-medium font-sans">Active...</span> : '—')}
                  </td>

                  {/* Status */}
                  <td className="py-3.5 px-3.5">
                    <Badge status={act.status} dot size="md" />
                  </td>

                  {/* JOIN Location (Admin only) */}
                  {showLocation && (
                    <td className="py-3.5 px-3.5">
                      {hasJoinLocation && joinLocationLabel ? (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedLocation({
                              locationType: 'JOIN',
                              employeeName: act.employeeName,
                              departmentLabel: act.departmentName,
                              date: act.date,
                              actionTime: act.joinTime,
                              latitude: act.latitude,
                              longitude: act.longitude,
                              locationAccuracy: act.locationAccuracy,
                              locationCapturedAt: act.locationCapturedAt,
                              locationLabel: act.locationLabel,
                              locationAddress: act.locationAddress,
                            })
                          }
                          title={`View JOIN Location: ${act.locationAddress || joinLocationLabel}`}
                          className="inline-flex items-center gap-1.5 max-w-[165px] px-2.5 py-1 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50/70 hover:bg-blue-100 border border-blue-200/80 transition-colors text-left"
                        >
                          <MapPin className="w-3.5 h-3.5 text-blue-600 flex-shrink-0" />
                          <span className="truncate">{joinLocationLabel}</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 italic font-medium">
                          Not recorded
                        </span>
                      )}
                    </td>
                  )}

                  {/* END Location (Admin only) */}
                  {showLocation && (
                    <td className="py-3.5 px-3.5">
                      {hasEndLocation && endLocationLabel ? (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedLocation({
                              locationType: 'END',
                              employeeName: act.employeeName,
                              departmentLabel: act.departmentName,
                              date: act.date,
                              actionTime: act.endTime,
                              latitude: act.endLatitude,
                              longitude: act.endLongitude,
                              locationAccuracy: act.endLocationAccuracy,
                              locationCapturedAt: act.endLocationCapturedAt,
                              locationLabel: act.endLocationLabel,
                              locationAddress: act.endLocationAddress,
                            })
                          }
                          title={`View END Location: ${act.endLocationAddress || endLocationLabel}`}
                          className="inline-flex items-center gap-1.5 max-w-[165px] px-2.5 py-1 rounded-lg text-xs font-semibold text-purple-700 bg-purple-50/70 hover:bg-purple-100 border border-purple-200/80 transition-colors text-left"
                        >
                          <MapPin className="w-3.5 h-3.5 text-purple-600 flex-shrink-0" />
                          <span className="truncate">{endLocationLabel}</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 italic font-medium">
                          Not recorded
                        </span>
                      )}
                    </td>
                  )}

                  {/* Notes Preview */}
                  <td className="py-3.5 px-4 text-xs sm:text-[13px] text-slate-600 max-w-xs truncate font-medium">
                    {act.notes ? (
                      <span className="truncate block" title={act.notes}>{act.notes}</span>
                    ) : (
                      <span className="text-slate-300 italic">No notes</span>
                    )}
                  </td>

                  {/* Action */}
                  <td className="py-3.5 px-4 text-right">
                    <button
                      onClick={() => setSelectedActivity(act)}
                      className="px-3 py-1.5 text-xs sm:text-[13px] font-bold text-slate-700 hover:text-blue-600 hover:bg-blue-50/80 rounded-xl border border-slate-200 hover:border-blue-200 transition-all shadow-sm"
                    >
                      View
                    </button>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <ActivityDetailModal
        activity={selectedActivity}
        isOpen={!!selectedActivity}
        onClose={() => setSelectedActivity(null)}
        showLocation={showLocation}
      />

      {showLocation && (
        <LocationDetailModal
          record={selectedLocation}
          isOpen={Boolean(selectedLocation)}
          onClose={() => setSelectedLocation(null)}
        />
      )}
    </div>
  );
};
