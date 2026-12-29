import { clearRequestMemo } from "../http/client";
import { getSession } from "../session";
import {
  dpuGet,
  dpuSaveAttempts,
  encryptedShapes,
  type SaveAttempt,
} from "../http/dpu";
import { ApiError, EmptyReplyError } from "../http/errors";
import { apiDate } from "../utils/date";
import { isObj, pickValue, type Obj } from "../utils/loose";
import { num } from "../utils/parse";
import { getCashSummary } from "./cashPaymentSummary.api";
import { getFarmers as getStandardRates } from "./standardDeduction.api";
import {
  getDeductionTypes,
  getDeductions,
} from "../transaction/deductionEntry.api";
import { listHeads, type DeductionHead } from "../master/deductionMaster.api";
import { getPriorityList } from "./deductionPriority.api";

export const FARMER_BILL_PATH = "/Login/MilkBillProcessma";
export const BILL_FREEZE_PATH = "/Login/getMilkBillFreeze";

export interface BillFreeze {
  AutoRowNum: number;
  VillageId: string;
  EntryDate: string;
  StartDate: string;
  EndDate: string;
  flag: number;
  json: string;
}

const NO_RECORD = /no\s*(record|data)|not\s*found/i;

const SERVER_FILE_ERROR = /access to the path|is denied|permission/i;


// The bill API must NOT receive a plantid (the server works it out from the login / station).
const billQuery = (from: string, to: string, stationId: string) =>
  `id=0&fromdate=${encodeURIComponent(apiDate(from))}&todate=${encodeURIComponent(apiDate(to))}&stationid=${encodeURIComponent(stationId)}`;

// Safety net: whatever happens, the farmer bill GET never carries a plantid parameter.
const withoutPlantId = (url: string): string => {
  const [path, qs = ""] = url.split("?");
  const kept = qs.split("&").filter((p) => p && !/^plant_?id=/i.test(p));
  return kept.length ? `${path}?${kept.join("&")}` : (path as string);
};

