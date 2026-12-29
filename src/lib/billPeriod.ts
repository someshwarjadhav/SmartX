/** Bill period from /api/Login/settings: how many days one bill covers (10, 7, ...). */

const ALLOWED = [5, 7, 10, 15, 30, 31];

/** "10", 10, "10 Days", "Monthly" -> days. 0 = no bill period (To Date stays free). */
export function parseBillDays(v: unknown): number {
  const t = String(v ?? '').trim().toLowerCase();
  if (t === 'monthly' || t === 'month') return 30;
  const m = /^(\d+)(\.0+)?\s*(days?)?$/.exec(t);
  const n = m ? Number(m[1]) : 0;
  return ALLOWED.includes(n) ? n : 0;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** Last date of the month's final bill period, only when `from` is its first day ('' otherwise). */
function monthEndOfLastPeriod(y: number, m: number, d: number, days: number): string {
  const periods = Math.max(1, Math.floor(30 / days)); // 10 days -> 3 periods: 1, 11, 21
  if (d !== (periods - 1) * days + 1) return '';
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); // 28, 29, 30 or 31
  return `${y}-${pad(m)}-${pad(last)}`;
}

/**
 * To Date of a bill that starts on `from`; both days are counted (10 days: 1st -> 10th).
 * The last period of a month runs to the month end (10 days: 21st -> 28th/29th/30th/31st).
 */
export function billToDate(from: string, days: number): string {
  const [y, m, d] = from.split('-').map(Number);
  if (!y || !m || !d || !days) return '';
  return (
    monthEndOfLastPeriod(y, m, d, days) ||
    new Date(Date.UTC(y, m - 1, d + days - 1)).toISOString().slice(0, 10)
  );
}
