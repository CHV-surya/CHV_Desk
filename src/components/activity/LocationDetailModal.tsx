import React from 'react';
import { MapPin, Compass, Clock, Crosshair, ExternalLink, Building2 } from 'lucide-react';
import { Modal } from '../common/Modal';
import {
  formatAccuracyMeters,
  formatLocationCapturedAtIST,
  getDisplayLocationLabel,
} from '../../lib/geolocation';

export interface LocationDetailRecord {
  locationType?: 'JOIN' | 'END';
  employeeName: string;
  departmentLabel: string;
  date: string;
  actionTime?: string | null;
  joinTime?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locationAccuracy?: number | null;
  locationCapturedAt?: string | null;
  locationLabel?: string | null;
  locationAddress?: string | null;
}

interface LocationDetailModalProps {
  record: LocationDetailRecord | null;
  isOpen: boolean;
  onClose: () => void;
}

export const LocationDetailModal: React.FC<LocationDetailModalProps> = ({
  record,
  isOpen,
  onClose,
}) => {
  if (!record) return null;

  const hasCoords =
    typeof record.latitude === 'number' &&
    typeof record.longitude === 'number' &&
    Number.isFinite(record.latitude) &&
    Number.isFinite(record.longitude);

  const compactLabel = getDisplayLocationLabel(record);
  const mapsUrl = hasCoords
    ? `https://www.google.com/maps?q=${encodeURIComponent(`${record.latitude},${record.longitude}`)}`
    : null;

  const isEnd = record.locationType === 'END';
  const displayTime = record.actionTime ?? record.joinTime ?? null;
  const modalTitle = isEnd ? 'END Attendance Location' : 'JOIN Attendance Location';
  const timeSubtitle = displayTime
    ? isEnd
      ? ` • Ended at ${displayTime}`
      : ` • Joined at ${displayTime}`
    : '';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={modalTitle}
      subtitle={`${record.date}${timeSubtitle}`}
      maxWidth="md"
    >
      <div className="space-y-4">
        {/* Employee & Department Header */}
        <div className="flex items-center justify-between gap-3 p-4 bg-slate-50/90 border border-slate-200/80 rounded-xl">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl text-white flex items-center justify-center font-bold text-sm flex-shrink-0 shadow-sm ${
                isEnd ? 'bg-purple-600' : 'bg-blue-600'
              }`}
            >
              {record.employeeName.charAt(0)}
            </div>
            <div className="min-w-0">
              <h4 className="font-bold text-slate-900 text-sm sm:text-base truncate">
                {record.employeeName}
              </h4>
              <div className="flex items-center gap-1.5 mt-0.5 text-xs text-slate-500 font-medium truncate">
                <Building2 className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                <span className="truncate">{record.departmentLabel || 'Assigned Unit'}</span>
              </div>
            </div>
          </div>
          {mapsUrl && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors flex-shrink-0"
            >
              <span>Open Map</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        {!hasCoords ? (
          <div className="p-6 text-center bg-slate-50 border border-slate-200/80 rounded-xl text-slate-500 text-sm">
            Location was not recorded for this attendance entry.
          </div>
        ) : (
          <>
            {/* Resolved Address Card */}
            <div className="p-4 bg-white border border-slate-200/80 rounded-xl shadow-sm space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <MapPin className="w-4 h-4 text-blue-600" />
                <span>Resolved Location</span>
              </div>
              {compactLabel && (
                <p className="text-sm sm:text-base font-bold text-slate-900">{compactLabel}</p>
              )}
              {record.locationAddress ? (
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {record.locationAddress}
                </p>
              ) : (
                <p className="text-xs text-slate-400 italic">
                  Full street address unavailable — exact GPS coordinates were captured below.
                </p>
              )}
            </div>

            {/* Coordinates & Accuracy Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 bg-slate-50/80 border border-slate-200/80 rounded-xl">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
                  <Compass className="w-3.5 h-3.5 text-blue-600" />
                  Latitude
                </span>
                <p className="text-sm font-mono font-bold text-slate-900">
                  {record.latitude!.toFixed(6)}
                </p>
              </div>

              <div className="p-3.5 bg-slate-50/80 border border-slate-200/80 rounded-xl">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
                  <Compass className="w-3.5 h-3.5 text-blue-600" />
                  Longitude
                </span>
                <p className="text-sm font-mono font-bold text-slate-900">
                  {record.longitude!.toFixed(6)}
                </p>
              </div>

              <div className="p-3.5 bg-slate-50/80 border border-slate-200/80 rounded-xl">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
                  <Crosshair className="w-3.5 h-3.5 text-emerald-600" />
                  Accuracy
                </span>
                <p className="text-sm font-mono font-bold text-emerald-700">
                  {formatAccuracyMeters(record.locationAccuracy)}
                </p>
              </div>
            </div>

            {/* Captured Timestamp */}
            <div className="p-3.5 bg-slate-50/80 border border-slate-200/80 rounded-xl flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                Captured Timestamp
              </span>
              <span className="text-xs sm:text-sm font-mono font-semibold text-slate-800">
                {formatLocationCapturedAtIST(record.locationCapturedAt)}
              </span>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
