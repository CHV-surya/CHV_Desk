import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MapPin,
  MapPinOff,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import type { ShiftDurationEvaluation } from '../../lib/shiftDuration';

interface EndShiftConfirmModalProps {
  isOpen: boolean;
  duration: ShiftDurationEvaluation | null;
  stage: 'idle' | 'locating' | 'submitting';
  locationError: { message: string; guidance: string } | null;
  submitError: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export const EndShiftConfirmModal: React.FC<EndShiftConfirmModalProps> = ({
  isOpen,
  duration,
  stage,
  locationError,
  submitError,
  onCancel,
  onConfirm,
}) => {
  if (!duration) return null;

  const isBusy = stage !== 'idle';
  const isCompleted = duration.hasCompletedEightHours;

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isBusy) onCancel();
      }}
      title={isCompleted ? 'Confirm End Shift' : 'Early Shift End Warning'}
      subtitle="Please review your current working duration before clocking out"
      maxWidth="sm"
    >
      <div className="space-y-4">
        {/* Status Hero Card: Red warning (< 8h) vs Green confirmation (>= 8h) */}
        <div
          className={`p-4 rounded-2xl border flex items-start gap-3.5 ${
            isCompleted
              ? 'bg-emerald-50/90 border-emerald-200 text-emerald-950'
              : 'bg-rose-50/90 border-rose-200 text-rose-950'
          }`}
        >
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm ${
              isCompleted ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
            }`}
          >
            {isCompleted ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <AlertTriangle className="w-5 h-5" />
            )}
          </div>

          <div className="space-y-1.5 min-w-0">
            <h4
              className={`text-sm sm:text-base font-extrabold tracking-tight ${
                isCompleted ? 'text-emerald-800' : 'text-rose-800'
              }`}
            >
              {isCompleted ? '8 Hours Completed' : 'Less Than 8 Hours Worked'}
            </h4>
            <p
              className={`text-sm font-semibold leading-snug ${
                isCompleted ? 'text-emerald-900' : 'text-rose-900'
              }`}
            >
              {duration.confirmationMessage}
            </p>
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold mt-1 border ${
                isCompleted
                  ? 'bg-white text-emerald-700 border-emerald-200'
                  : 'bg-white text-rose-700 border-rose-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Working Duration: {duration.formatted}</span>
            </div>
          </div>
        </div>

        {/* Location Error Banner with Retry guidance */}
        {locationError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5"
          >
            <MapPinOff className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="text-xs sm:text-sm font-bold text-rose-900">{locationError.message}</p>
              <p className="text-xs text-rose-700 font-medium leading-relaxed">
                {locationError.guidance}
              </p>
            </div>
          </div>
        )}

        {/* API Submit Error Banner */}
        {submitError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-center gap-2.5 text-xs sm:text-sm font-semibold"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Location Notice */}
        <p className="text-xs text-slate-500 flex items-center gap-1.5 font-medium px-0.5">
          <MapPin className="w-3.5 h-3.5 text-blue-600 flex-shrink-0" />
          Confirming will capture your current browser location to record shift END.
        </p>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
          <Button
            type="button"
            variant="outline"
            size="md"
            disabled={isBusy}
            onClick={onCancel}
          >
            Cancel
          </Button>

          {isCompleted ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={onConfirm}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isBusy ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : locationError ? (
                <RefreshCw className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>
                {stage === 'locating'
                  ? 'Capturing location...'
                  : stage === 'submitting'
                    ? 'Ending shift...'
                    : locationError
                      ? 'Retry & Confirm End Shift'
                      : 'Confirm End Shift'}
              </span>
            </button>
          ) : (
            <Button
              type="button"
              variant="danger"
              size="md"
              disabled={isBusy}
              isLoading={isBusy}
              onClick={onConfirm}
              icon={locationError ? <RefreshCw className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            >
              {stage === 'locating'
                ? 'Capturing location...'
                : stage === 'submitting'
                  ? 'Ending shift...'
                  : locationError
                    ? 'Retry & Confirm End Shift'
                    : 'Confirm End Shift'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};
