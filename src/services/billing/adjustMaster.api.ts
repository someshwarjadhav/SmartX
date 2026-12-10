import { ApiError } from "../http/errors";
import { DPU } from "../http/dpuEndpoints";
import { plantId, send } from "../http/sealedPost";
import { readSealed } from "../transaction/tankerDispatch.api";
import { fetchDpuFarmerMaster } from "../farmer/farmer.api";
import { isObj, norm, pick, type Obj } from "../utils/loose";

export interface AdjustAccount {
  id: string;
  name: string;
}

export interface AdjustData {
  auto: AdjustAccount[];
  manual: AdjustAccount[];

  isDefault: boolean;
}

export const isManualByDefault = (headName: string): boolean =>
  /advance|cattle\s*feed/i.test(headName);

export const FLAG_AUTO = "A";
export const FLAG_MANUAL = "M";

export interface AdjustMasterRequest {
  StationId: string;

  AdjustNo: number;

  DeductionCode: number;
  FarmerId: number;
  Flag: string;

  CreatedBy: number;
  CreatedDateTime: string;
  ModifyBy?: number | null;
  ModifyDateTime?: string | null;
}

export const byId = (a: AdjustAccount, b: AdjustAccount) =>
  a.id.localeCompare(b.id, undefined, { numeric: true });

const isAuto = (flag: string) => /^a/i.test(flag.trim());

export const READ_SAVED = true;

const NO_RECORD = /no\s*(record|data)/i;

interface Saved {
  auto: Set<string>;

  any: boolean;

  names: Map<string, string>;
}

const opened = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (!/^[[{]/.test(t)) return v;
  try {
    return JSON.parse(t);
  } catch {
    return v;
  }
};

const rowsAt = (v: unknown): Obj[] => {
  const x = opened(v);
  return Array.isArray(x) ? x.filter(isObj) : [];
};

function readLists(
  reply: unknown,
  depth = 0,
): { auto: Obj[]; manual: Obj[] } | null {
  const body = opened(reply);
  if (Array.isArray(body)) {
    const out: { auto: Obj[]; manual: Obj[] } = { auto: [], manual: [] };
    for (const r of body.filter(isObj)) {
      const wrapped = Object.keys(r).some((k) => /auto|manual/.test(norm(k)));
      const inner = wrapped ? readLists(r, depth + 1) : null;
      if (inner) {
        out.auto.push(...inner.auto);
        out.manual.push(...inner.manual);
      } else if (isAuto(pick(r, ["flag"]))) out.auto.push(r);
      else out.manual.push(r);
    }
    return out;
  }
  if (!isObj(body) || depth > 3) return null;
  const keys = Object.keys(body);
  const autoKey = keys.find((k) => norm(k).includes("auto"));
  const manualKey = keys.find((k) => norm(k).includes("manual"));
  if (autoKey || manualKey)
    return {
      auto: autoKey ? rowsAt(body[autoKey]) : [],
      manual: manualKey ? rowsAt(body[manualKey]) : [],
    };
  for (const k of keys)
    if (["data", "result", "results", "response", "table"].includes(norm(k))) {
      const inner = readLists(body[k], depth + 1);
      if (inner) return inner;
    }
  return null;
}

const idOf = (r: Obj) => pick(r, ["farmerid", "codeno", "farmercode", "id"]);
const nameOf = (r: Obj) => pick(r, ["farmername", "name"]);

async function readSaved(stationId: string, headCode: string): Promise<Saved> {
  const out: Saved = { auto: new Set(), any: false, names: new Map() };
  if (!READ_SAVED) return out;
  let reply: unknown;
  try {
    reply = await readSealed(
      DPU.getAdjustMaster,
      { StationId: stationId, DeductionCode: Number(headCode) },
      "Adjust master",
    );
  } catch (e) {
    if (e instanceof ApiError && NO_RECORD.test(e.message)) return out;
    throw e;
  }
  if (isObj(reply)) {
    const ok = reply.Success ?? reply.success;
    const m = String(reply.Message ?? reply.message ?? "");
    if (
      (ok === false || String(ok).toLowerCase() === "false") &&
      !NO_RECORD.test(m) &&
      m
    )
      throw new ApiError(m, "server");
  }
  const lists = readLists(reply);
  if (!lists) return out;
  for (const [rows, isAutoList] of [
    [lists.auto, true],
    [lists.manual, false],
  ] as const)
    for (const r of rows) {
      const id = idOf(r);
      if (!id) continue;
      out.any = true;
      if (isAutoList) out.auto.add(id);
      const n = nameOf(r);
      if (n) out.names.set(id, n);
    }
  return out;
}

export async function getAdjust(
  stationId: string,
  headCode: string,
  headName = "",
): Promise<AdjustData> {
  const [farmers, saved] = await Promise.all([
    fetchDpuFarmerMaster(stationId),
    readSaved(stationId, headCode),
  ]);
  const seen = new Set<string>();
  const all: AdjustAccount[] = [];
  const add = (id: string, name: string) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    all.push({ id, name: name || saved.names.get(id) || "" });
  };
  for (const f of farmers) add(f.farmerId, f.name);
  for (const [id, name] of saved.names) add(id, name);
  all.sort(byId);
  if (!saved.any) {
    const manualFirst = isManualByDefault(headName);
    return {
      auto: manualFirst ? [] : all,
      manual: manualFirst ? all : [],
      isDefault: true,
    };
  }
  return {
    auto: all.filter((a) => saved.auto.has(a.id)),
    manual: all.filter((a) => !saved.auto.has(a.id)),
    isDefault: false,
  };
}

const asNumber = (v: string, what: string): number => {
  const n = Number(v);
  if (!v.trim() || !Number.isFinite(n))
    throw new ApiError(`${what} "${v}" is not a number.`, "config");
  return n;
};

export function buildRequests(
  stationId: string,
  headCode: string,
  auto: AdjustAccount[],
  manual: AdjustAccount[],
): AdjustMasterRequest[] {
  const createdBy = plantId();
  const deductionCode = asNumber(headCode, "Deduction code");
  const now = new Date().toISOString();
  const row = (a: AdjustAccount, Flag: string): AdjustMasterRequest => ({
    StationId: stationId,
    AdjustNo: 0,
    DeductionCode: deductionCode,
    FarmerId: asNumber(a.id, "Farmer id"),
    Flag,
    CreatedBy: createdBy,
    CreatedDateTime: now,
    ModifyBy: null,
    ModifyDateTime: null,
  });
  return [
    ...auto.map((a) => row(a, FLAG_AUTO)),
    ...manual.map((a) => row(a, FLAG_MANUAL)),
  ];
}

export async function saveAdjust(
  stationId: string,
  headCode: string,
  auto: AdjustAccount[],
  manual: AdjustAccount[],
): Promise<string> {
  if (!stationId) throw new ApiError("Select a station first.", "config");
  if (!headCode) throw new ApiError("Select a deduction name first.", "config");
  if (auto.length + manual.length === 0)
    throw new ApiError("This station has no farmers to save.", "config");

  const { message } = await send(
    DPU.addAdjustMaster,
    buildRequests(stationId, headCode, auto, manual),
    "Adjust master save",
  );
  return message;
}
