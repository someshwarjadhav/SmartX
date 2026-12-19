import type { DeductionType } from "../master/deductionMaster.api";

export interface HeadRates {
  cow: number;
  buff: number;
  mix: number;
}
export interface BillQty {
  
  liters: Record<string, number>;
  
  amounts: Record<string, number>;
}

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** SubType letter of the backend (S / O / F / P / V) -> head type of the Deduction Master. */
const SUB_TYPE: Record<string, DeductionType> = {
  S: "Standard",
  O: "On Bill Wise",
  F: "Fix",
  P: "Percentage",
  V: "Variable",
};
export const typeFromSubType = (v: unknown): DeductionType | undefined =>
  SUB_TYPE[String(v ?? "").trim().toUpperCase()];

/** The single "Rate" of an On Bill Wise / Percentage head: the Cow rate; first filled rate when Cow is empty. */
const singleRate = (r: HeadRates): number => r.cow || r.buff || r.mix || 0;

/** Amount of one head for one farmer. `type` undefined (head not in the master) is treated as Standard. */
export function headAmount(
  type: DeductionType | undefined,
  rate: HeadRates,
  q: BillQty,
): number {
  const L = (k: string) => q.liters[k] ?? 0;
  const billAmount = Object.values(q.amounts).reduce((a, b) => a + b, 0);
  switch (type) {
    case "On Bill Wise":
      return r2(singleRate(rate));
    case "Percentage":
      return r2((billAmount * singleRate(rate)) / 100);
    case "Fix":
      return r2(
        (L("Cow") > 0 ? rate.cow : 0) +
          (L("Buff") > 0 ? rate.buff : 0) +
          (L("Mix") > 0 ? rate.mix : 0),
      );
    case "Variable":
      return 0; // Deduction Entry amount, not a rate
    default: // Standard: liter x rate
      return r2(
        rate.cow * L("Cow") + rate.buff * L("Buff") + rate.mix * L("Mix"),
      );
  }
}
