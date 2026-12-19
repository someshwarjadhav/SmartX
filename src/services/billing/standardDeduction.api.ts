import {
  dpuGet,
  dpuSaveAttempts,
  encryptedShapes,
  type SaveAttempt,
} from "../http/dpu";
import { DPU } from "../http/dpuEndpoints";
import { clearRequestMemo } from "../http/client";
import { encryptXorPayload } from "../../lib/portal/crypto";
import { isNoRecord, unwrapObj } from "../http/dpuHelpers";
import { ApiError } from "../http/errors";
import { isObj, norm } from "../utils/loose";
import {
  DEDUCTION_TYPES,
  listActiveHeads,
  listHeadsByMode,
  type DeductionHead,
  type DeductionType,
} from "../master/deductionMaster.api";

export const CN_LIST_PATH = DPU.farmerMasterCN;
export const CN_SAVE_PATH = DPU.farmerMasterCNEntry;

export interface CategoryOption {
  id: string;
  label: string;
  flag: string;
}

export const CATEGORIES: CategoryOption[] = [
  { id: "incentive", label: "Incentive", flag: "CM" },
  { id: "transport", label: "Transport", flag: "TN" },
  { id: "milkdeposit", label: "Milk Deposit", flag: "MD" },
];

/**
 * Flags the server already knows for the three old heads. Any other Auto head of the Deduction Master is sent with its own
 * RefCode as the flag (the backend must accept it - see the note in the hand-over).
 */
const KNOWN_FLAGS: Array<[RegExp, string]> = [
  [/commission|incentive/i, "CM"],
  [/transport/i, "TN"],
  [/deposit|member\s*due/i, "MD"],
];

const toCategory = (h: DeductionHead): CategoryOption => ({
  id: h.code,
  label: h.name,
  flag: KNOWN_FLAGS.find(([re]) => re.test(h.name))?.[1] ?? h.code,
});

/** Categories of the VLC Standard Deduction form: the Auto heads of the Deduction Master. */
export async function getAutoCategories(): Promise<CategoryOption[]> {
  return (await listHeadsByMode("Auto")).map(toCategory);
}

/** Types offered on the Standard Deduction form: every Deduction Master type except Variable (fixed list, not from the server). */
export const STANDARD_FORM_TYPES: readonly DeductionType[] = DEDUCTION_TYPES.filter(
  (t) => t !== "Variable",
);

export interface HeadCategory extends CategoryOption {
  type: DeductionType;
}

/** Every head of the Deduction Master with its type; the form filters them by the type picked on screen. */
export async function getHeadCategories(): Promise<HeadCategory[]> {
  return (await listActiveHeads())
    .filter((h) => STANDARD_FORM_TYPES.includes(h.type))
    .map((h) => ({ ...toCategory(h), type: h.type }));
}

export interface CnFarmer {
  farmerId: string;
  farmerName: string;
}

export interface CnRow extends CnFarmer {
  cow: string;
  buff: string;
  mix: string;
}

export interface CnData {
  farmers: CnFarmer[];
  saved: CnRow[];
}

const text = (v: unknown): string =>
  v === null || v === undefined ? "" : String(v).trim();

function field(r: Record<string, unknown>, names: string[]): string {
  const wanted = names.map(norm);
  for (const k of Object.keys(r))
    if (wanted.includes(norm(k))) return text(r[k]);
  return "";
}

const listAt = (
  o: Record<string, unknown>,
  name: string,
): Record<string, unknown>[] => {
  const key = Object.keys(o).find((k) => norm(k) === norm(name));
  const v = key ? o[key] : undefined;
  return Array.isArray(v) ? v.filter(isObj) : [];
};

/**
 * FarmerMasterCN list. Query params: id, code (deduction head RefCode, e.g. 5003), effectivedate. No flag.
 */
export async function getFarmers(
  vlcid: string,
  effectiveDate: string,
  code: string,
): Promise<CnData> {
  const qs =
    `id=${encodeURIComponent(vlcid)}` +
    `&code=${encodeURIComponent(code)}` +
    `&effectivedate=${encodeURIComponent(effectiveDate)}`;
  const reply = await dpuGet(`${CN_LIST_PATH}?${qs}`, 0); // already decrypted by dpu.ts
  const json = unwrapObj(reply, ["FarmerList", "CommisionList"]);
  if (!json) {
    if (
      isNoRecord(reply) ||
      (isObj(reply) &&
        (reply.Success ?? reply.success) !== false &&
        !Object.keys(reply).length)
    )
      return { farmers: [], saved: [] };
    throw new ApiError("The server reply has an unexpected shape.", "parse");
  }

  const farmers: CnFarmer[] = listAt(json, "FarmerList")
    .map((r) => ({
      farmerId: field(r, ["farmerid", "codeno"]),
      farmerName: field(r, ["farmername", "name"]),
    }))
    .filter((f) => f.farmerId);

  const saved: CnRow[] = listAt(json, "CommisionList")
    .map((r) => ({
      farmerId: field(r, ["farmerid", "codeno"]),
      farmerName: field(r, ["farmername", "name"]),
      cow: field(r, ["cow", "cowrate", "cowvalue"]),
      buff: field(r, ["buff", "buffalo", "buffrate", "buffvalue"]),
      mix: field(r, ["mix", "mixrate", "mixvalue"]),
    }))
    .filter((r) => r.farmerId);

  const have = new Set(saved.map((s) => s.farmerId));
  const out = { farmers: farmers.filter((f) => !have.has(f.farmerId)), saved };
  return out;
}

