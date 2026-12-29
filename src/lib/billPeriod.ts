export interface BillRange { from: string; to: string }

const pad = (n: number): string => String(n).padStart(2, "0");

export function billRangeOf(iso: string, days: number): BillRange {
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  const count = Math.max(1, Math.floor(30 / days)); // periods in a month
  const index = Math.min(Math.floor((d - 1) / days), count - 1);
  const start = index * days + 1;
  const end = index === count - 1 ? last : start + days - 1;
  const ym = `${y}-${pad(m)}`;
  return { from: `${ym}-${pad(start)}`, to: `${ym}-${pad(end)}` };
}
