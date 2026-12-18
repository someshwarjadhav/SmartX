import { clearRequestMemo } from "../http/client";
import { getSession } from "../session";
import { dpuGet } from "../http/dpu";
import { ApiError, EmptyReplyError } from "../http/errors";
import { apiDate } from "../utils/date";
import { isObj, type Obj } from "../utils/loose";
import { listHeads, type DeductionHead } from "../master/deductionMaster.api";
import { getPriorityList } from "./deductionPriority.api";
import {
  parseFarmerBills,
  type BillHead,
  type BillPair,
  type FarmerBillData,
} from "./farmerBill.api";

export const FARMER_BILL_TRIAL_PATH = "/Login/MilkBillProcessMATrial";

export interface TrialProgress {
  done: number;
  total: number;
  raw: unknown;
}


interface RateRow {
  code: string;
  name: string;
  cow: number;
  buff: number;
  mix: number;
  priority?: number;
}



const NO_RECORD = /no\s*(record|data)|not\s*found/i;
const SERVER_FILE_ERROR = /access to the path|is denied|permission/i;
const TIMEOUT = /time\s*out|timed out|timeout/i;

const normKey = (k: string): string => k.toLowerCase().replace(/[^a-z0-9]/g, "");
const keyIn = (o: Obj, names: string[]): string | undefined =>
  Object.keys(o).find((k) => names.includes(normKey(k)));
const r2n = (n: number): number => Math.round(n * 100) / 100;
const f2 = (x: number): string => x.toFixed(2);
const PRI_LAST = 1_000_000;

const toNum = (v: unknown): number | undefined => {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v !== "string" || !v.trim()) return undefined;
  const n = Number(v.replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : undefined;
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

const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayCount = (from: string, to: string): number =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  ) + 1;
const dmyShort = (iso: string): string => iso.split("-").reverse().join("-");
const localToday = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const HEAD_NAME_KEYS = [
  "headname",
  "billhead",
  "head",
  "deductionname",
  "particular",
  "particulars",
  "refname",
];
const HEAD_AMT_KEYS = [
  "deductionamt",
  "deductionamount",
  "amount",
  "amt",
  "commissionamt",
  "commissionamount",
  "totalamount",
  "value",
];
const HEAD_PRI_KEYS = ["priority", "priorityno", "prior", "sequence", "seqno", "orderno"];
const HEAD_CODE_KEYS = ["refcode", "reftype", "headid", "billheadid", "headcode", "code"];
const RATE_COW = ["cow", "cowrate"];
const RATE_BUFF = ["buff", "buffrate", "buffalo"];
const RATE_MIX = ["mix", "mixrate"];

const guessNature = (name: string): "Addition" | "Deduction" =>
  /commission|incentive|transport|bonus|gift/i.test(name)
    ? "Addition"
    : "Deduction";
const normHead = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function looksLikeMilkRows(v: unknown): boolean {
  if (!Array.isArray(v)) return false;
  const first = v.find(isObj);
  if (!first) return false;
  const keys = Object.keys(first).map(normKey);
  return (
    keys.includes("dtdate") &&
    (keys.includes("mweight") || keys.includes("eweight"))
  );
}
const isMilkList = (key: string, v: unknown): boolean =>
  Array.isArray(v) && (/milk$/i.test(key) || looksLikeMilkRows(v));

function keyParts(key: string): { id: string; name: string } {
  const parts = key.split(" : ");
  const pieces = parts
    .slice(1, -1)
    .join(" : ")
    .split(",")
    .map((s) => s.trim());
  const id = pieces[0] || (parts[0] ?? "").replace(/^farmerid:/i, "").trim();
  const second = pieces.length >= 2 ? pieces.slice(1).filter(Boolean).join(", ") : "";
  return { id, name: /^[\d\s.,-]*$/.test(second) ? "" : second };
}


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


const trialQuery = (from: string, to: string, stationId: string): string =>
  `id=0&fromdate=${encodeURIComponent(apiDate(from))}&todate=${encodeURIComponent(apiDate(to))}&stationid=${encodeURIComponent(stationId)}`;

