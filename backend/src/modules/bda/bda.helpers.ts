import ExcelJS from 'exceljs';
import crypto from 'node:crypto';
import { getTodayDateString } from '../../utils/date.js';

export const BDA_STATUSES = [
  'New',
  'Pending',
  'Interested',
  'Quotation Sent',
  'Call Back Requested',
  'In Discussion',
  'Converted',
  'Not Interested',
] as const;

export type BdaStatus = (typeof BDA_STATUSES)[number];

const STATUS_LOOKUP = new Map<string, BdaStatus>(
  BDA_STATUSES.map((s) => [s.toLowerCase().replace(/[^a-z]/g, ''), s])
);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Normalizes a phone number for duplicate comparison:
 * - Strips spaces, hyphens, parentheses, pluses, dots, and other non-digit chars.
 * - Handles Indian/international prefixes consistently:
 *   - Strips leading '00' international dialing prefix.
 *   - 12 digits starting with '91' -> 10-digit local number.
 *   - 11 digits starting with '0' -> 10-digit local number.
 */
export function normalizePhone(raw: string | null | undefined): string {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

/**
 * Normalizes a customer name for duplicate comparison ONLY:
 * - Ignores uppercase/lowercase differences.
 * - Ignores all spaces between characters and words.
 * Original name is always preserved untouched in the database.
 */
export function normalizeName(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw).toLowerCase().replace(/\s+/g, '');
}

export function normalizeMeetingTitle(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
}

