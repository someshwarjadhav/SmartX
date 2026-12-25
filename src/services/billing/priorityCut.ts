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

export function fixAllOrNothing(
  deductions: Array<{ fix?: boolean; amount: number }>,
  available: number,
): number[] {
  const amounts = deductions.map((h) => (h.fix ? 0 : h.amount));
  deductions.forEach((h, i) => {
    if (!h.fix) return;
    amounts[i] = h.amount;
    const trial = shareByPriority(amounts, available);
    const allFull = deductions.every(
      (d, j) => !d.fix || !amounts[j] || trial[j] === amounts[j],
    );
    if (!allFull) amounts[i] = 0;
  });
  return shareByPriority(amounts, available);
}

export function cutByPriority(
  row: DeductionRow,
  heads: DeductionHead[],
  selectedCode: string,
): DeductionRow {
  const extras = { ...row.extras };
  const cuts: Array<{ key: string; rank: number; amount: number; fix: boolean }> = [];
  let selected = 0;
  for (const key of Object.keys(extras)) {
    // server keys carry the head type as a prefix (S_, F_ ...): "F_Loan" is "Loan"
    const name = norm(key.replace(/^[SOPFV]_/i, ""));
    const at = heads.findIndex((h) => norm(h.name) === name);
    const head = heads[at];
    if (head?.code === selectedCode) {
      selected = toNum(extras[key]);
      continue;
    }
    if (head ? head.nature !== "Deduction" : !KNOWN_DEDUCTIONS.includes(name))
      continue;
    const amount = toNum(extras[key]);
    if (amount > 0)
      cuts.push({
        key,
        rank: head ? at : heads.length,
        amount,
        fix: head ? head.type === "Fix" : /^F_/i.test(key),
      });
  }

  const final = row.finalBillAmount ?? row.billAmount;
  const wanted = money(cuts.reduce((s, c) => s + c.amount, 0));
  const find = (wantedKey: string) =>
    Object.keys(extras).find((k) => norm(k) === wantedKey);
  const totalKey = find(TOTAL_DEDUCTIONS);
  const addKey = find("totaladditions");


  let available = Math.max(0, money(final + wanted));
  if (final === 0 && totalKey && addKey) {
    const others = Math.max(0, money(toNum(extras[totalKey]) - wanted - selected));
    available = Math.max(
      0,
      money(row.billAmount + toNum(extras[addKey]) - others),
    );
  }

  cuts.sort((a, b) => a.rank - b.rank);
  const shares = fixAllOrNothing(cuts, available);
  // short = a normal (non Fix) head could not be taken in full
  const short = cuts.some((c, i) => !c.fix && shares[i]! < c.amount);
  let total = 0;
  cuts.forEach((c, i) => {
    total = money(total + shares[i]!);
    extras[c.key] = two(shares[i]!);
  });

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