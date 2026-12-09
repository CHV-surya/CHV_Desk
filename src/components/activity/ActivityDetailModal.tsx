import React from 'react';
import { FileText, MapPin, ExternalLink } from 'lucide-react';
import { DailyActivity } from '../../types';
import {
  formatAccuracyMeters,
  formatLocationCapturedAtIST,
  getDisplayLocationLabel,
} from '../../lib/geolocation';
import { Modal } from '../common/Modal';
import { Badge } from '../common/Badge';

interface ActivityDetailModalProps {
  activity: DailyActivity | null;
  isOpen: boolean;
  onClose: () => void;
  showLocation?: boolean;
}

export const ActivityDetailModal: React.FC<ActivityDetailModalProps> = ({
  activity,
  isOpen,
  onClose,
  showLocation = false,
}) => {
  if (!activity) return null;

  const hasJoinCoords =
    typeof activity.latitude === 'number' &&
    typeof activity.longitude === 'number' &&
    Number.isFinite(activity.latitude) &&
    Number.isFinite(activity.longitude);

  const joinCompactLabel = getDisplayLocationLabel(activity);
  const joinMapsUrl = hasJoinCoords
    ? `https://www.google.com/maps?q=${encodeURIComponent(`${activity.latitude},${activity.longitude}`)}`
    : null;

  const hasEndCoords =
    typeof activity.endLatitude === 'number' &&
    typeof activity.endLongitude === 'number' &&
    Number.isFinite(activity.endLatitude) &&
    Number.isFinite(activity.endLongitude);

  const endCompactLabel = getDisplayLocationLabel({
    latitude: activity.endLatitude,
    longitude: activity.endLongitude,
    locationLabel: activity.endLocationLabel,
  });
  const endMapsUrl = hasEndCoords
    ? `https://www.google.com/maps?q=${encodeURIComponent(`${activity.endLatitude},${activity.endLongitude}`)}`
    : null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Employee Daily Activity Record"
      subtitle={`Date: ${activity.date}`}
      maxWidth="md"
    >
      <div className="space-y-4">
        {/* Employee & Dept Profile Card */}
        <div className="flex items-center justify-between gap-3 p-4 bg-slate-50/80 border border-slate-200/80 rounded-xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm flex-shrink-0 shadow-sm">
              {activity.employeeName.charAt(0)}
            </div>
            <div>
              <h4 className="font-bold text-slate-900 text-sm sm:text-base">{activity.employeeName}</h4>
              <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500 font-mono">
                <span>{activity.departmentName}</span>
                <span>•</span>
                <span>{activity.date}</span>
              </div>
            </div>
          </div>
          <Badge status={activity.status} dot size="md" />
        </div>

        {/* Timestamps Grid */}
        <div className="grid grid-cols-3 gap-3">
          <div className="p-3 bg-white border border-slate-200/80 rounded-xl text-center shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">
              Join Time
            </span>
            <p className="text-sm sm:text-base font-mono font-bold text-slate-800">
              {activity.joinTime || <span className="text-slate-400 font-sans font-normal">—</span>}
            </p>
          </div>

          <div className="p-3 bg-white border border-slate-200/80 rounded-xl text-center shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">
              Latest End
            </span>
            <p className="text-sm sm:text-base font-mono font-bold text-slate-800">
              {activity.endTime || <span className="text-slate-400 font-sans font-normal">—</span>}
            </p>
          </div>

          <div className="p-3 bg-white border border-slate-200/80 rounded-xl text-center shadow-sm">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">
              Duration
            </span>
            <p className="text-sm sm:text-base font-mono font-bold text-emerald-600">
              {activity.workingHours || (activity.joinTime ? 'Active...' : '0h 0m')}
            </p>
          </div>
        </div>

        {/* Captured JOIN & END Locations (Admin view only) */}
        {showLocation && (
          <div className="space-y-3">
            {/* JOIN Location */}
            <div className="p-4 bg-slate-50/80 border border-slate-200/80 rounded-xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-xs sm:text-[13px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-blue-600" />
                  JOIN Attendance Location
                </h5>
                {joinMapsUrl && (
                  <a
                    href={joinMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-800"
                  >
                    <span>Open Map</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {hasJoinCoords ? (
                <div className="space-y-1.5 text-xs">
                  {joinCompactLabel && (
                    <p className="text-sm font-bold text-slate-900">{joinCompactLabel}</p>
                  )}
                  {activity.locationAddress && (
                    <p className="text-slate-600 leading-relaxed">{activity.locationAddress}</p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 font-mono text-slate-700">
                    <div className="bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                      <span className="text-[10px] font-sans font-bold text-slate-400 uppercase block">
                        Latitude
                      </span>
                      <span className="font-bold">{activity.latitude!.toFixed(6)}</span>
                    </div>
                    <div className="bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                      <span className="text-[10px] font-sans font-bold text-slate-400 uppercase block">
                        Longitude
                      </span>
                      <span className="font-bold">{activity.longitude!.toFixed(6)}</span>
                    </div>
                    <div className="bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                      <span className="text-[10px] font-sans font-bold text-slate-400 uppercase block">
                        Accuracy
                      </span>
                      <span className="font-bold text-emerald-700">
                        {formatAccuracyMeters(activity.locationAccuracy)}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono pt-0.5">
                    Captured: {formatLocationCapturedAtIST(activity.locationCapturedAt)}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">Not recorded</p>
              )}
            </div>

            {/* END Location */}
            <div className="p-4 bg-slate-50/80 border border-slate-200/80 rounded-xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-xs sm:text-[13px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-purple-600" />
                  END Attendance Location
                </h5>
                {endMapsUrl && (
                  <a
                    href={endMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-purple-600 hover:text-purple-800"
                  >
                    <span>Open Map</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {hasEndCoords ? (
                <div className="space-y-1.5 text-xs">
                  {endCompactLabel && (
                    <p className="text-sm font-bold text-slate-900">{endCompactLabel}</p>
                  )}
                  {activity.endLocationAddress && (
                    <p className="text-slate-600 leading-relaxed">{activity.endLocationAddress}</p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 font-mono text-slate-700">
                    <div className="bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                      <span className="text-[10px] font-sans font-bold text-slate-400 uppercase block">
                        Latitude
                      </span>
                      <span className="font-bold">{activity.endLatitude!.toFixed(6)}</span>
                    </div>
                    <div className="bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                      <span className="text-[10px] font-sans font-bold text-slate-400 uppercase block">
                        Longitude
                      </span>
                      <span className="font-bold">{activity.endLongitude!.toFixed(6)}</span>
                    </div>
                    <div className="bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                      <span className="text-[10px] font-sans font-bold text-slate-400 uppercase block">
                        Accuracy
                      </span>
                      <span className="font-bold text-emerald-700">
                        {formatAccuracyMeters(activity.endLocationAccuracy)}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono pt-0.5">
                    Captured: {formatLocationCapturedAtIST(activity.endLocationCapturedAt)}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">Not recorded</p>
              )}
            </div>
          </div>
        )}

        {/* Full Daily Notes */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h5 className="text-xs sm:text-[13px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-600" />
              Daily Accomplishment Notes
            </h5>
            {activity.lastSavedNotesTime && (
              <span className="text-xs text-slate-400 font-mono">
                Updated {activity.lastSavedNotesTime}
              </span>
            )}
          </div>
          <div className="p-4 bg-slate-50/80 border border-slate-200/80 rounded-xl min-h-[120px] text-sm text-slate-800 leading-relaxed whitespace-pre-wrap font-sans">
            {activity.notes ? (
              activity.notes
            ) : (
              <span className="text-slate-400 italic">No daily notes entered yet for this date.</span>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