export function sha256Hex(input: Buffer | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export interface DuplicateCandidate {
  id?: string;
  rowNumber?: number;
  customerName: string;
  companyName?: string | null;
  phoneNumber: string;
  normalizedPhone: string;
  normalizedName: string;
  source: 'database' | 'in_file';
  assignedToName?: string | null;
}

export interface DuplicateMatchInfo {
  source: 'database' | 'in_file';
  existingId?: string;
  existingRowNumber?: number;
  customerName: string;
  companyName?: string | null;
  phoneNumber: string;
  assignedToName?: string | null;
  matchedOn: 'phone_and_name' | 'phone_only' | 'name_only';
}

export type DuplicateClassification = 'unique' | 'exact_duplicate' | 'potential_match';

/**
 * Evaluates duplicate status strictly using the agreed 2-field matrix:
 * - Same Phone + Same Normalized Name => exact_duplicate
 * - Same Phone + Different Name => potential_match
 * - Different Phone + Same Normalized Name => potential_match
 * - Different Phone + Different Name => unique
 */
export function evaluateDuplicate(
  normPhone: string,
  normName: string,
  byPhone: Map<string, DuplicateCandidate[]>,
  byName: Map<string, DuplicateCandidate[]>
): { classification: DuplicateClassification; matches: DuplicateMatchInfo[] } {
  const phoneMatches = normPhone ? byPhone.get(normPhone) || [] : [];
  const nameMatches = normName ? byName.get(normName) || [] : [];

  const exactMatches: DuplicateMatchInfo[] = [];
  const potentialMatches: DuplicateMatchInfo[] = [];
  const seenKeys = new Set<string>();

  for (const cand of phoneMatches) {
    const key = `${cand.source}:${cand.id || cand.rowNumber}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    if (normName && cand.normalizedName === normName) {
      exactMatches.push({
        source: cand.source,
        existingId: cand.id,
        existingRowNumber: cand.rowNumber,
        customerName: cand.customerName,
        companyName: cand.companyName,
        phoneNumber: cand.phoneNumber,
        assignedToName: cand.assignedToName,
        matchedOn: 'phone_and_name',
      });
    } else {
      potentialMatches.push({
        source: cand.source,
        existingId: cand.id,
        existingRowNumber: cand.rowNumber,
        customerName: cand.customerName,
        companyName: cand.companyName,
        phoneNumber: cand.phoneNumber,
        assignedToName: cand.assignedToName,
        matchedOn: 'phone_only',
      });
    }
  }

  for (const cand of nameMatches) {
    const key = `${cand.source}:${cand.id || cand.rowNumber}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    if (normPhone && cand.normalizedPhone === normPhone) {
      exactMatches.push({
        source: cand.source,
        existingId: cand.id,
        existingRowNumber: cand.rowNumber,
        customerName: cand.customerName,
        companyName: cand.companyName,
        phoneNumber: cand.phoneNumber,
        assignedToName: cand.assignedToName,
        matchedOn: 'phone_and_name',
      });
    } else {
      potentialMatches.push({
        source: cand.source,
        existingId: cand.id,
        existingRowNumber: cand.rowNumber,
        customerName: cand.customerName,
        companyName: cand.companyName,
        phoneNumber: cand.phoneNumber,
        assignedToName: cand.assignedToName,
        matchedOn: 'name_only',
      });
    }
  }

  if (exactMatches.length > 0) {
    return { classification: 'exact_duplicate', matches: exactMatches };
  }
  if (potentialMatches.length > 0) {
    return { classification: 'potential_match', matches: potentialMatches };
  }
  return { classification: 'unique', matches: [] };
}

export interface RotationEmployee {
  userId: string;
  fullName: string;
  username: string;
  role: string;
  rotationOrder: number;
}

export interface DistributionCount {
  userId: string;
  fullName: string;
  username: string;
  count: number;
}

/**
 * Balanced round-robin distribution preserving exact row order.
 * Example: 90 rows across 4 employees starting at index 0 => 23, 23, 22, 22.
 */
export function computeRoundRobinDistribution<T>(
  rows: T[],
  rotation: RotationEmployee[],
  startIndex: number = 0
): {
  assignments: Array<{ row: T; assignee: RotationEmployee | null }>;
  distribution: DistributionCount[];
} {
  if (rotation.length === 0) {
    return {
      assignments: rows.map((row) => ({ row, assignee: null })),
      distribution: [],
    };
  }

  const safeStart = ((startIndex % rotation.length) + rotation.length) % rotation.length;
  const countMap = new Map<string, number>();
  for (const emp of rotation) {
    countMap.set(emp.userId, 0);
  }

  const assignments = rows.map((row, idx) => {
    const assignee = rotation[(safeStart + idx) % rotation.length];
    countMap.set(assignee.userId, (countMap.get(assignee.userId) || 0) + 1);
    return { row, assignee };
  });

  const distribution: DistributionCount[] = rotation.map((emp) => ({
    userId: emp.userId,
    fullName: emp.fullName,
    username: emp.username,
    count: countMap.get(emp.userId) || 0,
  }));

  return { assignments, distribution };
}

// ─── EXCEL PARSING HELPERS ───

export function getCellString(val: any): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') {
    // Avoid scientific notation for phone numbers
    return Number.isInteger(val) ? val.toFixed(0) : String(val).trim();
  }
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    return val.toISOString().split('T')[0];
  }
  if (typeof val === 'object') {
    if (val.text) return String(val.text).trim();
    if (val.result !== undefined) return getCellString(val.result);
    if (Array.isArray(val.richText)) {
      return val.richText.map((t: any) => t.text || '').join('').trim();
    }
    if (val.hyperlink && val.text) return String(val.text).trim();
  }
  return String(val).trim();
}

export function isValidDateYYYYMMDD(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseDateCell(val: any): { date: string | null; invalid: boolean } {
  if (val === null || val === undefined || val === '') return { date: null, invalid: false };
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return { date: null, invalid: true };
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, '0');
    const d = String(val.getUTCDate()).padStart(2, '0');
    return { date: `${y}-${m}-${d}`, invalid: false };
  }
  const s = getCellString(val);
  if (!s || s === '-' || s.toLowerCase() === 'n/a' || s.toLowerCase() === 'none') {
    return { date: null, invalid: false };
  }

  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    return isValidDateYYYYMMDD(candidate)
      ? { date: candidate, invalid: false }
      : { date: null, invalid: true };
  }

  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const candidate = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    return isValidDateYYYYMMDD(candidate)
      ? { date: candidate, invalid: false }
      : { date: null, invalid: true };
  }

  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    const candidate = `${y}-${m}-${d}`;
    return isValidDateYYYYMMDD(candidate)
      ? { date: candidate, invalid: false }
      : { date: null, invalid: true };
  }

  return { date: null, invalid: true };
}

