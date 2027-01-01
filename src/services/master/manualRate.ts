import type { RateGrid } from "./rate.api.ts";

/** One FAT / SNF entry: `inc` is added for every 0.1 step above `value`. */
export interface RateStep {
  value: number;
  inc: number;
}

export interface ManualRate {
  start: string;
  fats: RateStep[];
  snfs: RateStep[];
}

export const newManualRate = (): ManualRate => ({ start: "10", fats: [], snfs: [] });

const tenths = (n: number) => Math.round(n * 10);
const paise = (n: number) => Math.round(n * 100);

/** every 0.1 point from the first entry to the last one, with the paise added up to it */
function axisOf(steps: RateStep[]) {
  const out = [{ value: steps[0].value, add: 0 }];
  let add = 0;
  for (let i = 1; i < steps.length; i++) {
    // up to and including this entry, the previous entry's increment applies
    for (let t = tenths(steps[i - 1].value) + 1; t <= tenths(steps[i].value); t++) {
      add += paise(steps[i - 1].inc);
      out.push({ value: t / 10, add });
    }
  }
  return out;
}

/** null until there is a starting rate and at least two FAT and two SNF entries */
export function buildManualGrid({ start, fats, snfs }: ManualRate): RateGrid | null {
  const base = Number(start);
  if (!(base > 0) || fats.length < 2 || snfs.length < 2) return null;
  const columns = axisOf(snfs);
  return {
    snfs: columns.map((c) => c.value),
    rows: axisOf(fats).map((f) => ({
      fat: f.value,
      rates: columns.map((s) => (paise(base) + f.add + s.add) / 100),
    })),
  };
}
