import { clearRequestMemo, listOf, parseGatewayText } from "../http/client";
import {
  dpuGet,
  dpuPostJson,
  dpuSaveAttempts,
  type SaveAttempt,
} from "../http/dpu";
import { encryptXorPayload } from "../../lib/portal/crypto";
import { dpuSaveQuery } from "../http/dpuHelpers";
import { DPU } from "../http/dpuEndpoints";
import { ApiError } from "../http/errors";
import { rowsOfReply } from "../farmer/farmer.api";
import { invalidateAllData } from "../../hooks/useQuery";

export const MANAGE_LIST_PATH = DPU.farmerCollection;
export const MANAGE_UPDATE_PATH = DPU.updateMilkEntry;
export const MANAGE_DELETE_PATH = DPU.farmerCollectionDelete;

export type CollectionRow = Record<string, unknown>;

export interface CollectionQuery {
  vlccid: string;
  shift: string; //    M | E
  milktype: string; // C | B | M
  fromdate: string;
  todate: string;
}

export async function getCollection(
  q: CollectionQuery,
): Promise<CollectionRow[]> {
  const reply = await dpuPostJson(
    MANAGE_LIST_PATH,
    {
      id: q.vlccid,
      stationid: q.vlccid,
      shift: q.shift,
      milktype: q.milktype,
      fromdate: q.fromdate,
      todate: q.todate,
    },
    1,
  );
  try {
    return rowsOfReply(reply) as CollectionRow[];
  } catch (e) {
    if (e instanceof ApiError && e.kind === "parse")
      return listOf<CollectionRow>(reply);
    throw e;
  }
}

export const forgetCachedLists = () => clearRequestMemo();

function readReply(text: string): { message: string; raw: unknown } {
  const clean = text.replace(/[\r\n]+/g, " ").trim();
  let raw: unknown = clean;
  try {
    raw = parseGatewayText(clean);
  } catch {}
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    const message = String(o.Message ?? o.message ?? "").trim();
    const flag = o.Success ?? o.success ?? o.status ?? o.Status;
    if (flag === false || String(flag).toLowerCase() === "false")
      throw new ApiError(
        message || "The portal did not accept this change.",
        "server",
      );
    return { message, raw };
  }
  return { message: String(raw ?? "").trim(), raw };
}

export interface UpdateEntry {
  recordId: string;
  vlccid: string;
  date: string; //     yyyy-mm-dd
  qty: string;
  fat: string;
  snf: string;
  clr: string;
  milktype: string; // C | B | M
}

const METHOD_NOT_ACCEPTED = /error (404|405)\b/i;

export async function updateEntry(e: UpdateEntry): Promise<number> {
  const params: Record<string, string> = {
    recordid: e.recordId,
    vlccid: e.vlccid,
    dtdate: e.date,
    qty: e.qty,
    fat: e.fat,
    snf: e.snf,
    clr: e.clr,
    milktype: e.milktype,
  };
  const path = `${MANAGE_UPDATE_PATH}?${new URLSearchParams(params).toString()}`;
  const xor = (v: unknown) => ({ Payload: encryptXorPayload(v) });
  const attempts: SaveAttempt[] = [
    { label: "xor-params", path, body: xor(params) },
    { label: "xor-empty-object", path, body: xor({}) },
  ];

  let message = "";
  let done = false;
  let lastError: unknown;
  for (const method of ["PUT", "POST"] as const) {
    try {
      message = await dpuSaveAttempts(
        `updatemilkentry-${method}`,
        attempts,
        method,
        METHOD_NOT_ACCEPTED,
      );
      done = true;
      break;
    } catch (err) {
      lastError = err;
      if (!(err instanceof ApiError && err.kind === "server")) throw err;
      if (!METHOD_NOT_ACCEPTED.test(err.message)) throw err;
    }
  }
  if (!done) {
    // last try: plain GET with the query string (same as the old portal call)
    try {
      const reply = await dpuGet(path, 1, undefined, true);
      message = readReply(
        typeof reply === "string" ? reply : JSON.stringify(reply),
      ).message;
    } catch (err) {
      throw err instanceof ApiError ? err : (lastError as Error);
    }
  }

  clearRequestMemo();
  // the entry changed: every report that shows it (Farmer Collection ...) must load fresh data
  invalidateAllData();
  const rate = parseFloat(message);
  if (!Number.isFinite(rate))
    throw new ApiError(
      message || "The portal did not return a rate for this entry.",
      "server",
    );
  return rate;
}

export async function deleteEntry(row: {
  recordId: string;
  vlccid: string;
  date: string;
}): Promise<string> {
  // DPU: DELETE /api/Login/FarmerCollectionDelete?id=<record id>
  const message = await dpuSaveQuery(
    "FarmerCollectionDelete",
    MANAGE_DELETE_PATH,
    { id: row.recordId, recordid: row.recordId },
    "DELETE",
  );
  // the entry is gone: every report that showed it (Farmer Collection ...) must load fresh data
  invalidateAllData();
  return message;
}