export function parseStatusValue(raw: string): { status: BdaStatus | null; invalid: boolean } {
  const cleaned = raw.trim();
  if (!cleaned || cleaned === '-') return { status: 'New', invalid: false };
  const key = cleaned.toLowerCase().replace(/[^a-z]/g, '');
  if (key === 'completed' || key === 'closedwon' || key === 'won') {
    return { status: 'Converted', invalid: false };
  }
  const matched = STATUS_LOOKUP.get(key);
  if (matched) return { status: matched, invalid: false };
  return { status: null, invalid: true };
}

export interface ParsedExcelRow {
  rowNumber: number;
  recordId: string | null;
  customerName: string;
  companyName: string | null;
  phoneNumber: string;
  email: string | null;
  location: string | null;
  requiredSoftware: string;
  projectName: string | null;
  projectId: string | null;
  leadSource: string | null;
  enquiryDate: string;
  followUpStatus: BdaStatus;
  nextFollowUpDate: string | null;
  remarks: string | null;
  normalizedPhone: string;
  normalizedName: string;
  validationErrors: string[];
}

/**
 * Extracts customer name & optional company name from a combined "Customer / Company" cell.
 */
function splitCustomerCompany(raw: string): { customerName: string; companyName: string | null } {
  const cleaned = raw.trim();
  if (!cleaned) return { customerName: '', companyName: null };
  // Support "Name / Company", "Name - Company", or multi-line "Name\nCompany"
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2) {
    return { customerName: lines[0], companyName: lines.slice(1).join(' ') };
  }
  const slashParts = cleaned.split(/\s*[/|]\s*/);
  if (slashParts.length >= 2) {
    return { customerName: slashParts[0].trim(), companyName: slashParts.slice(1).join(' / ').trim() || null };
  }
  return { customerName: cleaned, companyName: null };
}

/**
 * Extracts phone number and optional email from a combined "Contact Information" cell.
 */
function splitContactInfo(raw: string): { phoneNumber: string; email: string | null } {
  const cleaned = raw.trim();
  if (!cleaned) return { phoneNumber: '', email: null };
  const emailMatch = cleaned.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const email = emailMatch ? emailMatch[0].trim() : null;
  const withoutEmail = email ? cleaned.replace(email, ' ') : cleaned;
  // Extract phone-like token (digits with optional +, spaces, hyphens, parentheses)
  const phoneMatch = withoutEmail.match(/(?:\+?\d[\d\s\-()]{6,}\d)/);
  const phoneNumber = phoneMatch ? phoneMatch[0].trim() : withoutEmail.replace(/[|/,;]+/g, ' ').trim();
  return { phoneNumber, email };
}

