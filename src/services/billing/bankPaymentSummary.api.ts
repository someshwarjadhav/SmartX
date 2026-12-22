import { clearRequestMemo } from "../http/client";
import { dpuGet } from "../http/dpu";
import { DPU } from "../http/dpuEndpoints";
import { ApiError } from "../http/errors";
import { apiDate } from "../utils/date";
import { isObj, norm, rowsFrom, type Obj } from "../utils/loose";
import { plantIdOf } from "./cattleFeed.api";

/**
 * Bank Payment Summary API.
 * GET https://dpu.shivinfotech.co.in/api/Login/bankPaymentSummary?fromdate=&todate=&stationid=&plantid=
 */
export const BANK_PAY_FARMER_PATH = DPU.bankPaymentSummary;

export type BankPayType = "farmer";

export const BANK_PAY_TYPES: Array<{ id: BankPayType; label: string }> = [
  { id: "farmer", label: "Farmer" },
];

/** Every figure is shown exactly as the API sends it: nothing is recalculated on the page. */
export interface BankPayRow {
  key: string;
  vlcId: string;
  id: string;
  name: string;
  bankName: string;
  accountNo: string;
  ifsc: string;
  contact: string;
  billAmount: number;
  remaining: number;
  deduction: number;
  /** the deduction / incentive heads of the reply (Cattle feed, Advance, Commission ...), keyed by the API's name */
  heads: Record<string, number>;
  totalAdditions: number;
  totalDeductions: number;
  payable: number;
}

/** API fields (normalised) that have a fixed column of their own; any other numeric field is a head */
const FIXED = new Set([
  "farmerid",
  "farmername",
  "farmerbank",
  "farmerbankac",
  "farmerbankbranch",
  "farmercontact",
  "billamount",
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

export function bankPayRowsOf(json: unknown): Obj[] {
  if (typeof json === "string") {
    try {
      return bankPayRowsOf(JSON.parse(json));
    } catch {
      return [];
    }
  }
  const direct = rowsFrom(json);
  if (direct.length) return direct;
  if (isObj(json)) {
    for (const v of Object.values(json)) {
      if (Array.isArray(v)) {
        const rows = v.filter(isObj);
        if (rows.length) return rows;
      }
      if (isObj(v)) {
        const inner = bankPayRowsOf(v);
        if (inner.length) return inner;
      }
    }
  }
  return [];
}

export function toBankPayRow(r: Obj, vlcId: string, index: number): BankPayRow {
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
    bankName: str("farmerbank"),
    accountNo: str("farmerbankac"),
    ifsc: str("farmerbankbranch"),
    contact: str("farmercontact"),
    billAmount: n("billamount"),
    remaining: n("remaining"),
    deduction: n("deduction"),
    heads,
    totalAdditions: n("totaladditions"),
    totalDeductions: n("totaldeductions"),
    payable: n("finalpayablebill"),
  };
}

export interface BankPayResult {
  rows: BankPayRow[];
  failed: Array<{ vlcId: string; message: string }>;
  total: number;
}

async function one(
  type: BankPayType,
  from: string,
  to: string,
  vlcId: string,
): Promise<BankPayRow[]> {
  const path = BANK_PAY_FARMER_PATH;
  void type;
  const q =
    `${path}?fromdate=${encodeURIComponent(apiDate(from))}` +
    `&todate=${encodeURIComponent(apiDate(to))}` +
    `&stationid=${encodeURIComponent(vlcId)}` +
    `&plantid=${encodeURIComponent(plantIdOf())}`;
  try {
    const json = await dpuGet(q, 0);
    if (isObj(json) && (json.Success ?? json.success) === false) {
      const message = String(json.Message ?? json.message ?? "").trim();
      // not frozen yet = no rows, so the page shows the toast (same as Payment Summary), not the error box
      if (/no\s*(record|data)|freeze\s*milk\s*bill/i.test(message)) return [];
      throw new ApiError(
        message || "The server did not return a summary.",
        "server",
      );
    }
    const list = bankPayRowsOf(json);
    return list.map((r, i) => toBankPayRow(r, vlcId, i));
  } catch (e) {
    if (e instanceof ApiError && e.kind === "parse" && /empty/i.test(e.message))
      return [];
    throw e;
  }
}

export async function getBankPaymentSummary(
  type: BankPayType,
  from: string,
  to: string,
  vlcIds: string[],
): Promise<BankPayResult> {
  clearRequestMemo();
  const settled = await Promise.allSettled(
    vlcIds.map((id) => one(type, from, to, id)),
  );
  const rows: BankPayRow[] = [];
  const failed: BankPayResult["failed"] = [];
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
  return {
    rows,
    failed,
    total: vlcIds.length,
  };
}