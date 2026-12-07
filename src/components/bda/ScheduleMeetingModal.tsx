import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Calendar,
  Clock,
  User,
  Phone,
  FileText,
  Repeat,
  CalendarDays,
  Plus,
  AlertCircle,
  Link2,
} from 'lucide-react';
import { api } from '../../lib/api';
import type {
  BdaCustomer,
  MeetingScheduleMode,
  RecurrencePattern,
  CreateMeetingsResponse,
} from '../../types/bda';

interface ScheduleMeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (res: CreateMeetingsResponse) => void;
  canLinkCustomer: boolean;
  linkableCustomers?: BdaCustomer[];
}

const WEEKDAY_OPTIONS = [
  { value: 1, short: 'Mon', label: 'Monday' },
  { value: 2, short: 'Tue', label: 'Tuesday' },
  { value: 3, short: 'Wed', label: 'Wednesday' },
  { value: 4, short: 'Thu', label: 'Thursday' },
  { value: 5, short: 'Fri', label: 'Friday' },
  { value: 6, short: 'Sat', label: 'Saturday' },
  { value: 0, short: 'Sun', label: 'Sunday' },
];

function getTodayIST(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function previewRecurringDates(
  startDate: string,
  endDate: string,
  pattern: RecurrencePattern,
  weekdays: number[]
): string[] {
  if (!startDate || !endDate || startDate > endDate) return [];
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startUtc = new Date(Date.UTC(sy, sm - 1, sd));
  const endUtc = new Date(Date.UTC(ey, em - 1, ed));
  if (isNaN(startUtc.getTime()) || isNaN(endUtc.getTime())) return [];

  let allowed: Set<number>;
  if (pattern === 'daily') {
    allowed = new Set([0, 1, 2, 3, 4, 5, 6]);
  } else if (pattern === 'weekly') {
    allowed = new Set(weekdays.length > 0 ? weekdays : [startUtc.getUTCDay()]);
  } else {
    if (weekdays.length === 0) return [];
    allowed = new Set(weekdays);
  }

  const dates: string[] = [];
  const cursor = new Date(startUtc.getTime());
  while (cursor <= endUtc && dates.length <= 185) {
    if (allowed.has(cursor.getUTCDay())) {
      const y = cursor.getUTCFullYear();
      const m = String(cursor.getUTCMonth() + 1).padStart(2, '0');
      const d = String(cursor.getUTCDate()).padStart(2, '0');
      dates.push(`${y}-${m}-${d}`);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export const ScheduleMeetingModal: React.FC<ScheduleMeetingModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  canLinkCustomer,
  linkableCustomers = [],
}) => {
  const todayIST = getTodayIST();

  const [scheduleMode, setScheduleMode] = useState<MeetingScheduleMode>('one_time');
  const [linkedCustomerId, setLinkedCustomerId] = useState<string>('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingTime, setMeetingTime] = useState('10:30');
  const [notes, setNotes] = useState('');

  // One-time state
  const [singleDate, setSingleDate] = useState(todayIST);

  // Multiple specific dates state
  const [dateToAdd, setDateToAdd] = useState(todayIST);
  const [selectedDates, setSelectedDates] = useState<string[]>([todayIST]);

  // Recurring state
  const [recurrencePattern, setRecurrencePattern] = useState<RecurrencePattern>('custom');
  const [startDate, setStartDate] = useState(todayIST);
  const [endDate, setEndDate] = useState(todayIST);
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([1, 3]); // Mon, Wed default

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
  }, [isOpen]);

  const recurringPreview = useMemo(() => {
    if (scheduleMode !== 'recurring') return [];
    return previewRecurringDates(startDate, endDate, recurrencePattern, selectedWeekdays);
  }, [scheduleMode, startDate, endDate, recurrencePattern, selectedWeekdays]);

  if (!isOpen) return null;

  const handleLinkCustomer = (customerId: string) => {
    setLinkedCustomerId(customerId);
    if (!customerId) return;
    const found = linkableCustomers.find((c) => c.id === customerId);
    if (found) {
      setClientName(found.customerName);
      setClientPhone(found.phoneNumber);
    }
  };

  const handleAddSpecificDate = () => {
    if (!dateToAdd) return;
    setSelectedDates((prev) => Array.from(new Set([...prev, dateToAdd])).sort());
  };

  const handleRemoveSpecificDate = (d: string) => {
    setSelectedDates((prev) => prev.filter((item) => item !== d));
  };

  const toggleWeekday = (wd: number) => {
    setSelectedWeekdays((prev) =>
      prev.includes(wd) ? prev.filter((d) => d !== wd) : [...prev, wd]
    );
  };

  const resetAndClose = () => {
    setLinkedCustomerId('');
    setClientName('');
    setClientPhone('');
    setMeetingTitle('');
    setMeetingTime('10:30');
    setNotes('');
    setSingleDate(todayIST);
    setDateToAdd(todayIST);
    setSelectedDates([todayIST]);
    setStartDate(todayIST);
    setEndDate(todayIST);
    setSelectedWeekdays([1, 3]);
    setScheduleMode('one_time');
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!clientName.trim()) {
      setError('Client name is required.');
      return;
    }
    if (!clientPhone.trim() || clientPhone.replace(/\D/g, '').length < 7) {
      setError('A valid client phone number is required.');
      return;
    }
    if (!meetingTitle.trim()) {
      setError('Meeting title is required.');
      return;
    }
    if (!meetingTime) {
      setError('Meeting time is required.');
      return;
    }

    const payload: any = {
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim(),
      meetingTitle: meetingTitle.trim(),
      meetingTime,
      notes: notes.trim() || null,
      scheduleMode,
    };

    if (canLinkCustomer && linkedCustomerId) {
      payload.customerId = linkedCustomerId;
    }

    if (scheduleMode === 'one_time') {
      if (!singleDate) {
        setError('Please select a meeting date.');
        return;
      }
      payload.meetingDate = singleDate;
    } else if (scheduleMode === 'multiple_dates') {
      if (selectedDates.length === 0) {
        setError('Please add at least one meeting date.');
        return;
      }
      payload.dates = selectedDates;
    } else {
      if (!startDate || !endDate) {
        setError('Please select both start date and end date.');
        return;
      }
      if (startDate > endDate) {
        setError('End date must be on or after the start date.');
        return;
      }
      if (
        (recurrencePattern === 'weekdays' || recurrencePattern === 'custom') &&
        selectedWeekdays.length === 0
      ) {
        setError('Please select at least one weekday.');
        return;
      }
      if (recurringPreview.length === 0) {
        setError('No matching dates found in the selected range and weekdays.');
        return;
      }
      if (recurringPreview.length > 180) {
        setError('Cannot generate more than 180 meetings in a single schedule. Choose a shorter range.');
        return;
      }
      payload.recurrencePattern = recurrencePattern;
      payload.startDate = startDate;
      payload.endDate = endDate;
      if (recurrencePattern !== 'daily') {
        payload.weekdays = selectedWeekdays;
      }
    }

    try {
      setIsSubmitting(true);
      const res = await api.post<CreateMeetingsResponse>('/bda/meetings', payload);
      onSuccess(res);
      resetAndClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to schedule meeting.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputBase =
    'w-full text-sm bg-white border border-[#E2E8F0] rounded-xl text-[#0F172A] placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2563EB]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-150">
      <div className="relative w-full max-w-2xl bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden my-6 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-[#0F2A4A] text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-white/10 border border-white/15">
              <Calendar className="w-5 h-5 text-blue-300" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">Schedule BDA Meeting</h2>
              <p className="text-xs text-blue-200/80">
                Create one-time, multiple-date, or recurring meetings in Asia/Kolkata (IST)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Scheduling Mode Selector */}
          <div>
            <label className="block text-xs font-bold text-[#64748B] uppercase tracking-wider mb-1.5">
              Scheduling Mode
            </label>
            <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-xl text-xs font-semibold">
              {(
                [
                  { id: 'one_time', label: 'One-time', icon: Calendar },
                  { id: 'multiple_dates', label: 'Multiple Dates', icon: CalendarDays },
                  { id: 'recurring', label: 'Recurring', icon: Repeat },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = scheduleMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setScheduleMode(m.id)}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg transition-all ${
                      active
                        ? 'bg-white text-[#2563EB] shadow-sm font-bold'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Link Existing Customer (BDA Members & Managers Only — Hidden from Admin) */}
          {canLinkCustomer && linkableCustomers.length > 0 && (
            <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200/70">
              <label className="block text-xs font-semibold text-blue-900 mb-1 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#2563EB]" />
                Link to Existing BDA Customer (Optional)
              </label>
              <select
                value={linkedCustomerId}
                onChange={(e) => handleLinkCustomer(e.target.value)}
                className={`${inputBase} px-3 py-2 text-xs`}
              >
                <option value="">-- Enter client details manually --</option>
                {linkableCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customerName} {c.companyName ? `(${c.companyName})` : ''} — {c.phoneNumber}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Client Name & Phone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Client Name <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="e.g. Ravi Kumar"
                  className={`${inputBase} pl-9 pr-3 py-2`}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Client Phone Number <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className={`${inputBase} pl-9 pr-3 py-2`}
                />
              </div>
            </div>
          </div>

          {/* Meeting Title & Time */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Meeting Title <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                placeholder="e.g. Product Demo & Proposal Discussion"
                className={`${inputBase} px-3 py-2`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Meeting Time (IST) <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="time"
                  required
                  value={meetingTime}
                  onChange={(e) => setMeetingTime(e.target.value)}
                  className={`${inputBase} pl-9 pr-3 py-2`}
                />
              </div>
            </div>
          </div>

          {/* Mode-Specific Date Controls */}
          {scheduleMode === 'one_time' && (
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Meeting Date (IST) <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={singleDate}
                onChange={(e) => setSingleDate(e.target.value)}
                className={`${inputBase} px-3 py-2 sm:max-w-xs`}
              />
            </div>
          )}

          {scheduleMode === 'multiple_dates' && (
            <div className="p-4 rounded-xl bg-slate-50 border border-[#E2E8F0] space-y-3">
              <label className="block text-xs font-bold text-[#0F172A]">
                Select Multiple Individual Dates (IST)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={dateToAdd}
                  onChange={(e) => setDateToAdd(e.target.value)}
                  className={`${inputBase} px-3 py-2 max-w-[200px]`}
                />
                <button
                  type="button"
                  onClick={handleAddSpecificDate}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Date
                </button>
              </div>

              {selectedDates.length === 0 ? (
                <p className="text-xs text-slate-400 italic">No dates selected yet.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedDates.map((d) => (
                    <span
                      key={d}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-xs font-mono font-semibold text-blue-800"
                    >
                      {d}
                      <button
                        type="button"
                        onClick={() => handleRemoveSpecificDate(d)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-[#64748B]">
                Creates <strong>{selectedDates.length}</strong> separate meeting record
                {selectedDates.length === 1 ? '' : 's'}.
              </p>
            </div>
          )}

          {scheduleMode === 'recurring' && (
            <div className="p-4 rounded-xl bg-slate-50 border border-[#E2E8F0] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Recurrence Pattern
                  </label>
                  <select
                    value={recurrencePattern}
                    onChange={(e) => setRecurrencePattern(e.target.value as RecurrencePattern)}
                    className={`${inputBase} px-3 py-2 text-xs font-semibold`}
                  >
                    <option value="daily">Every Day</option>
                    <option value="weekly">Every Week</option>
                    <option value="weekdays">Selected Weekdays</option>
                    <option value="custom">Custom Range + Weekdays</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Start Date (IST) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={`${inputBase} px-3 py-2 text-xs`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    End Date (IST) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={`${inputBase} px-3 py-2 text-xs`}
                  />
                </div>
              </div>

              {recurrencePattern !== 'daily' && (
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                    Select Weekdays
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAY_OPTIONS.map((wd) => {
                      const active = selectedWeekdays.includes(wd.value);
                      return (
                        <button
                          key={wd.value}
                          type="button"
                          onClick={() => toggleWeekday(wd.value)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                            active
                              ? 'bg-[#2563EB] text-white border-[#2563EB] shadow-sm'
                              : 'bg-white text-[#64748B] border-[#E2E8F0] hover:border-blue-300'
                          }`}
                        >
                          {wd.short}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="p-2.5 rounded-lg bg-white border border-blue-200/70 text-xs text-blue-900 font-medium">
                {recurringPreview.length > 0 ? (
                  <span>
                    Generates <strong>{recurringPreview.length}</strong> individual meeting record
                    {recurringPreview.length === 1 ? '' : 's'} ({recurringPreview.slice(0, 4).join(', ')}
                    {recurringPreview.length > 4 ? `, ... +${recurringPreview.length - 4} more` : ''}).
                  </span>
                ) : (
                  <span className="text-amber-700">
                    No matching dates found for the chosen date range and weekdays.
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              Notes / Meeting Agenda
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Meeting link, agenda points, client requirements..."
              className={`${inputBase} px-3 py-2`}
            />
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={resetAndClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-slate-100 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-blue-700 rounded-xl shadow-md disabled:opacity-50 transition-all"
            >
              {isSubmitting ? 'Scheduling...' : 'Schedule Meeting'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