export async function parseBdaExcelWorkbook(
  buffer: Buffer,
  activeProjects: Array<{ id: string; name: string }>
): Promise<{ rows: ParsedExcelRow[]; hasRecordIdColumn: boolean }> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as any);

  let sheet = workbook.getWorksheet('BDA Customer Directory');
  if (!sheet) {
    sheet = workbook.worksheets[0];
  }

  if (!sheet || sheet.rowCount < 2) {
    throw { status: 400, message: 'The uploaded Excel file does not contain any customer rows.' };
  }

  const headerMap: Record<string, number> = {};
  const headerRow = sheet.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const raw = getCellString(cell.value).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!raw) return;

    if (raw === 'recordid' || raw === 'id') {
      headerMap['id'] = colNumber;
    } else if (raw === 'customercompany' || raw === 'customerandcompany') {
      headerMap['customerCompany'] = colNumber;
    } else if (raw.includes('customername') || raw === 'customer' || raw === 'name' || raw === 'clientname' || raw === 'client') {
      if (!headerMap['customerName']) headerMap['customerName'] = colNumber;
    } else if (raw.includes('company') || raw.includes('business') || raw.includes('organization')) {
      if (!headerMap['companyName']) headerMap['companyName'] = colNumber;
    } else if (raw.includes('contactinfo') || raw === 'contact' || raw === 'contactdetails') {
      headerMap['contactInfo'] = colNumber;
    } else if (raw.includes('phone') || raw.includes('mobile') || raw.includes('whatsapp') || raw === 'number') {
      if (!headerMap['phoneNumber']) headerMap['phoneNumber'] = colNumber;
    } else if (raw.includes('email') || raw.includes('mail')) {
      if (!headerMap['email']) headerMap['email'] = colNumber;
    } else if (raw.includes('location') || raw.includes('city') || raw.includes('address')) {
      if (!headerMap['location']) headerMap['location'] = colNumber;
    } else if (raw.includes('software') || raw.includes('service') || raw.includes('requirement')) {
      if (!headerMap['requiredSoftware']) headerMap['requiredSoftware'] = colNumber;
    } else if (raw.includes('associatedproject') || raw === 'project' || raw === 'projectname') {
      if (!headerMap['projectName']) headerMap['projectName'] = colNumber;
    } else if (raw.includes('leadsource') || raw === 'source') {
      if (!headerMap['leadSource']) headerMap['leadSource'] = colNumber;
    } else if (raw.includes('enquirydate') || raw.includes('inquirydate') || raw === 'date') {
      if (!headerMap['enquiryDate']) headerMap['enquiryDate'] = colNumber;
    } else if (raw.includes('nextfollowup') || raw.includes('nextdate') || raw === 'followup') {
      if (!headerMap['nextFollowUpDate']) headerMap['nextFollowUpDate'] = colNumber;
    } else if (raw.includes('status')) {
      if (!headerMap['followUpStatus']) headerMap['followUpStatus'] = colNumber;
    } else if (raw.includes('remark') || raw.includes('note')) {
      if (!headerMap['remarks']) headerMap['remarks'] = colNumber;
    }
  });

  const hasCustomerCol = Boolean(headerMap['customerName'] || headerMap['customerCompany']);
  const hasContactCol = Boolean(headerMap['phoneNumber'] || headerMap['contactInfo']);

  if (!hasCustomerCol || !hasContactCol) {
    throw {
      status: 400,
      message:
        'Excel sheet must include Customer Name (or Customer / Company) and Phone Number (or Contact Information) columns.',
    };
  }

  const projectLookup = new Map<string, { id: string; name: string }>();
  for (const p of activeProjects) {
    projectLookup.set(p.name.trim().toLowerCase(), p);
  }

  const todayIST = getTodayDateString();
  const parsedRows: ParsedExcelRow[] = [];

  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);

    // Check if the entire row is blank
    let hasAnyValue = false;
    row.eachCell((cell) => {
      if (getCellString(cell.value)) hasAnyValue = true;
    });
    if (!hasAnyValue) continue;

    const validationErrors: string[] = [];

    const rawId = headerMap['id'] ? getCellString(row.getCell(headerMap['id']).value) : '';
    const recordId = rawId && rawId !== '-' ? rawId : null;
    if (recordId && !UUID_REGEX.test(recordId)) {
      validationErrors.push(`Invalid Record ID "${recordId}"`);
    }

    // Customer & Company
    let customerName = headerMap['customerName']
      ? getCellString(row.getCell(headerMap['customerName']).value)
      : '';
    let companyName: string | null = headerMap['companyName']
      ? getCellString(row.getCell(headerMap['companyName']).value) || null
      : null;

    if (!customerName && headerMap['customerCompany']) {
      const split = splitCustomerCompany(getCellString(row.getCell(headerMap['customerCompany']).value));
      customerName = split.customerName;
      if (!companyName) companyName = split.companyName;
    }
    if (companyName === '-') companyName = null;

    if (!customerName) {
      validationErrors.push('Customer name is required');
    }

    // Contact Information (Phone & Email)
    let phoneNumber = headerMap['phoneNumber']
      ? getCellString(row.getCell(headerMap['phoneNumber']).value)
      : '';
    let email: string | null = headerMap['email']
      ? getCellString(row.getCell(headerMap['email']).value) || null
      : null;

    if (!phoneNumber && headerMap['contactInfo']) {
      const split = splitContactInfo(getCellString(row.getCell(headerMap['contactInfo']).value));
      phoneNumber = split.phoneNumber;
      if (!email) email = split.email;
    }
    if (email === '-') email = null;

    const normalizedPhone = normalizePhone(phoneNumber);
    if (!phoneNumber || phoneNumber === '-' || normalizedPhone.length < 7) {
      validationErrors.push('Valid phone number is required');
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      validationErrors.push(`Invalid email address "${email}"`);
    }

    const locationRaw = headerMap['location']
      ? getCellString(row.getCell(headerMap['location']).value)
      : '';
    const location = locationRaw && locationRaw !== '-' ? locationRaw : null;

    const softwareRaw = headerMap['requiredSoftware']
      ? getCellString(row.getCell(headerMap['requiredSoftware']).value)
      : '';
    const requiredSoftware =
      softwareRaw && softwareRaw !== '-' ? softwareRaw : 'General Enquiry';

    // Associated Project lookup (by name)
    const projectRaw = headerMap['projectName']
      ? getCellString(row.getCell(headerMap['projectName']).value)
      : '';
    let projectName: string | null =
      projectRaw && projectRaw !== '-' && projectRaw.toLowerCase() !== 'unlinked'
        ? projectRaw
        : null;
    let projectId: string | null = null;
    if (projectName) {
      const matchedProj = projectLookup.get(projectName.toLowerCase());
      if (matchedProj) {
        projectId = matchedProj.id;
        projectName = matchedProj.name;
      }
    }

    const leadSourceRaw = headerMap['leadSource']
      ? getCellString(row.getCell(headerMap['leadSource']).value)
      : '';
    const leadSource = leadSourceRaw && leadSourceRaw !== '-' ? leadSourceRaw : 'Excel Import';

    // Enquiry Date
    const enqParsed = headerMap['enquiryDate']
      ? parseDateCell(row.getCell(headerMap['enquiryDate']).value)
      : { date: todayIST, invalid: false };
    if (enqParsed.invalid) {
      validationErrors.push('Invalid Enquiry Date format (use YYYY-MM-DD)');
    }
    const enquiryDate = enqParsed.date || todayIST;

    // Status
    const statusRaw = headerMap['followUpStatus']
      ? getCellString(row.getCell(headerMap['followUpStatus']).value)
      : '';
    const statusParsed = parseStatusValue(statusRaw);
    if (statusParsed.invalid || !statusParsed.status) {
      validationErrors.push(
        `Invalid Status "${statusRaw}" (allowed: ${BDA_STATUSES.join(', ')})`
      );
    }
    const followUpStatus: BdaStatus = statusParsed.status || 'New';

    // Next Follow-up Date
    const nextParsed = headerMap['nextFollowUpDate']
      ? parseDateCell(row.getCell(headerMap['nextFollowUpDate']).value)
      : { date: null, invalid: false };
    if (nextParsed.invalid) {
      validationErrors.push('Invalid Next Follow-up Date format (use YYYY-MM-DD)');
    }

    const remarksRaw = headerMap['remarks']
      ? getCellString(row.getCell(headerMap['remarks']).value)
      : '';
    const remarks = remarksRaw && remarksRaw !== '-' ? remarksRaw : null;

    parsedRows.push({
      rowNumber,
      recordId,
      customerName,
      companyName,
      phoneNumber,
      email,
      location,
      requiredSoftware,
      projectName,
      projectId,
      leadSource,
      enquiryDate,
      followUpStatus,
      nextFollowUpDate: nextParsed.date,
      remarks,
      normalizedPhone,
      normalizedName: normalizeName(customerName),
      validationErrors,
    });
  }

  return {
    rows: parsedRows,
    hasRecordIdColumn: Boolean(headerMap['id']),
  };
}

