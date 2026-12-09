import React, { useState } from 'react';
import { LogIn, LogOut, Clock, CheckCircle2, AlertCircle, MapPin, MapPinOff, RefreshCw } from 'lucide-react';
import { CapturedLocation, DailyActivity } from '../../types';
import { captureAttendanceLocation } from '../../lib/geolocation';
import { computeLiveShiftDuration, type ShiftDurationEvaluation } from '../../lib/shiftDuration';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { EndShiftConfirmModal } from './EndShiftConfirmModal';

interface JoinEndTrackerProps {
  activity?: DailyActivity;
  onJoin: (
    location: CapturedLocation
  ) => { success: boolean; message: string } | Promise<{ success: boolean; message: string }>;
  onEnd: (
    location: CapturedLocation
  ) => { success: boolean; message: string } | Promise<{ success: boolean; message: string }>;
  departmentName: string;
}

export const JoinEndTracker: React.FC<JoinEndTrackerProps> = ({
  activity,
  onJoin,
  onEnd,
  departmentName,
}) => {
  const [feedbackMessage, setFeedbackMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [locationError, setLocationError] = useState<{ message: string; guidance: string } | null>(null);
  const [joinStage, setJoinStage] = useState<'idle' | 'locating' | 'submitting'>('idle');

  // END confirmation dialog + END location capture states
  const [endDialogOpen, setEndDialogOpen] = useState(false);
  const [endDurationEval, setEndDurationEval] = useState<ShiftDurationEvaluation | null>(null);
  const [endStage, setEndStage] = useState<'idle' | 'locating' | 'submitting'>('idle');
  const [endLocationError, setEndLocationError] = useState<{ message: string; guidance: string } | null>(null);
  const [endSubmitError, setEndSubmitError] = useState<string | null>(null);

  const isJoining = joinStage !== 'idle';
  const isEnding = endStage !== 'idle';
  const hasJoined = Boolean(activity?.joinTime);
  const status = activity?.status || 'not-joined';

  const handleJoinClick = async () => {
    if (isJoining || hasJoined) return;

    setFeedbackMessage(null);
    setLocationError(null);
    setJoinStage('locating');

    try {
      const locResult = await captureAttendanceLocation();
      if (!locResult.ok) {
        setJoinStage('idle');
        setLocationError({
          message: locResult.message,
          guidance: locResult.guidance,
        });
        return;
      }

      setJoinStage('submitting');
      const result = await onJoin(locResult.location);
      setJoinStage('idle');

      setFeedbackMessage({
        text: result.message,
        type: result.success ? 'success' : 'error',
      });
      if (result.success) {
        setTimeout(() => setFeedbackMessage(null), 4000);
      }
    } catch (err: any) {
      setJoinStage('idle');
      setFeedbackMessage({
        text: err?.message || 'Failed to record join time',
        type: 'error',
      });
    }
  };

  // Step 1 of END: evaluate current duration and show 8-hour confirmation dialog BEFORE capturing location
  const handleEndClick = () => {
    if (isEnding || !hasJoined) return;
    setEndLocationError(null);
    setEndSubmitError(null);
    setEndDurationEval(computeLiveShiftDuration(activity, new Date()));
    setEndDialogOpen(true);
  };

  // Step 2 of END (Cancel): close dialog, keep shift active, do NOT request location
  const handleCancelEnd = () => {
    if (isEnding) return;
    setEndDialogOpen(false);
    setEndLocationError(null);
    setEndSubmitError(null);
  };

  // Step 2 of END (Confirm): capture fresh browser location, then submit END API
  const handleConfirmEnd = async () => {
    if (isEnding || !hasJoined) return;

    setEndLocationError(null);
    setEndSubmitError(null);
    setFeedbackMessage(null);
    setEndStage('locating');

    try {
      const locResult = await captureAttendanceLocation();
      if (!locResult.ok) {
        setEndStage('idle');
        setEndLocationError({
          message: locResult.message,
          guidance: locResult.guidance,
        });
        return;
      }

      setEndStage('submitting');
      const result = await onEnd(locResult.location);
      setEndStage('idle');

      if (!result.success) {
        setEndSubmitError(result.message);
        return;
      }

      setEndDialogOpen(false);
      setEndLocationError(null);
      setEndSubmitError(null);
      setFeedbackMessage({
        text: result.message,
        type: 'success',
      });
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err: any) {
      setEndStage('idle');
      setEndSubmitError(err?.message || 'Failed to record end time');
    }
  };

  return (
    <div className="glass-card rounded-2xl p-6 sm:p-7">
      {/* Header with status badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2.5">
            <h3 className="text-base sm:text-[17px] font-extrabold uppercase tracking-wider text-slate-900">
              Shift Attendance Controller
            </h3>
            <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
              {departmentName}
            </span>
          </div>
          <p className="text-xs sm:text-[13px] text-slate-500 mt-1 font-medium">
            System time and current location are recorded automatically upon JOIN and END
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">Session Status:</span>
          <Badge status={status} dot size="md" />
        </div>
      </div>

      {/* Mandatory location error banner with Retry */}
      {locationError && !hasJoined && (
        <div
          role="alert"
          className="mt-4 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <MapPinOff className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-rose-900">{locationError.message}</p>
              <p className="text-xs text-rose-700 font-medium leading-relaxed">
                {locationError.guidance}
              </p>
            </div>
          </div>
          <Button
            variant="danger"
            size="sm"
            onClick={handleJoinClick}
            disabled={isJoining}
            isLoading={isJoining}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            className="flex-shrink-0 self-start sm:self-center"
          >
            Retry
          </Button>
        </div>
      )}

      {/* Notification banner if action clicked */}
      {feedbackMessage && (
        <div
          className={`mt-4 p-3.5 rounded-xl text-sm flex items-center gap-2.5 transition-all animate-in fade-in font-medium ${
            feedbackMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {feedbackMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
          )}
          <span>{feedbackMessage.text}</span>
        </div>
      )}

      {/* Action Buttons & Timestamps Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-5">
        {/* JOIN Card */}
        <div
          className={`p-5 rounded-2xl border transition-all ${
            hasJoined
              ? 'bg-slate-50 border-slate-200 opacity-90'
              : 'bg-blue-50/30 border-blue-200/80 hover:border-blue-300 shadow-sm'
          }`}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shadow-sm ${
                  hasJoined ? 'bg-slate-200 text-slate-600' : 'bg-blue-600 text-white'
                }`}
              >
                <LogIn className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-extrabold text-slate-900 text-sm uppercase tracking-wide">
                  JOIN WORK DAY
                </h4>
                <p className="text-xs text-slate-400 font-medium">
                  Records official start time &amp; verifies location
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-200/60 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                Recorded Join Time
              </span>
              <span className="text-base sm:text-lg font-mono font-bold text-slate-900 mt-0.5 block">
                {activity?.joinTime ? (
                  activity.joinTime
                ) : (
                  <span className="text-slate-400 font-sans font-normal text-sm">Not recorded</span>
                )}
              </span>
            </div>

            <Button
              variant="primary"
              size="md"
              disabled={hasJoined || isJoining}
              isLoading={isJoining}
              onClick={handleJoinClick}
              icon={<LogIn className="w-4 h-4" />}
              className="px-5"
            >
              {hasJoined
                ? 'Clocked In'
                : joinStage === 'locating'
                  ? 'Capturing location...'
                  : joinStage === 'submitting'
                    ? 'Marking attendance...'
                    : 'Click to JOIN'}
            </Button>
          </div>

          {hasJoined ? (
            <p className="text-xs text-slate-500 mt-2.5 flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              JOIN is recorded once per calendar date.
            </p>
          ) : (
            <p className="text-xs text-slate-500 mt-2.5 flex items-center gap-1.5 font-medium">
              <MapPin className="w-3.5 h-3.5 text-blue-600 flex-shrink-0" />
              Location permission is required when clicking JOIN.
            </p>
          )}
        </div>

        {/* END Card */}
        <div
          className={`p-5 rounded-2xl border transition-all ${
            !hasJoined
              ? 'bg-slate-50/50 border-slate-200 opacity-60'
              : 'bg-purple-50/30 border-purple-200/80 hover:border-purple-300 shadow-sm'
          }`}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shadow-sm ${
                  hasJoined ? 'bg-purple-600 text-white' : 'bg-slate-200 text-slate-500'
                }`}
              >
                <LogOut className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-extrabold text-slate-900 text-sm uppercase tracking-wide">
                  END WORK DAY
                </h4>
                <p className="text-xs text-slate-400 font-medium">Can be updated multiple times throughout shift</p>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-200/60 flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                Latest End Recorded
              </span>
              <span className="text-base sm:text-lg font-mono font-bold text-slate-900 mt-0.5 block">
                {activity?.endTime ? (
                  activity.endTime
                ) : (
                  <span className="text-slate-400 font-sans font-normal text-sm">Session active</span>
                )}
              </span>
            </div>

            <Button
              variant="secondary"
              size="md"
              disabled={!hasJoined || isEnding}
              isLoading={isEnding}
              onClick={handleEndClick}
              icon={<LogOut className="w-4 h-4" />}
              className="px-5"
            >
              {endStage === 'locating'
                ? 'Capturing location...'
                : endStage === 'submitting'
                  ? 'Ending shift...'
                  : activity?.endTime
                    ? 'Update END'
                    : 'Click to END'}
            </Button>
          </div>

          {activity?.workingHours && (
            <p className="text-xs text-purple-700 mt-2.5 flex items-center gap-1.5 font-mono font-bold">
              <Clock className="w-3.5 h-3.5 text-purple-600" />
              Shift Duration: {activity.workingHours}
            </p>
          )}
        </div>
      </div>

      {/* 8-Hour Shift Confirmation & END Location Modal */}
      <EndShiftConfirmModal
        isOpen={endDialogOpen}
        duration={endDurationEval}
        stage={endStage}
        locationError={endLocationError}
        submitError={endSubmitError}
        onCancel={handleCancelEnd}
        onConfirm={handleConfirmEnd}
      />
    </div>
  );
};