async function trialOnce(
  from: string,
  to: string,
  stationId: string,
  timeoutMs?: number,
): Promise<unknown> {
  const qs = trialQuery(from, to, stationId);
  clearRequestMemo();
  try {
    return checkReply(
      await dpuGet(`${FARMER_BILL_TRIAL_PATH}?${qs}`, 0, timeoutMs, true),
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

const WINDOW_DAYS = 5;
const SINGLE_CALL_DAYS = 15;
const SINGLE_PROBE_MS = 45_000;
const WINDOW_PARALLEL = 5;
const WINDOW_TIMEOUT_MS = 60_000;
const CACHE_MS = 10 * 60_000;

const winCache = new Map<string, { at: number; got: Obj[] }>();
const cacheKey = (stationId: string, start: string, end: string): string =>
  `${getSession()?.scope ?? ""}|trial|${stationId}|${start}|${end}`;
function fromCache(stationId: string, start: string, end: string): Obj[] | null {
  const hit = winCache.get(cacheKey(stationId, start, end));
  return hit && Date.now() - hit.at < CACHE_MS ? hit.got : null;
}
function toCache(stationId: string, start: string, end: string, got: Obj[]) {
  if (end >= addDays(localToday(), -1)) return; 
  if (winCache.size > 200) winCache.clear();
  winCache.set(cacheKey(stationId, start, end), { at: Date.now(), got });
}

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
    const got = asObj(await trialOnce(start, end, stationId, WINDOW_TIMEOUT_MS));
    return got && Object.keys(got).length ? [got] : [];
  } catch (e) {
    if (e instanceof ApiError && (e.kind === "auth" || e.kind === "cancelled"))
      throw e;
    if (start >= end) {
      try {
        const got = asObj(
          await trialOnce(start, end, stationId, WINDOW_TIMEOUT_MS),
        );
        return got && Object.keys(got).length ? [got] : [];
      } catch {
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


function dayRanges(days: string[]): string[] {
  const sorted = [...new Set(days)].sort();
  const out: string[] = [];
  let from = "";
  let prev = "";
  const close = () =>
    out.push(
      from === prev ? dmyShort(from) : `${dmyShort(from)} To ${dmyShort(prev)}`,
    );
  for (const d of sorted) {
    if (from && addDays(prev, 1) === d) {
      prev = d;
      continue;
    }
    if (from) close();
    from = d;
    prev = d;
  }
  if (from) close();
  return out;
}

const partial = new WeakMap<object, string[]>();


export const missingTrialRanges = (raw: unknown): string[] =>
  typeof raw === "object" && raw !== null ? (partial.get(raw) ?? []) : [];


function mergeTrial(parts: Obj[], from: string, to: string): Obj {
  const out: Obj = {};
  const idx = new Map<string, string>();
  const dmy = (d: string) => d.split("-").reverse().join("-");
  for (const part of parts) {
    for (const [key, val] of Object.entries(part)) {
      if (!isObj(val)) continue;
      const id = keyParts(key).id || key;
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
        if (!Array.isArray(v)) {
          if (!(f in into)) into[f] = v;
          continue;
        }
        const old = Array.isArray(into[f]) ? (into[f] as unknown[]) : [];
        if (isMilkList(f, v)) {
          into[f] = [...old, ...v];
          continue;
        }
        const seen = new Set(old.map((r) => JSON.stringify(r)));
        const next = [...old];
        for (const r of v) {
          const s = JSON.stringify(r);
          if (seen.has(s)) continue;
          seen.add(s);
          next.push(r);
        }
        into[f] = next;
      }
    }
  }
  return out;
}

async function trialInWindows(
  from: string,
  to: string,
  stationId: string,
  onProgress?: (p: TrialProgress) => void,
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
      if (onProgress && done < spans.length)
        onProgress({ done, total: spans.length, raw: {} });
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
        `The server did not answer for ${dayRanges(missing).join(", ")}. Please press Show Record again.`,
        "server",
      );
    return {};
  }
  const all = mergeTrial(parts, from, to);
  if (missing.length) partial.set(all, dayRanges(missing));
  return all;
}

export async function getTrialBillData(
  from: string,
  to: string,
  stationId: string,
  onProgress?: (p: TrialProgress) => void,
  cancelled?: () => boolean,
): Promise<unknown> {
  winCache.clear();
  const days = dayCount(from, to);
  if (days > SINGLE_CALL_DAYS)
    return trialInWindows(from, to, stationId, onProgress, cancelled);

  if (days > WINDOW_DAYS) {
    try {
      const one = await trialOnce(from, to, stationId, SINGLE_PROBE_MS);
      const o = asObj(one);
      if (o && Object.values(o).some((v) => isObj(v))) return one;
    } catch (e) {
      if (e instanceof ApiError && (e.kind === "auth" || e.kind === "cancelled"))
        throw e;
    }
    return trialInWindows(from, to, stationId, onProgress, cancelled);
  }
  try {
    return await trialOnce(from, to, stationId);
  } catch (e) {
    if (!(e instanceof ApiError) || !(e.kind === "timeout" || TIMEOUT.test(e.message)))
      throw e;
    if (from >= to) throw e; // a single day
    return trialInWindows(from, to, stationId, onProgress, cancelled);
  }
}


function scanRateRows(value: Obj): RateRow[] {
  const out: RateRow[] = [];
  const seen = new Set<string>();
  for (const [k, v] of Object.entries(value)) {
    if (!Array.isArray(v) || isMilkList(k, v)) continue;
    for (const item of v) {
      if (!isObj(item)) continue;
      const nk = keyIn(item, HEAD_NAME_KEYS);
      if (!nk || keyIn(item, HEAD_AMT_KEYS)) continue;
      const ck = keyIn(item, RATE_COW);
      const bk = keyIn(item, RATE_BUFF);
      const mk = keyIn(item, RATE_MIX);
      if (!ck && !bk && !mk) continue;
      const name = String(item[nk] ?? "").trim();
      if (!name) continue;
      const cd = keyIn(item, HEAD_CODE_KEYS);
      const code = cd ? String(item[cd] ?? "").trim() : "";
      const dedupe = `${code}|${normHead(name)}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const pk = keyIn(item, HEAD_PRI_KEYS);
      out.push({
        code,
        name,
        cow: ck ? (toNum(item[ck]) ?? 0) : 0,
        buff: bk ? (toNum(item[bk]) ?? 0) : 0,
        mix: mk ? (toNum(item[mk]) ?? 0) : 0,
        priority: pk ? toNum(item[pk]) : undefined,
      });
    }
  }
  return out;
}


function scanAmountRows(value: Obj): BillHead[] {
  const out: BillHead[] = [];
  for (const [k, v] of Object.entries(value)) {
    if (!Array.isArray(v) || isMilkList(k, v)) continue;
    for (const item of v) {
      if (!isObj(item)) continue;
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


async function masterHeads(): Promise<DeductionHead[]> {
  try {
    return await getPriorityList();
  } catch {
    try {
      return await listHeads();
    } catch {
      return [];
    }
  }
}


function trialSummary(
  bill: FarmerBillData,
  heads: BillHead[],
): { summary: BillPair[][]; net: string } {
  const { liters, amounts } = bill.totals;
  const L = (k: string) => liters[k] ?? 0;
  const A = (k: string) => amounts[k] ?? 0;
  const totalLiter = Object.values(liters).reduce((a, b) => a + b, 0);
  const totalAmount = Object.values(amounts).reduce((a, b) => a + b, 0);
  const add = heads
    .filter((h) => h.nature === "Addition")
    .reduce((a, h) => a + h.amount, 0);
  const ded = heads
    .filter((h) => h.nature === "Deduction")
    .reduce((a, h) => a + h.amount, 0);
  const net = f2(totalAmount + add - ded);
  const p = (label: string, v: number | string): BillPair => ({
    label,
    value: typeof v === "number" ? f2(v) : v,
  });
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
  const cells = [
    ...heads.map((h) => p(h.name, h.amount)),
    // no deduction came from the API -> no Total Deduction either
    ...(heads.some((h) => h.nature === "Deduction")
      ? [p("Total Deduction", ded)]
      : []),
  ];
  for (let i = 0; i < cells.length; i += 4) rows.push(cells.slice(i, i + 4));
  rows.push([p("Net Payment", net)]);
  return { summary: rows, net };
}


export async function buildTrialBills(
  raw: unknown,
  extended = false,
): Promise<FarmerBillData[]> {
  const json = asObj(raw);
  if (!json) return [];
  const entries: Array<{ bill: FarmerBillData; value: Obj; key: string }> = [];
  for (const [key, v] of Object.entries(json)) {
    const value = asObj(v);
    if (!value) continue;
    const bill = parseFarmerBills({ [key]: value }, extended)[0];
    if (bill) entries.push({ bill, value, key });
  }
  if (!entries.length) return [];

  const master = await masterHeads();
  const byCode = new Map(master.map((h) => [h.code, h]));
  const byName = new Map(master.map((h) => [normHead(h.name), h]));
  const find = (code: string, name: string) =>
    (code ? byCode.get(code) : undefined) ?? byName.get(normHead(name));

  return entries.map(({ bill, value, key }) => {
    const { liters: L, amounts: A } = bill.totals;
    const picked: Array<BillHead & { rank: number }> = [];
    // every head the API sent is shown (0.00 when the rate / amount is 0)
    const push = (h: BillHead) => {
      picked.push({
        ...h,
        amount: r2n(h.amount),
        rank: h.priority && h.priority > 0 ? h.priority : PRI_LAST,
      });
    };
    for (const r of scanAmountRows(value)) {
      const m = find(r.code, r.name);
      push({ ...r, nature: m?.nature ?? r.nature });
    }
    for (const r of scanRateRows(value)) {
      const m = find(r.code, r.name);
      const amount =
        m?.type === "Percentage"
          ? (r.cow * (A.Cow ?? 0) + r.buff * (A.Buff ?? 0) + r.mix * (A.Mix ?? 0)) /
            100
          : m?.type === "On Bill Wise"
            ? r.cow + r.buff + r.mix
            : r.cow * (L.Cow ?? 0) + r.buff * (L.Buff ?? 0) + r.mix * (L.Mix ?? 0);
      push({
        code: r.code,
        name: r.name,
        nature: m?.nature ?? guessNature(r.name),
        amount,
        priority: r.priority,
      });
    }
    const heads: BillHead[] = picked
      .sort((a, b) => a.rank - b.rank)
      .map(({ rank: _rank, ...h }) => h);
    const { summary, net } = trialSummary(bill, heads);
    return {
      ...bill,
      name: bill.name || keyParts(key).name,
      summary,
      net,
      extras: { ...bill.extras, heads },
      extrasFound: true,
    };
  });
}