// ─── MEETING DATE GENERATION (ASIA/KOLKATA) ───

export type MeetingScheduleMode = 'one_time' | 'multiple_dates' | 'recurring';
export type RecurrencePattern = 'daily' | 'weekly' | 'weekdays' | 'custom';

export const MAX_GENERATED_MEETINGS_PER_REQUEST = 180;

/**
 * Generates sorted, deduplicated YYYY-MM-DD calendar dates for meeting scheduling.
 * Weekdays follow JS convention: 0 = Sunday, 1 = Monday, ..., 6 = Saturday.
 */
export function generateMeetingDates(params: {
  scheduleMode: MeetingScheduleMode;
  meetingDate?: string;
  dates?: string[];
  recurrencePattern?: RecurrencePattern;
  startDate?: string;
  endDate?: string;
  weekdays?: number[];
}): string[] {
  if (params.scheduleMode === 'one_time') {
    if (!params.meetingDate || !isValidDateYYYYMMDD(params.meetingDate)) {
      throw { status: 422, message: 'A valid meeting date (YYYY-MM-DD) is required' };
    }
    return [params.meetingDate];
  }

  if (params.scheduleMode === 'multiple_dates') {
    const rawDates = params.dates || [];
    if (rawDates.length === 0) {
      throw { status: 422, message: 'Please select at least one date for multiple-date scheduling' };
    }
    const unique = new Set<string>();
    for (const d of rawDates) {
      if (!isValidDateYYYYMMDD(d)) {
        throw { status: 422, message: `Invalid date "${d}" in selected dates` };
      }
      unique.add(d);
    }
    const sorted = Array.from(unique).sort();
    if (sorted.length > MAX_GENERATED_MEETINGS_PER_REQUEST) {
      throw {
        status: 422,
        message: `Cannot schedule more than ${MAX_GENERATED_MEETINGS_PER_REQUEST} meetings in one request`,
      };
    }
    return sorted;
  }

  // Recurring mode
  const { startDate, endDate, recurrencePattern, weekdays } = params;
  if (!startDate || !isValidDateYYYYMMDD(startDate)) {
    throw { status: 422, message: 'A valid start date (YYYY-MM-DD) is required for recurring meetings' };
  }
  if (!endDate || !isValidDateYYYYMMDD(endDate)) {
    throw { status: 422, message: 'A valid end date (YYYY-MM-DD) is required for recurring meetings' };
  }
  if (startDate > endDate) {
    throw { status: 422, message: 'End date must be on or after the start date' };
  }

  const pattern: RecurrencePattern = recurrencePattern || 'custom';
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startUtc = new Date(Date.UTC(sy, sm - 1, sd));
  const endUtc = new Date(Date.UTC(ey, em - 1, ed));

  let allowedDays: Set<number>;
  if (pattern === 'daily') {
    allowedDays = new Set([0, 1, 2, 3, 4, 5, 6]);
  } else if (pattern === 'weekly') {
    const daySet = weekdays && weekdays.length > 0 ? weekdays : [startUtc.getUTCDay()];
    allowedDays = new Set(daySet);
  } else {
    // 'weekdays' or 'custom'
    if (!weekdays || weekdays.length === 0) {
      throw { status: 422, message: 'Please select at least one weekday for recurring meetings' };
    }
    for (const wd of weekdays) {
      if (!Number.isInteger(wd) || wd < 0 || wd > 6) {
        throw { status: 422, message: 'Weekdays must be integers between 0 (Sunday) and 6 (Saturday)' };
      }
    }
    allowedDays = new Set(weekdays);
  }

  const generated: string[] = [];
  const cursor = new Date(startUtc.getTime());

  while (cursor <= endUtc) {
    if (allowedDays.has(cursor.getUTCDay())) {
      const y = cursor.getUTCFullYear();
      const m = String(cursor.getUTCMonth() + 1).padStart(2, '0');
      const d = String(cursor.getUTCDate()).padStart(2, '0');
      generated.push(`${y}-${m}-${d}`);

      if (generated.length > MAX_GENERATED_MEETINGS_PER_REQUEST) {
        throw {
          status: 422,
          message: `Date range generates more than ${MAX_GENERATED_MEETINGS_PER_REQUEST} meetings. Please choose a shorter date range.`,
        };
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  if (generated.length === 0) {
    throw {
      status: 422,
      message: 'No dates match the selected weekdays within the chosen date range',
    };
  }

  return generated;
}