function checkReply(reply: unknown): unknown {
  if (typeof reply === "string") {
    const text = reply.trim();
    if (!text) return {};
    if (/^[{[]/.test(text)) return reply;
    if (NO_RECORD.test(text)) return {};
    throw new ApiError(text, "server");
  }
  if (isObj(reply)) {
    const ok = reply.Success ?? reply.success;
    const message = String(reply.Message ?? reply.message ?? "").trim();
  
    if (ok === false) {
      if (!message || NO_RECORD.test(message)) return {};
      throw new ApiError(message, "server");
    }
  }
  return reply;
}

const TIMEOUT = /time\s*out|timed out|timeout/i;


function looksLikeMilkRows(v: unknown): boolean {
  if (!Array.isArray(v)) return false;
  const first = v.find(isObj);
  if (!first) return false;
  const keys = Object.keys(first).map((k) =>
    k.toLowerCase().replace(/[^a-z0-9]/g, ""),
  );
  return (
    keys.includes("dtdate") &&
    (keys.includes("mweight") || keys.includes("eweight"))
  );
}
const isMilkList = (key: string, v: unknown): boolean =>
  Array.isArray(v) && (/milk$/i.test(key) || looksLikeMilkRows(v));
const merged = new WeakSet<object>();

export const isMergedBill = (raw: unknown): boolean =>
  typeof raw === "object" && raw !== null && merged.has(raw);

const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const asObj = (v: unknown): Obj | null => {
  let x = v;
  if (typeof x === "string") {
    try {
      x = JSON.parse(x);
    } catch {
      return null;
    }
  }
  return isObj(x) ? x : null;
};
const normKey = (k: string): string =>
  k.toLowerCase().replace(/[^a-z0-9]/g, "");

function isDeductionRows(v: unknown): v is Obj[] {
  if (!Array.isArray(v)) return false;
  const first = v.find(isObj);
  if (!first) return false;
  if (looksLikeMilkRows(v)) return false;
  const keys = Object.keys(first).map(normKey);
  // Manual rows (headname + deductionamt) and Auto rows (commission, transport...) of the new bill API
  return (
    keys.some((k) => HEAD_NAME_KEYS.includes(k)) &&
    keys.some((k) => HEAD_AMT_KEYS.includes(k))
  );
}

const deductionRowKey = (r: Obj): string =>
  Object.keys(r)
    .map(normKey)
    .sort()
    .map((k) => {
      const orig = Object.keys(r).find((x) => normKey(x) === k) as string;
      return `${k}=${String(r[orig])}`;
    })
    .join("|");

function joinDeductionRows(a: unknown, b: Obj[]): Obj[] {
  const out: Obj[] = Array.isArray(a) ? (a.filter(isObj) as Obj[]) : [];
  const seen = new Set(out.map(deductionRowKey));
  for (const r of b) {
    if (!isObj(r)) continue;
    const k = deductionRowKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

function withoutDeductionRows(o: Obj): Obj {
  const rest: Obj = {};
  for (const [k, v] of Object.entries(o)) if (!isDeductionRows(v)) rest[k] = v;
  return rest;
}
const SUM_KEYS =
  /^(incentive|totalincentive|transport|totaltransport|milkdeposit|deposit|advance|currentadvance|cattlefeed)$/;

const ADD_UP: Array<[keyof BillExtras, string]> = [
  ["incentive", "Incentive"],
  ["transport", "Transport"],
  ["deposit", "MilkDeposit"],
  ["advance", "CurrentAdvance"],
  ["cattleFeed", "CattleFeed"],
  ["overRate", "OverRate"],
];

const ADD_UP_ALL: Array<[keyof BillExtras, string]> = [
  ["totalDeduction", "TotalDeduction"],
  ["net", "NetPayment"],
];

const WINDOW_TOTALS =
  /^(totaldeduction|totaldeductions|deductionamount|netpayment|netpayable|netamount|payableamount)$/;

function mergeBills(parts: Obj[], from: string, to: string): Obj {
  const out: Obj = {};
  const idx = new Map<string, string>();
  const acc = new Map<
    string,
    { parts: number; sum: Map<string, number>; n: Map<string, number> }
  >();
  const dmy = (d: string) => d.split("-").reverse().join("-");
  for (const part of parts) {
    for (const [key, val] of Object.entries(part)) {
      if (!isObj(val)) continue;
      const id = billHeading(key).id || key;
      const a = acc.get(id) ?? {
        parts: 0,
        sum: new Map<string, number>(),
        n: new Map<string, number>(),
      };
      acc.set(id, a);
      a.parts += 1;
      const found = scanExtras(withoutDeductionRows(val)) as Record<
        string,
        number | undefined
      >;
      for (const [field] of [...ADD_UP, ...ADD_UP_ALL]) {
        const v = found[field];
        if (v === undefined) continue;
        a.sum.set(field, (a.sum.get(field) ?? 0) + v);
        a.n.set(field, (a.n.get(field) ?? 0) + 1);
      }
      const have = idx.get(id);
      if (!have) {
        const segs = key.split(" : ");
        const k =
          segs.length > 1
            ? [...segs.slice(0, -1), `${dmy(from)} To ${dmy(to)}`].join(" : ")
            : key;
        idx.set(id, k);
        out[k] = { ...val };
        continue;
      }
      const into = out[have] as Obj;
      for (const [f, v] of Object.entries(val)) {
        const nf = f.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (isDeductionRows(v)) into[f] = joinDeductionRows(into[f], v);
        else if (Array.isArray(v) && (/milk$/.test(nf) || looksLikeMilkRows(v)))
          into[f] = [
            ...(Array.isArray(into[f]) ? (into[f] as unknown[]) : []),
            ...v,
          ];
        else if (SUM_KEYS.test(nf) && toNum(v) !== undefined)
          into[f] = (toNum(into[f]) ?? 0) + (toNum(v) as number);
        else if (!(f in into)) into[f] = v;
      }
    }
  }

  for (const [id, k] of idx) {
    const a = acc.get(id);
    const bill = out[k] as Obj;
    const rest: Obj = {};
    for (const [f, v] of Object.entries(bill))
      if (!WINDOW_TOTALS.test(f.toLowerCase().replace(/[^a-z0-9]/g, "")))
        rest[f] = v;
    const extra: Obj = {};
    if (a) {
      for (const [field, name] of ADD_UP)
        if ((a.n.get(field) ?? 0) > 0)
          extra[name] = Math.round((a.sum.get(field) as number) * 100) / 100;
      for (const [field, name] of ADD_UP_ALL)
        if ((a.n.get(field) ?? 0) === a.parts)
          extra[name] = Math.round((a.sum.get(field) as number) * 100) / 100;
    }
    
    const fromRows = scanExtras(
      Object.fromEntries(
        Object.entries(rest).filter(([, v]) => isDeductionRows(v)),
      ),
    );
    if (fromRows.advance !== undefined && extra.CurrentAdvance === undefined)
      extra.CurrentAdvance = fromRows.advance;
    if (fromRows.cattleFeed !== undefined && extra.CattleFeed === undefined)
      extra.CattleFeed = fromRows.cattleFeed;
    out[k] = { ...extra, ...rest };
  }
  return out;
}

// Without plantid the server finds the plant from the login token (Postman sends it as Authorization).
// First call goes without a token (no CORS preflight); if the server refuses (404/401/403) it is
// repeated with the token, and the working mode is remembered so later calls go straight to it.
let billNeedsToken = false;
const REFUSED = /error\s*(404|401|403)\b/;

async function billGet(path: string, timeoutMs?: number): Promise<unknown> {
  const token = getSession()?.token;
  const withToken = { Authorization: `Bearer ${token ?? ""}` };
  if (billNeedsToken && token)
    return dpuGet(path, 0, timeoutMs, true, withToken);
  try {
    return await dpuGet(path, 0, timeoutMs, true);
  } catch (e) {
    if (
      token &&
      e instanceof ApiError &&
      (e.kind === "auth" || REFUSED.test(e.message))
    ) {
      const reply = await dpuGet(path, 0, timeoutMs, true, withToken);
      billNeedsToken = true;
      return reply;
    }
    throw e;
  }
}

async function billOnce(
  from: string,
  to: string,
  stationId: string,
  timeoutMs?: number,
): Promise<unknown> {
  const qs = billQuery(from, to, stationId);
  clearRequestMemo();
  try {
    return checkReply(
      await billGet(withoutPlantId(`${FARMER_BILL_PATH}?${qs}`), timeoutMs),
    );
  } catch (e) {
    if (e instanceof EmptyReplyError) return {};

    if (
      e instanceof ApiError &&
      e.kind !== "auth" &&
      SERVER_FILE_ERROR.test(e.message)
    ) {
      return {};
    }
    throw e;
  }
}

const partial = new WeakMap<object, string[]>();

export const missingRanges = (raw: unknown): string[] =>
  typeof raw === "object" && raw !== null ? (partial.get(raw) ?? []) : [];


export function hasBillData(raw: unknown): boolean {
  const o = asObj(raw);
  return !!o && Object.values(o).some((v) => isObj(v) || asObj(v) !== null);
}


export function replyKeys(raw: unknown): string[] {
  const o = asObj(raw);
  return o ? Object.keys(o).slice(0, 3) : [];
}

const WINDOW_DAYS = 5;
const SINGLE_CALL_DAYS = 15;
const SINGLE_PROBE_MS = 45_000;
const WINDOW_PARALLEL = 5;

const WINDOW_TIMEOUT_MS = 60_000;

const winCache = new Map<string, { at: number; got: Obj[] }>();
const CACHE_MS = 10 * 60_000;
const localToday = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const cacheKey = (stationId: string, start: string, end: string) =>
  `${getSession()?.scope ?? ""}|${stationId}|${start}|${end}`;
function fromCache(
  stationId: string,
  start: string,
  end: string,
): Obj[] | null {
  const hit = winCache.get(cacheKey(stationId, start, end));
  return hit && Date.now() - hit.at < CACHE_MS ? hit.got : null;
}
function toCache(stationId: string, start: string, end: string, got: Obj[]) {
  if (end >= addDays(localToday(), -1)) return; // today's and yesterday's entries can still change
  if (winCache.size > 200) winCache.clear();
  winCache.set(cacheKey(stationId, start, end), { at: Date.now(), got });
}
const dmyShort = (iso: string): string => iso.split("-").reverse().join("-");
const dayCount = (from: string, to: string): number =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  ) + 1;

export interface BillProgress {
  done: number;
  total: number;
  
  raw: unknown;
}

/** backend message of the days that could not be loaded */
const reasons = new WeakMap<string[], string>();
const partialReason = new WeakMap<object, string>();

export const missingReason = (raw: unknown): string =>
  typeof raw === "object" && raw !== null ? (partialReason.get(raw) ?? "") : "";

async function fetchSpan(
  start: string,
  end: string,
  stationId: string,
  missing: string[],
): Promise<Obj[]> {
  const kept = fromCache(stationId, start, end);
  if (kept) return kept;
  const missingBefore = missing.length;
  const parts = await fetchSpanLive(start, end, stationId, missing);
  if (missing.length === missingBefore) toCache(stationId, start, end, parts);
  return parts;
}

async function fetchSpanLive(
  start: string,
  end: string,
  stationId: string,
  missing: string[],
): Promise<Obj[]> {
  try {
    const got = asObj(await billOnce(start, end, stationId, WINDOW_TIMEOUT_MS));
    return got && Object.keys(got).length ? [got] : [];
  } catch (e) {
    if (e instanceof ApiError && e.kind === "auth") throw e;
    if (e instanceof ApiError && e.kind === "cancelled") throw e;
    if (start >= end) {
      try {
        const got = asObj(
          await billOnce(start, end, stationId, WINDOW_TIMEOUT_MS),
        );
        return got && Object.keys(got).length ? [got] : [];
      } catch (err) {
        if (err instanceof Error) reasons.set(missing, err.message);
        missing.push(start);
        return [];
      }
    }
    const mid = addDays(start, Math.floor((dayCount(start, end) - 1) / 2));
    const left = await fetchSpan(start, mid, stationId, missing);
    const right = await fetchSpan(addDays(mid, 1), end, stationId, missing);
    return [...left, ...right];
  }
}

/** days (yyyy-mm-dd) -> "dd-mm-yyyy To dd-mm-yyyy" ranges */
function dayRanges(days: string[]): string[] {
  const sorted = [...new Set(days)].sort();
  const out: string[] = [];
  let from = "";
  let prev = "";
  for (const d of sorted) {
    if (from && addDays(prev, 1) === d) {
      prev = d;
      continue;
    }
    if (from)
      out.push(
        from === prev
          ? dmyShort(from)
          : `${dmyShort(from)} To ${dmyShort(prev)}`,
      );
    from = d;
    prev = d;
  }
  if (from)
    out.push(
      from === prev ? dmyShort(from) : `${dmyShort(from)} To ${dmyShort(prev)}`,
    );
  return out;
}

type BillHeads = Awaited<ReturnType<typeof getDeductionTypes>>;
const headCache = new Map<string, BillHeads>();
const HEADS_KEY = (station: string) => `smartx.billHeads.${station}`;
const HEADS_TTL_MS = 24 * 60 * 60_000;

function keptHeads(station: string): BillHeads {
  const mem = headCache.get(station);
  if (mem?.length) return mem;
  try {
    const raw = localStorage.getItem(HEADS_KEY(station));
    const saved = raw
      ? (JSON.parse(raw) as { at: number; types: BillHeads })
      : null;
    if (saved && Date.now() - saved.at < HEADS_TTL_MS && saved.types?.length) {
      headCache.set(station, saved.types);
      return saved.types;
    }
  } catch {
   
  }
  return [];
}
function keepHeads(station: string, types: BillHeads): void {
  headCache.set(station, types);
  try {
    localStorage.setItem(
      HEADS_KEY(station),
      JSON.stringify({ at: Date.now(), types }),
    );
  } catch {
  
  }
}
async function fetchHeadDeductions(
  from: string,
  to: string,
  stationId: string,
): Promise<Map<string, Obj[]>> {
  const out = new Map<string, Obj[]>();
  let types = keptHeads(stationId);
  try {
   
    if (!types.length) {
      types = await getDeductionTypes(stationId);
      if (types.length) keepHeads(stationId, types);
    }
  } catch {
    return out;
  }
  for (const t of types) {
    try {
      const rows = await getDeductions({
        vlcid: stationId,
        reftype: t.code,
        from: apiDate(from),
        to: apiDate(to),
      });
      for (const r of rows) {
        if (!(r.deduction > 0)) continue;
        const id = idKey(r.farmerId);
        const list = out.get(id) ?? [];
        list.push({
          farmerid: r.farmerId,
          reftype: t.code,
          DeductionAmt: r.deduction.toFixed(2),
          HeadName: t.name,
          __src: "entry", // added by us, not sent by the bill API
        });
        out.set(id, list);
      }
    } catch {
      
    }
  }
  return out;
}


function injectDeductions(bills: Obj, rows: Map<string, Obj[]>): number {
  let n = 0;
  for (const [key, raw] of Object.entries(bills)) {
    const farmer = isObj(raw) ? raw : asObj(raw);
    if (!farmer) continue;
    if (Object.values(farmer).some((v) => isDeductionRows(v))) continue;
    const mine = rows.get(idKey(billHeading(key).id || key));
    if (!mine?.length) continue;
    bills[key] = { ...farmer, deduction: mine };
    n += 1;
  }
  return n;
}


async function withHeadDeductions(
  raw: unknown,
  from: string,
  to: string,
  stationId: string,
): Promise<unknown> {
  const bills = asObj(raw);
  if (!bills || !Object.keys(bills).length) return raw;
  const rows = await fetchHeadDeductions(from, to, stationId);
  if (!rows.size) return raw;
  const copy: Obj = { ...bills };
  return injectDeductions(copy, rows) ? copy : raw;
}

async function billInWindows(
  from: string,
  to: string,
  stationId: string,
  onProgress?: (p: BillProgress) => void,
  cancelled?: () => boolean,
): Promise<unknown> {
  const spans: Array<[string, string]> = [];
  for (let start = from; start <= to; start = addDays(start, WINDOW_DAYS)) {
    const end =
      addDays(start, WINDOW_DAYS - 1) < to
        ? addDays(start, WINDOW_DAYS - 1)
        : to;
    spans.push([start, end]);
  }
  const results: Obj[][] = spans.map(() => []);
  const missing: string[] = [];
  let next = 0;
  let done = 0;
  const worker = async (): Promise<void> => {
    while (next < spans.length && !cancelled?.()) {
      const i = next++;
      const [a, b] = spans[i] as [string, string];
      results[i] = await fetchSpan(a, b, stationId, missing);
      done += 1;
      if (onProgress && done < spans.length) {
        onProgress({ done, total: spans.length, raw: {} });
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(WINDOW_PARALLEL, spans.length) }, worker),
  );
  if (cancelled?.()) return {}; // a newer Show Record replaced this one
  const parts = results.flat();
  if (!parts.length) {
    if (missing.length)
      throw new ApiError(
        reasons.get(missing) ||
          `The server did not answer for ${dayRanges(missing).join(", ")}. Please press Show Record again.`,
        "server",
      );
    return {};
  }
  const all = mergeBills(parts, from, to);
  if (!cancelled?.()) {
    const rows = await fetchHeadDeductions(from, to, stationId);
    if (rows.size) injectDeductions(all, rows);
  }
  merged.add(all);
  if (missing.length) {
    partial.set(all, dayRanges(missing));
    partialReason.set(all, reasons.get(missing) ?? "");
  }
  return all;
}

export async function getPrintTableData(
  from: string,
  to: string,
  stationId: string,
  onProgress?: (p: BillProgress) => void,
  cancelled?: () => boolean,
): Promise<unknown> {
  winCache.clear();

  const days = dayCount(from, to);
  if (days > SINGLE_CALL_DAYS)
    return billInWindows(from, to, stationId, onProgress, cancelled);

  if (days > WINDOW_DAYS) {
    try {
      const one = await billOnce(from, to, stationId, SINGLE_PROBE_MS);
      if (hasBillData(one))
        return await withHeadDeductions(one, from, to, stationId);
    } catch (e) {
      if (
        e instanceof ApiError &&
        (e.kind === "auth" || e.kind === "cancelled")
      )
        throw e;
    }
    return billInWindows(from, to, stationId, onProgress, cancelled);
  }
  try {
    return await withHeadDeductions(
      await billOnce(from, to, stationId),
      from,
      to,
      stationId,
    );
  } catch (e) {
    if (
      !(e instanceof ApiError) ||
      !(e.kind === "timeout" || TIMEOUT.test(e.message))
    )
      throw e;
    if (from >= to) throw e; // a single day
    return billInWindows(from, to, stationId, onProgress, cancelled);
  }
}

export async function postBillFreeze(data: BillFreeze): Promise<string> {
  const attempts: SaveAttempt[] = [
    { label: "json", path: BILL_FREEZE_PATH, body: data },
  ];
  try {
    for (const body of encryptedShapes(data))
      attempts.push({ label: "payload", path: BILL_FREEZE_PATH, body });
  } catch {
   
  }
  const message = await dpuSaveAttempts("FarmerBillFreeze", attempts);
  clearRequestMemo();
  return message;
}

export interface BillShift {
  wt: string;
  fat: string;
  snf: string;
  rate: string;
  amt: string;
}
export interface BillLine {
  label: string;
  milk: string;
  total: boolean;
  m: BillShift;
  e: BillShift;
}
export interface BillPair {
  label: string;
  value: string;
}
/** One head of the Deduction Master with this farmer's amount (dynamic part of the bill). */
export interface BillHead {
  code: string;
  name: string;
  nature: "Addition" | "Deduction";
  amount: number;
  // CF loan (carry forward) - abhi band hai
  // pending?: number;
  priority?: number;
  fix?: boolean;
}
/** A head the bill API sent as a rate row (array named after the head, e.g. "commission": [{ cow, buff, mix }]). */
export interface RateHead {
  /** the array name of the reply, e.g. "commission" */
  name: string;
  cow: number;
  buff: number;
  mix: number;
}
export interface BillExtras {
  /** every head of the Deduction Master, in priority order; when set, the bill summary is built from it */
  heads?: BillHead[];
  /** head rates found inside the bill reply itself (amount is worked out later, once the head type is known) */
  rateHeads?: RateHead[];
  incentive: number;
  transport: number;
  deposit: number;
  advance: number;
  cattleFeed: number;
  
  totalDeduction?: number;
 
  net?: number;
  overRate?: number;
}
export interface FarmerBillData {
  id: string;
  name: string;
  range: string;
  lines: BillLine[];
  summary: BillPair[][];
  net: string;
 
  totals: { liters: Record<string, number>; amounts: Record<string, number> };
  extras: BillExtras;
  
  extrasFound: boolean;
  extended: boolean;
}


export const farmerLabel = (b: { id: string; name: string }): string => {
  const id = b.id.trim();
  const name = b.name.trim();
  if (!id) return name;
  if (!name) return id;
  return name.toLowerCase().startsWith(`${id.toLowerCase()} `)
    ? name
    : `${id} ${name}`;
};

const BILL_KNOWN: Record<string, string> = {
  cowmilk: "Cow",
  buffalomilk: "Buff",
  mixmilk: "Mix",
};
const BILL_ORDER = ["cowmilk", "buffalomilk", "mixmilk"];
const f2 = (x: number) => x.toFixed(2);
const billKey = (d: string) => {
  const [dd, mm, yy] = d.split("/");
  return `${yy}${(mm ?? "").padStart(2, "0")}${(dd ?? "").padStart(2, "0")}`;
};
const billDmy = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s.trim())
    ? s.trim().split("-").reverse().join("-")
    : s.trim();

function billHeading(key: string): { id: string; name: string; range: string } {
  const parts = key.split(" : ");
  const range = (parts.length > 1 ? parts[parts.length - 1] : "")
    .split(/\s+To\s+/i)
    .map(billDmy)
    .join(" To ");
  const pieces = parts
    .slice(1, -1)
    .join(" : ")
    .split(",")
    .map((s) => s.trim());
  const id = pieces[0] || (parts[0] ?? "").replace(/^farmerid:/i, "").trim();
  const name =
    pieces.length >= 3 ? pieces.slice(1, -1).filter(Boolean).join(", ") : "";
  return { id, name, range };
}

interface BillRaw {
  date: string;
  mw: number;
  mf: number;
  ms: number;
  mr: number;
  ma: number;
  ew: number;
  ef: number;
  es: number;
  er: number;
  ea: number;
}
const bv = (o: Obj, ...keys: string[]) =>
  pickValue(
    o,
    keys.map((k) => k.toLowerCase().replace(/[^a-z0-9]/g, "")),
  );
const billRaw = (o: Obj): BillRaw => ({
  date: String(bv(o, "dtdate") ?? ""),
  mw: num(bv(o, "mweight")),
  mf: num(bv(o, "mfat")),
  ms: num(bv(o, "msnf")),
  mr: num(bv(o, "mrate")),
  ma: num(bv(o, "mtotal_amount")),
  ew: num(bv(o, "eweight")),
  ef: num(bv(o, "efat")),
  es: num(bv(o, "esnf")),
  er: num(bv(o, "erate")),
  ea: num(bv(o, "etotal_amount")),
});
const billShift = (
  w: number,
  f: number,
  s: number,
  r: number,
  a: number,
): BillShift => ({
  wt: f2(w),
  fat: f2(f),
  snf: f2(s),
  rate: f2(r),
  amt: f2(a),
});
const billAvg = (
  rows: BillRaw[],
  wt: (r: BillRaw) => number,
  val: (r: BillRaw) => number,
): number => {
  const live = rows.filter((r) => wt(r) > 0);
  return live.length ? live.reduce((a, r) => a + val(r), 0) / live.length : 0;
};

const HEAD_NAME_KEYS = ["headname", "billhead", "head", "deductionname", "particular", "particulars", "refname"];
const HEAD_AMT_KEYS = ["deductionamt", "deductionamount", "amount", "amt", "commissionamt", "commissionamount", "totalamount", "value"];
const HEAD_PRI_KEYS = ["priority", "priorityno", "prior", "sequence", "seqno", "orderno"];
const HEAD_CODE_KEYS = ["refcode", "reftype", "headid", "billheadid", "headcode"];
const keyIn = (o: Obj, names: string[]): string | undefined =>
  Object.keys(o).find((k) => names.includes(normKey(k)));

const guessNature = (name: string): "Addition" | "Deduction" =>
  /commission|incentive|transport|bonus|gift/i.test(name) ? "Addition" : "Deduction";

/**
 * Head rows the bill API sends inside a farmer (the Auto array: commission, transport...
 * and the Manual array: cattle feed, advance...), with their priority when the API sends it.
 */
function scanHeadRows(value: Obj): BillHead[] {
  const out: BillHead[] = [];
  for (const [k, v] of Object.entries(value)) {
    if (!Array.isArray(v) || isMilkList(k, v)) continue;
    for (const item of v) {
      if (!isObj(item) || item.__src) continue;
      const nk = keyIn(item, HEAD_NAME_KEYS);
      const ak = keyIn(item, HEAD_AMT_KEYS);
      if (!nk || !ak) continue;
      const name = String(item[nk] ?? "").trim();
      const amount = toNum(item[ak]);
      if (!name || amount === undefined) continue;
      const pk = keyIn(item, HEAD_PRI_KEYS);
      const ck = keyIn(item, HEAD_CODE_KEYS);
      out.push({
        code: ck ? String(item[ck] ?? "").trim() : "",
        name,
        nature: guessNature(name),
        amount,
        priority: pk ? toNum(item[pk]) : undefined,
      });
    }
  }
  return out;
}

const RATE_COW = ["cow", "cowrate"];
const RATE_BUFF = ["buff", "buffrate", "buffalo"];
const RATE_MIX = ["mix", "mixrate"];
const NOT_A_HEAD = /^(farmer|milk|dtdate|date)/i;

/**
 * Rate rows the bill API sends with the head name as the ARRAY NAME and no name column, e.g.
 * "commission": [ { farmerid, cow: 2, buff: 2.1, mix: 0, shift, EffectiveDate } ].
 */
function scanRateHeads(value: Obj): RateHead[] {
  const out: RateHead[] = [];
  for (const [k, v] of Object.entries(value)) {
    if (!Array.isArray(v) || isMilkList(k, v) || NOT_A_HEAD.test(k)) continue;
    const first = v.find(isObj);
    if (!first) continue;
    if (keyIn(first, HEAD_NAME_KEYS)) continue; // rows that carry their own head name are read by scanHeadRows
    const ck = keyIn(first, RATE_COW);
    const bk = keyIn(first, RATE_BUFF);
    const mk = keyIn(first, RATE_MIX);
    if (!ck && !bk && !mk) continue;
    // latest rate row of the period wins
    const rows = v.filter(isObj) as Obj[];
    const last = rows[rows.length - 1] as Obj;
    out.push({
      name: k,
      cow: ck ? (toNum(last[ck]) ?? 0) : 0,
      buff: bk ? (toNum(last[bk]) ?? 0) : 0,
      mix: mk ? (toNum(last[mk]) ?? 0) : 0,
    });
  }
  return out;
}

function billOf(
  key: string,
  value: Obj,
  extended: boolean,
): FarmerBillData | null {
  const lines: BillLine[] = [];
  const liters: Record<string, number> = {};
  const amounts: Record<string, number> = {};

  const groups = Object.keys(value)
    .filter((k) => isMilkList(k, value[k]))
    .sort((a, b) => {
      const ia = BILL_ORDER.indexOf(a.toLowerCase());
      const ib = BILL_ORDER.indexOf(b.toLowerCase());
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });

  for (const g of groups) {
    const label =
      BILL_KNOWN[g.toLowerCase()] ??
      g.replace(/milk$/i, "").replace(/^./, (c) => c.toUpperCase());
    const rows = (value[g] as unknown[])
      .filter(isObj)
      .map(billRaw)
      .sort((a, b) => billKey(a.date).localeCompare(billKey(b.date)));
    if (!rows.length) continue;
    for (const r of rows)
      lines.push({
        label: r.date,
        milk: label,
        total: false,
        m: billShift(r.mw, r.mf, r.ms, r.mr, r.ma),
        e: billShift(r.ew, r.ef, r.es, r.er, r.ea),
      });
    const sum = (f: (r: BillRaw) => number) =>
      rows.reduce((a, r) => a + f(r), 0);
    lines.push({
      label,
      milk: "Total",
      total: true,
      m: billShift(
        sum((r) => r.mw),
        billAvg(
          rows,
          (r) => r.mw,
          (r) => r.mf,
        ),
        billAvg(
          rows,
          (r) => r.mw,
          (r) => r.ms,
        ),
        billAvg(
          rows,
          (r) => r.mw,
          (r) => r.mr,
        ),
        sum((r) => r.ma),
      ),
      e: billShift(
        sum((r) => r.ew),
        billAvg(
          rows,
          (r) => r.ew,
          (r) => r.ef,
        ),
        billAvg(
          rows,
          (r) => r.ew,
          (r) => r.es,
        ),
        billAvg(
          rows,
          (r) => r.ew,
          (r) => r.er,
        ),
        sum((r) => r.ea),
      ),
    });
    liters[label] = sum((r) => r.mw + r.ew);
    amounts[label] = sum((r) => r.ma + r.ea);
  }
  if (!lines.length) return null;

  const found = scanExtras(value);
  const extras: BillExtras = {
    incentive: found.incentive ?? 0,
    transport: found.transport ?? 0,
    deposit: found.deposit ?? 0,
    advance: found.advance ?? 0,
    cattleFeed: found.cattleFeed ?? 0,
    ...(found.totalDeduction !== undefined
      ? { totalDeduction: found.totalDeduction }
      : {}),
    ...(found.net !== undefined ? { net: found.net } : {}),
    ...(found.overRate !== undefined ? { overRate: found.overRate } : {}),
  };
  const headRows = scanHeadRows(value);
  if (headRows.length) extras.heads = headRows;
  const rateHeads = scanRateHeads(value);
  if (rateHeads.length) extras.rateHeads = rateHeads;
  const extrasFound =
    found.incentive !== undefined ||
    found.transport !== undefined ||
    found.deposit !== undefined;

  const h = billHeading(key);
  const bill: FarmerBillData = {
    id: h.id,
    name: h.name || scanName(value),
    range: h.range,
    lines,
    summary: [],
    net: "0.00",
    totals: { liters, amounts },
    extras,
    extrasFound,
    extended,
  };
  return withSummary(bill);
}


function scanName(value: Obj): string {
  const NAMES = ["farmername", "membername", "fname", "name"];
  const look = (o: Obj): string => {
    for (const w of NAMES) {
      const k = Object.keys(o).find(
        (x) => x.toLowerCase().replace(/[^a-z0-9]/g, "") === w,
      );
      const v = k === undefined ? undefined : o[k];
      if (typeof v === "string" && v.trim() && !/^[\d\s.,-]+$/.test(v.trim()))
        return v.trim();
    }
    return "";
  };
  const top = look(value);
  if (top) return top;
  for (const [k, v] of Object.entries(value)) {
    if (isMilkList(k, v) && Array.isArray(v) && isObj(v[0])) {
      const n = look(v[0]);
      if (n) return n;
    }
  }
  return "";
}


function withSummary(bill: FarmerBillData): FarmerBillData {
  const { liters, amounts } = bill.totals;
  const e = bill.extras;
  const L = (k: string) => liters[k] ?? 0;
  const A = (k: string) => amounts[k] ?? 0;
  const totalLiter = Object.values(liters).reduce((a, b) => a + b, 0);
  const totalAmount = Object.values(amounts).reduce((a, b) => a + b, 0);
  const totalDeduction =
    e.totalDeduction ?? e.deposit + e.advance + e.cattleFeed;
  // old bill: Net Payment = Total Amount + Incentive + Transport - Total Deduction
  const netValue =
    e.net ?? totalAmount + e.incentive + e.transport - totalDeduction;
  const net = f2(netValue);
  const p = (label: string, v: number | string): BillPair => ({
    label,
    value: typeof v === "number" ? f2(v) : v,
  });

  if (e.heads?.length) {
    // dynamic bill: every Deduction Master head (Addition adds to the net, Deduction is cut from it)
    const add = e.heads
      .filter((h) => h.nature === "Addition")
      .reduce((a, h) => a + h.amount, 0);
    const ded = e.heads
      .filter((h) => h.nature === "Deduction")
      .reduce((a, h) => a + h.amount, 0);
    const dynNet = f2(totalAmount + add - ded);
    const rows: BillPair[][] = [
      [
        p("Cow Liter", L("Cow")),
        p("Buff Liter", L("Buff")),
        p("Mix Liter", L("Mix")),
        p("Cow Amt", A("Cow")),
      ],
      [
        p("Buff Amount", A("Buff")),
        p("Mix Amount", A("Mix")),
        p("Total Liter", totalLiter),
        p("Total Amount", totalAmount),
      ],
    ];
    // Totals above always use every head. The head rows below are shown only when the backend
    // permits the full list (extended bill menu); otherwise only heads that have an amount appear.
    const shown = bill.extended
      ? e.heads
      : e.heads.filter((h) => h.amount !== 0);
    const cells = [
      ...shown.map((h) => p(h.name, h.amount)),
      p("Total Deduction", ded),
    ];
    for (let i = 0; i < cells.length; i += 4) rows.push(cells.slice(i, i + 4));
    rows.push([p("Net Payment", dynNet)]);
    return { ...bill, summary: rows, net: dynNet };
  }

  const summary: BillPair[][] = [
    [
      p("Cow Liter", L("Cow")),
      p("Buff Liter", L("Buff")),
      p("Mix Liter", L("Mix")),
      p("Cow Amt", A("Cow")),
    ],
    [
      p("Buff Amount", A("Buff")),
      p("Mix Amount", A("Mix")),
      p("Total Liter", totalLiter),
      p("Total Amount", totalAmount),
    ],
  ];

  if (bill.extended || e.cattleFeed > 0 || e.advance > 0) {
    summary.push(
      [
        p("Current Advance", e.advance),
        p("Over Rate", e.overRate ?? A("Mix")),
        p("Milk Deposit", e.deposit),
        p("Cattle Feed", e.cattleFeed),
      ],
      [
        p("Incentive", e.incentive),
        p("Transport", e.transport),
        p("Total Deduction", totalDeduction),
        p("Net Payment", net),
      ],
    );
  } else {
    // Milk Deposit is shown on every bill; Net Payment gets its own full-width row
    summary.push(
      [
        p("Incentive", e.incentive),
        p("Transport", e.transport),
        p("Milk Deposit", e.deposit),
        p("Total Deduction", totalDeduction),
      ],
      [p("Net Payment", net)],
    );
  }
  return { ...bill, summary, net };
}

/** Adds figures that arrived later (e.g. from the payment summary) and builds the summary again. */
export function applyExtras(
  bill: FarmerBillData,
  patch: Partial<BillExtras>,
): FarmerBillData {
  return withSummary({
    ...bill,
    extras: { ...bill.extras, ...patch },
    extrasFound: true,
  });
}

const r2n = (n: number) => Math.round(n * 100) / 100;


export function fillMissingExtras(
  bill: FarmerBillData,
  patch: Partial<BillExtras> | undefined,
): FarmerBillData {
  if (!patch) return bill;
  const e = bill.extras;
  const next: BillExtras = { ...e };
  let dNet = 0;
  let dDed = 0;
  const take = (k: "incentive" | "transport") => {
    const v = patch[k];
    if (!(e[k] > 0) && v !== undefined && v > 0) {
      next[k] = r2n(v);
      dNet += next[k];
    }
  };
  const takeDed = (k: "deposit" | "advance" | "cattleFeed") => {
    const v = patch[k];
    if (!(e[k] > 0) && v !== undefined && v > 0) {
      next[k] = r2n(v);
      dDed += next[k];
      dNet -= next[k];
    }
  };
  take("incentive");
  take("transport");
  takeDed("deposit");
  takeDed("advance");
  takeDed("cattleFeed");
  if (!dNet && !dDed) return bill;
  if (next.totalDeduction !== undefined)
    next.totalDeduction = r2n(next.totalDeduction + dDed);
  if (next.net !== undefined) next.net = r2n(next.net + dNet);
  return withSummary({ ...bill, extras: next, extrasFound: true });
}

/** Old bill fields a head can fill when the head itself has no figure yet (payment summary etc.). */
const LEGACY_HEADS: Array<[RegExp, "incentive" | "transport" | "deposit" | "advance" | "cattleFeed"]> = [
  [/commission|incentive/i, "incentive"],
  [/transport/i, "transport"],
  [/deposit|member\s*due/i, "deposit"],
  [/advance/i, "advance"],
  [/cattle\s*feed/i, "cattleFeed"],
];

interface HeadAmounts {
  master: DeductionHead[];
  /** farmer key -> head code -> amount */
  amounts: Map<string, Map<string, number>>;
}

/**
 * Amount of every Deduction Master head for every farmer of the bill:
 *  - Variable heads: Deduction Entry rows (billDeductionDetailsMA, reftype = head code)
 *  - Standard and Fix heads: rate (FarmerMasterCN, code = head code) x liters of each milk type
 *  - Percentage heads: rate % of the milk amount of each milk type
 *  - On Bill Wise heads: the saved amount once per bill (Cow + Buff + Mix)
 */
export async function getHeadAmounts(
  bills: FarmerBillData[],
  from: string,
  to: string,
  stationId: string,
): Promise<HeadAmounts> {
  const master = await headsInPriorityOrder();
  const amounts = new Map<string, Map<string, number>>();
  const byFarmer = new Map(bills.map((b) => [idKey(b.id), b]));
  const put = (farmer: string, code: string, v: number) => {
    if (!(v > 0)) return;
    const m = amounts.get(farmer) ?? new Map<string, number>();
    m.set(code, r2n((m.get(code) ?? 0) + v));
    amounts.set(farmer, m);
  };
  const rate = (v: string) => {
    const n = Number(String(v).replace(/,/g, "").trim());
    return Number.isFinite(n) ? n : 0;
  };
  await Promise.all(
    master.map(async (h) => {
      try {
        if (h.type === "Variable") {
          const rows = await getDeductions({
            vlcid: stationId,
            reftype: h.code,
            from: apiDate(from),
            to: apiDate(to),
          });
          for (const r of rows) put(idKey(r.farmerId), h.code, r.deduction);
          return;
        }
        let saved: Awaited<ReturnType<typeof getStandardRates>>["saved"] = [];
        for (const date of [to, from]) {
          try {
            const d = await getStandardRates(stationId, date, h.code);
            if (d.saved.length) {
              saved = d.saved;
              break;
            }
          } catch {
            /* try the other date */
          }
        }
        for (const r of saved) {
          const key = idKey(r.farmerId);
          const bill = byFarmer.get(key);
          if (!bill) continue;
          const { liters: L, amounts: A } = bill.totals;
          const v =
            h.type === "Percentage"
              ? (rate(r.cow) * (A.Cow ?? 0) +
                  rate(r.buff) * (A.Buff ?? 0) +
                  rate(r.mix) * (A.Mix ?? 0)) /
                100
              : h.type === "On Bill Wise"
                ? // one amount for the whole bill (not per liter)
                  rate(r.cow) + rate(r.buff) + rate(r.mix)
                : // Standard and Fix: rate x liters of each milk type
                  rate(r.cow) * (L.Cow ?? 0) +
                  rate(r.buff) * (L.Buff ?? 0) +
                  rate(r.mix) * (L.Mix ?? 0);
          put(key, h.code, v);
        }
      } catch {
        /* one head failing must not hide the others */
      }
    }),
  );
  return { master, amounts };
}

/** Puts every Deduction Master head on the bill (0.00 when the farmer has none) and builds the summary again. */
export function applyHeads(
  bill: FarmerBillData,
  master: DeductionHead[],
  mine: Map<string, number> | undefined,
): FarmerBillData {
  if (!master.length) return bill;
  const heads: BillHead[] = master.map((h) => {
    let amount = mine?.get(h.code) ?? 0;
    if (!(amount > 0)) {
      const legacy = LEGACY_HEADS.find(([re]) => re.test(h.name))?.[1];
      if (legacy) amount = bill.extras[legacy] ?? 0;
    }
    return { code: h.code, name: h.name, nature: h.nature, amount: r2n(amount) };
  });
  return withSummary({
    ...bill,
    extras: { ...bill.extras, heads },
    extrasFound: true,
  });
}

/** Deduction Master heads in saved priority order (BillHead + GetDeductionPriorities; BillHead alone has no priority). */
async function headsInPriorityOrder(): Promise<DeductionHead[]> {
  try {
    return await getPriorityList();
  } catch {
    return listHeads();
  }
}

const normHead = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const PRI_LAST = 1_000_000;

/**
 * The bill API sent the head rows (Auto + Manual arrays): show every head of the Deduction Master,
 * the amounts from the reply, in priority order (Priority 1 first). Heads the farmer has none of show 0.00.
 */
export function orderHeads(
  bill: FarmerBillData,
  master: DeductionHead[],
): FarmerBillData {
  const byCode = new Map(master.map((h) => [h.code, h]));
  const byName = new Map(master.map((h) => [normHead(h.name), h]));
  const acc = new Map<string, BillHead & { rank: number }>();
  // master is already in priority order: its position is the priority (1 = first)
  const pos = new Map(master.map((h, i) => [h.code, i + 1]));
  const rank = (p: number | undefined) => (p && p > 0 ? p : PRI_LAST);
  for (const r of bill.extras.heads ?? []) {
    const m =
      (r.code ? byCode.get(r.code) : undefined) ?? byName.get(normHead(r.name));
    const key = m?.code ?? (r.code || normHead(r.name));
    const have = acc.get(key);
    if (have) {
      have.amount = r2n(have.amount + r.amount);
      continue;
    }
    acc.set(key, {
      code: key,
      name: m?.name ?? r.name,
      nature: m?.nature ?? r.nature,
      amount: r2n(r.amount),
      priority: r.priority ?? (m ? pos.get(m.code) : undefined),
      rank: rank(r.priority ?? (m ? pos.get(m.code) : undefined)),
    });
  }
  for (const m of master)
    if (!acc.has(m.code))
      acc.set(m.code, {
        code: m.code,
        name: m.name,
        nature: m.nature,
        amount: 0,
        priority: pos.get(m.code),
        rank: rank(pos.get(m.code)),
      });
  const heads: BillHead[] = [...acc.values()]
    .sort((a, b) => a.rank - b.rank)
    .map(({ rank: _r, ...h }) => h);
  return withSummary({
    ...bill,
    extras: { ...bill.extras, heads },
    extrasFound: true,
  });
}

/** Amount of every head whose rates came inside the bill reply (head name = array name), by head code. */
function replyRateAmounts(
  bill: FarmerBillData,
  master: DeductionHead[],
): Map<string, number> {
  const out = new Map<string, number>();
  const byName = new Map(master.map((h) => [normHead(h.name), h]));
  const { liters: L, amounts: A } = bill.totals;
  for (const r of bill.extras.rateHeads ?? []) {
    const m = byName.get(normHead(r.name));
    if (!m) continue; // not a Deduction Master head: nothing to put on the bill
    const v =
      m.type === "Percentage"
        ? (r.cow * (A.Cow ?? 0) + r.buff * (A.Buff ?? 0) + r.mix * (A.Mix ?? 0)) / 100
        : m.type === "On Bill Wise"
          ? r.cow + r.buff + r.mix
          : r.cow * (L.Cow ?? 0) + r.buff * (L.Buff ?? 0) + r.mix * (L.Mix ?? 0);
    out.set(m.code, r2n(v));
  }
  return out;
}

export async function completeBills(
  bills: FarmerBillData[],
  from: string,
  to: string,
  stationId: string,
): Promise<FarmerBillData[]> {
  if (!bills.length) return bills;

  // new bill API: the head rows (Auto + Manual) come inside every farmer -> only the order/nature is needed
  if (bills.some((b) => b.extras.heads?.length)) {
    const master = await headsInPriorityOrder().catch(() => [] as DeductionHead[]);
    return bills.map((b) => orderHeads(b, master));
  }

  // old bill API: the heads are fetched one by one
  const [summary, dyn] = await Promise.all([
    getExtrasFromSummary(from, to, stationId).catch(
      () => new Map<string, Partial<BillExtras>>(),
    ),
    getHeadAmounts(bills, from, to, stationId).catch(() => null),
  ]);
  return bills.map((b) => {
    const k = idKey(b.id);
    const base = fillMissingExtras(b, summary.get(k));
    if (!dyn) return base; // Deduction Master not readable: keep the old fixed layout
    // heads the bill reply itself carries win over the figures built from the other APIs
    const mine = new Map(dyn.amounts.get(k) ?? []);
    for (const [code, amount] of replyRateAmounts(b, dyn.master)) mine.set(code, amount);
    return applyHeads(base, dyn.master, mine);
  });
}

const toNum = (v: unknown): number | undefined => {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v !== "string" || !v.trim()) return undefined;
  const n = Number(v.replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : undefined;
};
const NAME_FIELDS = [
  "billhead",
  "headname",
  "head",
  "deductionname",
  "deductiontype",
  "particular",
  "particulars",
  "description",
  "name",
  "type",
];
const AMOUNT_FIELDS = [
  "amount",
  "amt",
  "value",
  "total",
  "totalamount",
 
  "deductionamt",
  "deductionamount",
];

function flatten(o: Obj, out: Map<string, number>, depth = 0): void {
  if (depth > 3) return;
  for (const [k, v] of Object.entries(o)) {
    const nk = k.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (Array.isArray(v)) {
      if (/milk$/.test(nk) || looksLikeMilkRows(v)) continue;
      for (const item of v) {
        if (!isObj(item)) continue;
        const keys = Object.keys(item);
        const nameKey = NAME_FIELDS.map((n) =>
          keys.find((x) => x.toLowerCase().replace(/[^a-z0-9]/g, "") === n),
        ).find((x) => x && typeof item[x] === "string");
        const amountKey = AMOUNT_FIELDS.map((n) =>
          keys.find((x) => x.toLowerCase().replace(/[^a-z0-9]/g, "") === n),
        ).find((x) => x && toNum(item[x]) !== undefined);
        if (nameKey && amountKey) {
          const hk = String(item[nameKey])
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");
          if (hk && !out.has(hk)) out.set(hk, toNum(item[amountKey]) as number);
        }
        flatten(item, out, depth + 1);
      }
      continue;
    }
    if (isObj(v)) {
      flatten(v, out, depth + 1);
      continue;
    }
    const n = toNum(v);
    if (n !== undefined && !out.has(nk)) out.set(nk, n);
  }
}

const firstOf = (
  m: Map<string, number>,
  names: string[],
): number | undefined => {
  for (const n of names) {
    const v = m.get(n);
    if (v !== undefined) return v;
  }
  return undefined;
};
const sumOf = (m: Map<string, number>, names: string[]): number | undefined => {
  const vals = names
    .map((n) => m.get(n))
    .filter((x): x is number => x !== undefined);
  return vals.length ? vals.reduce((a, b) => a + b, 0) : undefined;
};

const sumLike = (
  m: Map<string, number>,
  match: (key: string) => boolean,
): number | undefined => {
  let found = false;
  let total = 0;
  for (const [k, v] of m) {
    if (!match(k)) continue;
    found = true;
    total += v;
  }
  return found ? total : undefined;
};

function scanExtras(value: Obj): Partial<BillExtras> {
  const m = new Map<string, number>();
  flatten(value, m);
  const out: Partial<BillExtras> = {};
  const set = <K extends keyof BillExtras>(k: K, v: number | undefined) => {
    if (v !== undefined) out[k] = v as BillExtras[K];
  };
  set(
    "incentive",
    firstOf(m, [
      "incentive",
      "totalincentive",
      "incentiveamount",
      "incentiveamt",
      "commission",
      "totalcommission",
      "comm",
      "totalcomm",
    ]) ?? sumOf(m, ["cowcomm", "buffcomm", "buffalocomm", "mixcomm"]),
  );
  set(
    "transport",
    firstOf(m, [
      "transport",
      "totaltransport",
      "transportamount",
      "transportamt",
    ]) ?? sumOf(m, ["cowtrans", "bufftrans", "buffalotrans", "mixtrans"]),
  );
  set(
    "deposit",
    firstOf(m, [
      "milkdeposit",
      "deposit",
      "totaldeposit",
      "milkdepositamount",
    ]) ??
      sumOf(m, ["cowdeposit", "buffdeposit", "buffalodeposit", "mixdeposit"]),
  );
  
  set(
    "advance",
    firstOf(m, ["currentadvance", "advance", "advanceamount"]) ??
      sumLike(m, (k) => k.includes("advance")),
  );
  set(
    "cattleFeed",
    firstOf(m, ["cattlefeed", "cattlefeedamount", "cattlefeedamt"]) ??
      sumLike(m, (k) => k.includes("cattlefeed")),
  );
  set("overRate", firstOf(m, ["overrate", "overrateamount"]));
  set(
    "totalDeduction",
    firstOf(m, ["totaldeduction", "totaldeductions", "deductionamount"]),
  );
  set(
    "net",
    firstOf(m, ["netpayment", "netpayable", "netamount", "payableamount"]),
  );
  return out;
}


export async function getExtrasFromSummary(
  from: string,
  to: string,
  stationId: string,
): Promise<Map<string, Partial<BillExtras>>> {
  const out = new Map<string, Partial<BillExtras>>();
  try {
    const rows = await getCashSummary({
      type: "farmer",
      fromdate: from,
      todate: to,
      stationid: stationId,
    });
    for (const r of rows) {
      const m = new Map<string, number>();
      for (const [k, v] of Object.entries(r)) {
        const n = toNum(v);
        if (n !== undefined)
          m.set(k.toLowerCase().replace(/[^a-z0-9]/g, ""), n);
      }
      const idRaw = ["farmerid", "codeno", "farmercode"]
        .map(
          (k) =>
            r[
              Object.keys(r).find(
                (x) => x.toLowerCase().replace(/[^a-z0-9]/g, "") === k,
              ) ?? ""
            ],
        )
        .find((v) => v !== undefined && v !== null && String(v).trim() !== "");
      if (idRaw === undefined) continue;
      const part: Partial<BillExtras> = {};
      const inc =
        sumOf(m, ["cowcomm", "buffcomm"]) ?? firstOf(m, ["incentive"]);
      const tr =
        sumOf(m, ["cowtrans", "bufftrans"]) ?? firstOf(m, ["transport"]);
      const dep =
        sumOf(m, ["cowdeposit", "buffdeposit"]) ?? firstOf(m, ["milkdeposit"]);
      if (inc !== undefined) part.incentive = inc;
      if (tr !== undefined) part.transport = tr;
      if (dep !== undefined) part.deposit = dep;
      const adv = firstOf(m, ["advance"]);
      const cf = firstOf(m, ["cattlefeed"]);
      if (adv !== undefined) part.advance = adv;
      if (cf !== undefined) part.cattleFeed = cf;
      out.set(idKey(String(idRaw)), part);
    }
  } catch {
    
  }
  return out;
}


export const idKey = (id: string): string => {
  const t = id.trim();
  return /^\d+$/.test(t) ? String(Number(t)) : t.toLowerCase();
};

export function parseFarmerBills(
  data: unknown,
  extended = false,
): FarmerBillData[] {
  let json = data;
  if (typeof json === "string") {
    try {
      json = JSON.parse(json);
    } catch {
      return [];
    }
  }
  if (!isObj(json)) return [];
  const billsOf = (o: Obj): FarmerBillData[] => {
    const list: FarmerBillData[] = [];
    for (const [key, raw] of Object.entries(o)) {
      const value = isObj(raw) ? raw : asObj(raw);
      if (!value) continue;
      const bill = billOf(key, value, extended);
      if (bill) list.push(bill);
    }
    return list;
  };
  const out = billsOf(json);
  if (out.length) return out;
  
  for (const raw of Object.values(json)) {
    const inner = isObj(raw) ? raw : asObj(raw);
    if (inner) out.push(...billsOf(inner));
  }
  return out;
}

export interface BillExportRow {
  farmer: string;
  date: string;
  milk: string;
  m: BillShift | null;
  e: BillShift | null;
  net?: string;
}

export function billExportRows(
  bills: FarmerBillData[],
  repeatName = false,
): BillExportRow[] {
  const out: BillExportRow[] = [];
  for (const b of bills) {
    let first = true;
    const who = () => {
      const v = repeatName || first ? farmerLabel(b) : "";
      first = false;
      return v;
    };
    for (const l of b.lines)
      out.push({ farmer: who(), date: l.label, milk: l.milk, m: l.m, e: l.e });
    out.push({
      farmer: who(),
      date: "Net Payment",
      milk: "",
      m: null,
      e: null,
      net: b.net,
    });
  }
  return out;
}