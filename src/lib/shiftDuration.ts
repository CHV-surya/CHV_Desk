import type { DailyActivity } from '../types';

export const EIGHT_HOURS_MINUTES = 8 * 60; // Exactly 480 minutes

export const UNDER_EIGHT_HOURS_MESSAGE =
  'You have worked less than 8 hours. Do you want to end this shift?';

export const COMPLETED_EIGHT_HOURS_MESSAGE =
  'You have completed 8 hours. Do you want to end this shift?';

export interface ShiftDurationEvaluation {
  totalMinutes: number;
  hours: number;
  minutes: number;
  formatted: string;
  hasCompletedEightHours: boolean;
  variant: 'warning' | 'success';
  confirmationMessage: string;
}

/**
 * Parses a fallback IST date (YYYY-MM-DD) + 12-hour time string ("09:15 AM") into a Date
 * only when the exact ISO joinTimestamp is unavailable.
 */
function parseFallbackJoinDateIST(dateStr?: string | null, time12h?: string | null): Date | null {
  if (!dateStr || !time12h) return null;
  const match = time12h.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3].toUpperCase();

  if (meridiem === 'AM') {
    if (hour === 12) hour = 0;
  } else {
    if (hour !== 12) hour += 12;
  }

  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const parsed = new Date(`${dateStr}T${hh}:${mm}:00+05:30`);
  return isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Evaluates current working duration from JOIN timestamp to `now` using exact floored minutes
 * (matching backend calculateWorkingDuration) so the 8-hour (480 min) threshold is never rounded.
 */
export function computeLiveShiftDuration(
  activity?: Pick<DailyActivity, 'joinTimestamp' | 'joinTime' | 'date' | 'workingMinutes'>,
  now: Date = new Date()
): ShiftDurationEvaluation {
  let totalMinutes = 0;

  let startDate: Date | null = null;
  if (activity?.joinTimestamp) {
    const parsed = new Date(activity.joinTimestamp);
    if (!isNaN(parsed.getTime())) {
      startDate = parsed;
    }
  }

  if (!startDate && activity?.date && activity?.joinTime) {
    startDate = parseFallbackJoinDateIST(activity.date, activity.joinTime);
  }

  if (startDate) {
    const diffMs = Math.max(0, now.getTime() - startDate.getTime());
    totalMinutes = Math.floor(diffMs / 60000);
  } else if (typeof activity?.workingMinutes === 'number' && Number.isFinite(activity.workingMinutes)) {
    totalMinutes = Math.max(0, Math.floor(activity.workingMinutes));
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const formatted =
    hours > 0 ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${minutes}m`;

  const hasCompletedEightHours = totalMinutes >= EIGHT_HOURS_MINUTES;

  return {
    totalMinutes,
    hours,
    minutes,
    formatted,
    hasCompletedEightHours,
    variant: hasCompletedEightHours ? 'success' : 'warning',
    confirmationMessage: hasCompletedEightHours
      ? COMPLETED_EIGHT_HOURS_MESSAGE
      : UNDER_EIGHT_HOURS_MESSAGE,
  };
}
