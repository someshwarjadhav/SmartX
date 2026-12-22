import type { DeductionHead } from "../master/deductionMaster.api";
import { money, toNum, two, type DeductionRow } from "../transaction/deductionEntry.api";

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const KNOWN_DEDUCTIONS = ["memberthev", "printing", "management", "loan"];
const TOTAL_DEDUCTIONS = "totaldeductions";

const roundDown = (v: number): number => Math.floor(v / 10) * 10;

export function shareByPriority(amounts: number[], available: number): number[] {
  const wanted = money(amounts.reduce((s, a) => s + Math.max(0, a), 0));
  let left = wanted > available ? roundDown(Math.max(0, available)) : wanted;
  return amounts.map((a) => {
    if (a <= 0) return a;
    const cut = money(Math.min(left, a));
    left = money(left - cut);
    return cut;
  });
}

export function cutByPriority(
  row: DeductionRow,
  heads: DeductionHead[],
  selectedCode: string,
): DeductionRow {
  const extras = { ...row.extras };
  const cuts: Array<{ key: string; rank: number; amount: number }> = [];
  for (const key of Object.keys(extras)) {
    const name = norm(key);
    const at = heads.findIndex((h) => norm(h.name) === name);
    const head = heads[at];
    if (head ? head.nature !== "Deduction" || head.code === selectedCode : !KNOWN_DEDUCTIONS.includes(name))
      continue;
    const amount = toNum(extras[key]);
    if (amount > 0) cuts.push({ key, rank: head ? at : heads.length, amount });
  }

  const final = row.finalBillAmount ?? row.billAmount;
  const wanted = money(cuts.reduce((s, c) => s + c.amount, 0));
  const available = Math.max(0, money(final + wanted));
  const short = wanted > available;
  cuts.sort((a, b) => a.rank - b.rank);
  const shares = shareByPriority(cuts.map((c) => c.amount), available);
  let total = 0;
  cuts.forEach((c, i) => {
    total = money(total + shares[i]!);
    extras[c.key] = two(shares[i]!);
  });

  const totalKey = Object.keys(extras).find((k) => norm(k) === TOTAL_DEDUCTIONS);
  if (totalKey) {
    const uncut = money(wanted - total);
    extras[totalKey] = two(Math.max(0, toNum(extras[totalKey]) - uncut));
  }

  return {
    ...row,
    extras,
    finalBillAmount: money(available - total),
    short,
  };
}

export function limitDeduction(
  row: DeductionRow,
  value: number,
  allowOverRemaining: boolean,
): number {
  const bill = row.short
    ? 0
    : Math.max(0, row.finalBillAmount ?? row.billAmount);
  let amount = Math.max(0, value);
  if (!allowOverRemaining) amount = Math.min(amount, row.original);
  if (amount > bill) amount = roundDown(bill);
  return money(amount);
}