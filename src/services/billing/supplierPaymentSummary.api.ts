import { clearRequestMemo } from "../http/client";
import { dpuGet } from "../http/dpu";
import { DPU } from "../http/dpuEndpoints";
import { ApiError } from "../http/errors";
import { apiDate } from "../utils/date";
import { isObj, norm, type Obj } from "../utils/loose";
import { plantIdOf } from "./cattleFeed.api";
import { bankPayRowsOf } from "./bankPaymentSummary.api";

export interface SupplierPayRow {
  key: string;
  vlcId: string;
  id: string;
  name: string;
  cowLiter: number;
  buffLiter: number;
  mixLiter: number;
  totalLiter: number;
  cowAmount: number;
  buffAmount: number;
  mixAmount: number;
  totalAmount: number;
  billAmount: number;
  avgRate: number;

  heads: Record<string, number>;
  totalAdditions: number;
  totalDeductions: number;
  previousBalance: number;
  payable: number;
}

const FIXED = new Set([
  "farmerid",
  "farmername",
  "farmerbank",
  "farmerbankac",
  "farmerbankbranch",
  "farmercontact",
  "cowliter",
  "buffliter",
  "mixliter",
  "avgrate",
  "cowamount",
  "buffamount",
  "mixamount",
  "billamount",
  "previousbalance",
  "remaining",
  "deduction",
  "totaladditions",
  "totaldeductions",
  "finalpayablebill",
  "stationid",
  "plantid",
  "vlcid",
]);

const text = (v: unknown) =>
  v === undefined || v === null ? "" : String(v).trim();

const amountOf = (v: unknown): number | undefined => {
  const t = text(v).replace(/,/g, "");
  if (t === "") return 0;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function toSupplierPayRow(
  r: Obj,
  vlcId: string,
  index: number,
): SupplierPayRow {
  const by = new Map(Object.entries(r).map(([k, v]) => [norm(k), v]));
  const str = (k: string) => text(by.get(k));
  const n = (k: string) => amountOf(by.get(k)) ?? 0;

  const heads: Record<string, number> = {};
  for (const [k, v] of Object.entries(r)) {
    if (FIXED.has(norm(k))) continue;
    const x = amountOf(v);
    if (x !== undefined) heads[k] = x;
  }

  const id = str("farmerid");
  return {
    key: `${vlcId}|${id}|${index}`,
    vlcId,
    id,
    name: str("farmername"),
    cowLiter: n("cowliter"),
    buffLiter: n("buffliter"),
    mixLiter: n("mixliter"),
    totalLiter: r2(n("cowliter") + n("buffliter") + n("mixliter")),
    cowAmount: n("cowamount"),
    buffAmount: n("buffamount"),
    mixAmount: n("mixamount"),
    totalAmount: r2(n("cowamount") + n("buffamount") + n("mixamount")),
    billAmount: n("billamount"),
    avgRate: n("avgrate"),
    heads,
    totalAdditions: n("totaladditions"),
    totalDeductions: n("totaldeductions"),
    previousBalance: n("previousbalance"),
    payable: n("finalpayablebill"),
  };
}

export interface SupplierPayResult {
  rows: SupplierPayRow[];
  failed: Array<{ vlcId: string; message: string }>;
}

async function one(
  from: string,
  to: string,
  vlcId: string,
): Promise<SupplierPayRow[]> {
  const q =
    `${DPU.supplierPaymentSummary}?fromdate=${encodeURIComponent(apiDate(from))}` +
    `&todate=${encodeURIComponent(apiDate(to))}` +
    `&stationid=${encodeURIComponent(vlcId)}` +
    `&plantid=${encodeURIComponent(plantIdOf())}`;
  try {
    const json = await dpuGet(q, 0);
    if (isObj(json) && (json.Success ?? json.success) === false) {
      const message = String(json.Message ?? json.message ?? "").trim();

      if (/no\s*(record|data)|freeze\s*milk\s*bill/i.test(message)) return [];
      throw new ApiError(
        message || "The server did not return a summary.",
        "server",
      );
    }
    return bankPayRowsOf(json).map((r, i) => toSupplierPayRow(r, vlcId, i));
  } catch (e) {
    if (e instanceof ApiError && e.kind === "parse" && /empty/i.test(e.message))
      return [];
    throw e;
  }
}

export async function getSupplierPaymentSummary(
  from: string,
  to: string,
  vlcIds: string[],
): Promise<SupplierPayResult> {
  clearRequestMemo();
  const settled = await Promise.allSettled(
    vlcIds.map((id) => one(from, to, id)),
  );
  const rows: SupplierPayRow[] = [];
  const failed: SupplierPayResult["failed"] = [];
  settled.forEach((s, i) => {
    if (s.status === "fulfilled") rows.push(...s.value);
    else
      failed.push({
        vlcId: vlcIds[i],
        message:
          s.reason instanceof Error ? s.reason.message : "The request failed.",
      });
  });
  if (failed.length === vlcIds.length && vlcIds.length > 0)
    throw new ApiError(failed[0].message, "server");
  return { rows, failed };
}
