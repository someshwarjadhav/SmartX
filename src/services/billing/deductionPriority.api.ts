import { ApiError } from "../http/errors";
import { DPU } from "../http/dpuEndpoints";
import { plantId, send } from "../http/sealedPost";
import { pick, rowsFrom } from "../utils/loose";
import { readSealed } from "../transaction/tankerDispatch.api";
import {
  activeFromServer,
  activeRaw,
  listHeads,
  type DeductionHead,
} from "../master/deductionMaster.api";


export function applyOrder(
  heads: DeductionHead[],
  order: string[],
): DeductionHead[] {
  const byCode = new Map(heads.map((h) => [h.code, h]));
  const placed = order
    .map((c) => byCode.get(c))
    .filter((h): h is DeductionHead => !!h);
  const have = new Set(placed.map((h) => h.code));
  return [...placed, ...heads.filter((h) => !have.has(h.code))];
}

interface SavedRow {
  code: string;
  priority: number;
  /** raw IsActive value when this reply carries one, otherwise undefined */
  activeRaw: unknown;
}

/** POST GetDeductionPriorities { PlantId } -> RefCode codes in saved order (Priority 1, 2, 3 ...). */
async function savedRows(): Promise<SavedRow[]> {
  let reply: unknown;
  try {
    reply = await readSealed(
      DPU.getDeductionPriorities,
      { PlantId: String(plantId()) },
      "Priority list",
      "xor",
    );
  } catch (e) {
    // "no record" = nothing saved yet; any other problem is shown
    if (e instanceof ApiError && /no\s*(record|data)/i.test(e.message)) return [];
    throw e;
  }
 
  return rowsFrom(reply)
    .map((r) => ({
      code: pick(r, ["refcode", "headid", "id", "code"]),
      priority: Number(pick(r, ["priority"])) || 0,
      activeRaw: activeRaw(r),
    }))
    .filter((r) => r.code);
}


export async function getPriorityList(): Promise<DeductionHead[]> {
  const [heads, saved] = await Promise.all([listHeads(), savedRows()]);

  const activeByCode = new Map<string, unknown>();
  for (const r of saved) if (r.activeRaw !== undefined) activeByCode.set(r.code, r.activeRaw);

  const merged = heads.map((h) =>
    !h.activeKnown && activeByCode.has(h.code)
      ? { ...h, active: activeFromServer(activeByCode.get(h.code)), activeKnown: true }
      : h,
  );

  const order = saved
    .filter((r) => r.priority > 0)
    .sort((a, b) => a.priority - b.priority)
    .map((r) => r.code);
  return order.length ? applyOrder(merged, order) : merged;
}

const today = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** POST DeductionPriority: the whole list, top row = Priority 1. */
export async function savePriority(codes: string[]): Promise<void> {
  if (!codes.length)
    throw new ApiError("There is no deduction to save.", "config");
  const PlantId = String(plantId());
  const Date = today();
  await send(
    DPU.deductionPriority,
    codes.map((code, i) => ({
      PlantId,
      Date,
      RefCode: Number(code),
      Priority: i + 1,
    })),
    "Priority save",
  );
}

/** One step up (-1) or down (+1); returns the same array when the row is already at the edge. */
export function moveRow<T>(rows: T[], index: number, step: -1 | 1): T[] {
  const to = index + step;
  if (index < 0 || index >= rows.length || to < 0 || to >= rows.length)
    return rows;
  const next = rows.slice();
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}