export interface CnSave {
  vlcid: string;
  /** Insert flag of the save API. The old working branch always sent "0". Default "0" when not given. */
  flag?: string;
  effectiveDate: string;
  code: string;

  orderNo: string;
  rows: CnRow[];
}

export const toPayload = (s: CnSave) => ({
  StationId: s.vlcid,
  EffectiveDate: s.effectiveDate,
  Code: s.code,
  OrderNo: s.orderNo,
  Details: s.rows.map((r) => ({
    FarmerId: r.farmerId,
    FarmerName: r.farmerName,
    Cow: r.cow === "" ? 0 : Number(r.cow),
    Buff: r.buff === "" ? 0 : Number(r.buff),
    Mix: r.mix === "" ? 0 : Number(r.mix),
  })),
});

const VLC_NOT_FOUND =
  /no\s*vlcc?\s*found|error\s*in\s*data|vlcc?\s*(id\s*)?(is\s*)?(not\s*found|required|missing)/i;

export function saveLayouts(
  s: CnSave,
  path: string = CN_SAVE_PATH,
): SaveAttempt[] {
  const xor = (v: unknown) => ({ Payload: encryptXorPayload(v) });
  const num = (v: string) =>
    v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : v;
  const n0 = (v: string) =>
    v === "" || !Number.isFinite(Number(v)) ? 0 : Number(v);
  const money = (v: string) => n0(v).toFixed(2);

  const portal = (
    o: {
      ids?: "text" | "number";
      rates?: "number" | "money";
      pascalRows?: boolean;
      /** add the `Flag` field ("0" = insert), exactly like the old working branch */
      flag?: boolean;
    } = {},
  ) => {
    const idv = (v: string) => (o.ids === "number" ? num(v) : v);
    const rate = (v: string) => (o.rates === "money" ? money(v) : n0(v));
    return {
      StationId: idv(s.vlcid),
      ...(o.flag ? { Flag: s.flag ?? "0" } : {}),
      EffectiveDate: s.effectiveDate,
      Code: s.code,
      OrderNo: s.orderNo,
      Details: s.rows.map((r) =>
        o.pascalRows
          ? {
              FarmerId: idv(r.farmerId),
              FarmerName: r.farmerName,
              CodeNo: idv(r.farmerId),
              Cow: rate(r.cow),
              Buff: rate(r.buff),
              Mix: rate(r.mix),
            }
          : {
              farmerid: idv(r.farmerId),
              farmername: r.farmerName,
              codeno: idv(r.farmerId),
              Cow: rate(r.cow),
              Buff: rate(r.buff),
              Mix: rate(r.mix),
            },
      ),
    };
  };

  // same names as the list call (id, code, effectivedate), no Flag
  const listStyle = (pascalRows: boolean, withFlag = false) => ({
    id: s.vlcid,
    ...(withFlag ? { Flag: s.flag ?? "0" } : {}),
    code: s.code,
    effectivedate: s.effectiveDate,
    Details: portal({ pascalRows }).Details,
  });

  const attempts: SaveAttempt[] = [
    // The old branch (which saved fine) always sent Flag "0": these go first.
    { label: "xor-portal-exact-flag0", path, body: xor(portal({ flag: true })) },
    {
      label: "xor-portal-exact-money-flag0",
      path,
      body: xor(portal({ flag: true, rates: "money" })),
    },
    { label: "xor-list-style-flag0", path, body: xor(listStyle(false, true)) },
    { label: "xor-list-style", path, body: xor(listStyle(false)) },
    { label: "xor-list-style-pascal-rows", path, body: xor(listStyle(true)) },
    { label: "xor-portal-exact", path, body: xor(portal()) },
    {
      label: "xor-portal-exact-money",
      path,
      body: xor(portal({ rates: "money" })),
    },
    {
      label: "xor-portal-data-text",
      path,
      body: xor({ data: JSON.stringify(portal()) }),
    },
    {
      label: "xor-portal-Data-text",
      path,
      body: xor({ Data: JSON.stringify(portal()) }),
    },
    {
      label: "xor-portal-numeric-ids",
      path,
      body: xor(portal({ ids: "number" })),
    },
    {
      label: "xor-portal-pascal-rows",
      path,
      body: xor(portal({ pascalRows: true })),
    },
    { label: "xor-old-layout", path, body: xor(toPayload(s)) },
  ];
  try {
    attempts.push({
      label: "aes-list-style",
      path,
      body: encryptedShapes(listStyle(false))[0],
    });
  } catch {
    /* no AES key: the XOR layouts are enough */
  }
  return attempts;
}

export async function saveCommission(s: CnSave): Promise<string> {
  
  const message = await dpuSaveAttempts(
    "FarmerMasterCNEntry",
    saveLayouts(s),
    "POST",
    VLC_NOT_FOUND,
  );
  clearRequestMemo();
  return message || "Saved";
}