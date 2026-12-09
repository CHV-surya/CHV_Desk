export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function getCurrentISTPeriod(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === 'year')?.value || new Date().getFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value || new Date().getMonth() + 1);
  return { year, month };
}

/**
 * Formats a numeric INR amount using Indian numbering grouping (e.g., ₹1,00,000 or ₹85,000.50).
 * Omits .00 for clean whole-rupee display while preserving paise when non-zero.
 */
export function formatINR(amount: number, options?: { showSign?: boolean }): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isNegative = safe < 0;
  const abs = Math.abs(safe);
  const hasDecimals = Math.round(abs * 100) % 100 !== 0;

  const formatted = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(abs);

  if (isNegative) return `-${formatted}`;
  if (options?.showSign && safe > 0) return `+${formatted}`;
  return formatted;
}

export function getMonthLabel(year: number, month: number): string {
  const name = MONTH_NAMES[month - 1] || `Month ${month}`;
  return `${name} ${year}`;
}
