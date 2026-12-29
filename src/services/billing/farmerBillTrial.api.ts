import { clearRequestMemo } from "../http/client";
import { getSession } from "../session";
import { dpuGet } from "../http/dpu";
import { ApiError, EmptyReplyError } from "../http/errors";
import { apiDate } from "../utils/date";
import { isObj, type Obj } from "../utils/loose";
import { getPriorityList } from "./deductionPriority.api";
import { fixAllOrNothing } from "./priorityCut";
import {
  idKey,
  parseFarmerBills,
  type BillHead,
  type BillPair,
  type FarmerBillData,
} from "./farmerBill.api";
import { plantIdOf } from "./cattleFeed.api";
import { headAmount, typeFromSubType, type HeadRates } from "./deductionCalc";
import { getFarmers as getStandardRates } from "./standardDeduction.api";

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
  subType?: string;
  eff?: string;
}

const NO_RECORD = /no\s*(record|data)|not\s*found/i;
const SERVER_FILE_ERROR = /access to the path|is denied|permission/i;
const TIMEOUT = /time\s*out|timed out|timeout/i;

const normKey = (k: string): string =>
  k.toLowerCase().replace(/[^a-z0-9]/g, "");
const keyIn = (o: Obj, names: string[]): string | undefined =>
  Object.keys(o).find((k) => names.includes(normKey(k)));
const r2n = (n: number): number => Math.round(n * 100) / 100;
const f2 = (x: number): string => x.toFixed(2);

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

const noteOf = (reply: unknown): string => {
  const o = asObj(reply);
  const m = String(o?.Message ?? o?.message ?? "").trim();
  return /\s/.test(m) ? m : "";
};

export const trialFarmers = (raw: unknown): Obj | null => {
  const o = asObj(raw);
  if (!o) return null;
  const k = keyIn(o, ["data", "result", "response"]);
  return k ? (asObj(o[k]) ?? {}) : o;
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
const HEAD_PRI_KEYS = [
  "priority",
  "priorityno",
  "prior",
  "sequence",
  "seqno",
  "orderno",
];
const EFFECTIVE_KEYS = [
  "effectivedate",
  "effdate",
  "fromdate",
  "applicablefrom",
];
const HEAD_SUBTYPE_KEYS = ["subtype", "headsubtype", "deductiontype"];
const HEAD_CODE_KEYS = [
  "refcode",
  "reftype",
  "headid",
  "billheadid",
  "headcode",
  "code",
];
const RATE_COW = ["cow", "cowrate"];
const RATE_BUFF = ["buff", "buffrate", "buffalo"];
const RATE_MIX = ["mix", "mixrate"];

const guessNature = (name: string): "Addition" | "Deduction" =>
  /commission|incentive|transport|bonus|gift/i.test(name)
    ? "Addition"
    : "Deduction";
const normHead = (s: string): string =>
  s.toLowerCase().replace(/[^a-z0-9]/g, "");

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
  const second =
    pieces.length >= 2 ? pieces.slice(1).filter(Boolean).join(", ") : "";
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
  `id=0&fromdate=${encodeURIComponent(apiDate(from))}&todate=${encodeURIComponent(apiDate(to))}&stationid=${encodeURIComponent(stationId)}&plantid=${encodeURIComponent(plantIdOf())}`;

let trialNote = "";
export const getTrialNote = (): string => trialNote;

async function trialOnce(
  from: string,
  to: string,
  stationId: string,
  timeoutMs?: number,
): Promise<unknown> {
  const qs = trialQuery(from, to, stationId);
  clearRequestMemo();
  try {
    const reply = checkReply(
      await dpuGet(`${FARMER_BILL_TRIAL_PATH}?${qs}`, 0, timeoutMs, true),
    );
    trialNote = noteOf(reply) || trialNote;
    return reply;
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
function fromCache(
  stationId: string,
  start: string,
  end: string,
): Obj[] | null {
  const hit = winCache.get(cacheKey(stationId, start, end));
  return hit && Date.now() - hit.at < CACHE_MS ? hit.got : null;
}
function toCache(stationId: string, start: string, end: string, got: Obj[]) {
  if (end >= addDays(localToday(), -1)) return;
  if (winCache.size > 200) winCache.clear();
  winCache.set(cacheKey(stationId, start, end), { at: Date.now(), got });
}

/** backend message of the days that could not be loaded */
const reasons = new WeakMap<string[], string>();
const partialReason = new WeakMap<object, string>();

export const missingTrialReason = (raw: unknown): string =>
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
    const got = asObj(
      await trialOnce(start, end, stationId, WINDOW_TIMEOUT_MS),
    );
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
    for (const [key, val] of Object.entries(trialFarmers(part) ?? {})) {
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
  if (cancelled?.()) return {};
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
  // same shape as a single-call reply, so Freeze sends the same format
  const all: Obj = {
    success: true,
    message: trialNote,
    data: mergeTrial(parts, from, to),
  };
  if (missing.length) {
    partial.set(all, dayRanges(missing));
    partialReason.set(all, reasons.get(missing) ?? "");
  }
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
  trialNote = "";
  const days = dayCount(from, to);
  if (days > SINGLE_CALL_DAYS)
    return trialInWindows(from, to, stationId, onProgress, cancelled);

  if (days > WINDOW_DAYS) {
    try {
      const one = await trialOnce(from, to, stationId, SINGLE_PROBE_MS);
      const o = trialFarmers(one);
      if (o && Object.values(o).some((v) => isObj(v))) return one;
    } catch (e) {
      if (
        e instanceof ApiError &&
        (e.kind === "auth" || e.kind === "cancelled")
      )
        throw e;
    }
    return trialInWindows(from, to, stationId, onProgress, cancelled);
  }
  try {
    return await trialOnce(from, to, stationId);
  } catch (e) {
    if (
      !(e instanceof ApiError) ||
      !(e.kind === "timeout" || TIMEOUT.test(e.message))
    )
      throw e;
    if (from >= to) throw e;
    return trialInWindows(from, to, stationId, onProgress, cancelled);
  }
}

function isoOf(v: unknown): string {
  const t = String(v ?? "").trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return "";
}

const endOfKey = (key: string): string => {
  const last = key.split(" : ").pop() ?? "";
  const to = last.split(/\s+To\s+/i).pop() ?? "";
  return isoOf(to);
};

function scanRateRows(value: Obj, endIso = ""): RateRow[] {
  const groups = new Map<
    string,
    Array<{ row: RateRow; eff: string; at: number }>
  >();
  let at = 0;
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
      const pk = keyIn(item, HEAD_PRI_KEYS);
      const sk = keyIn(item, HEAD_SUBTYPE_KEYS);
      const ek = keyIn(item, EFFECTIVE_KEYS);
      const row: RateRow = {
        code,
        name,
        cow: ck ? (toNum(item[ck]) ?? 0) : 0,
        buff: bk ? (toNum(item[bk]) ?? 0) : 0,
        mix: mk ? (toNum(item[mk]) ?? 0) : 0,
        priority: pk ? toNum(item[pk]) : undefined,
        subType: sk ? String(item[sk] ?? "").trim() : undefined,
      };
      const list = groups.get(dedupe) ?? [];
      list.push({ row, eff: ek ? isoOf(item[ek]) : "", at: at++ });
      groups.set(dedupe, list);
    }
  }
  const out: RateRow[] = [];
  for (const list of groups.values()) {
    const inForce = list.filter((c) => c.eff && (!endIso || c.eff <= endIso));
    const pool = inForce.length ? inForce : list;
    const best = pool.reduce((a, b) =>
      b.eff > a.eff || (b.eff === a.eff && b.at > a.at) ? b : a,
    );
    out.push({ ...best.row, eff: best.eff });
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

function cutHeads(bill: FarmerBillData, heads: BillHead[]): BillHead[] {
  const milk = Object.values(bill.totals.amounts).reduce((a, b) => a + b, 0);
  const add = heads
    .filter((h) => h.nature === "Addition")
    .reduce((a, h) => a + h.amount, 0);
  const deductions = heads.filter((h) => h.nature === "Deduction");
  const shares = fixAllOrNothing(deductions, r2n(milk + add));
  const cut = new Map(deductions.map((h, i) => [h, shares[i]!]));
  return heads.map((h) =>
    cut.has(h)
      ? {
          ...h,
          amount: cut.get(h)!,
          // CF loan (carry forward) - abhi band hai
          // // only Fix (loan) goes to the next bill
          // ...(h.fix ? { pending: r2n(h.amount - cut.get(h)!) } : {}),
        }
      : h,
  );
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
  const net = f2(r2n(totalAmount + add - ded));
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
    ...(heads.some((h) => h.nature === "Addition")
      ? [p("Total Addition", add)]
      : []),
    ...(heads.some((h) => h.nature === "Deduction")
      ? [p("Total Deduction", ded)]
      : []),
  ];
  for (let i = 0; i < cells.length; i += 4) rows.push(cells.slice(i, i + 4));
  rows.push([p("Net Payment", net)]);
  // CF loan (carry forward) - abhi band hai
  // const pending = heads.filter((h) => (h.pending ?? 0) > 0);
  // if (pending.length) {
  //   const carry = [
  //     ...pending.map((h) => p(`C/F ${h.name}`, h.pending!)),
  //     p(
  //       "Total Carry Forward",
  //       pending.reduce((a, h) => a + h.pending!, 0),
  //     ),
  //   ];
  //   for (let i = 0; i < carry.length; i += 4) rows.push(carry.slice(i, i + 4));
  // }
  return { summary: rows, net };
}

export type RateLoader = (code: string) => Promise<Map<string, HeadRates>>;
export interface TrialRateSource {
  stationId?: string;
  from?: string;
  to?: string;
  loadRates?: RateLoader;
}

const num0 = (v: unknown): number => toNum(v) ?? 0;

function standardScreenRates(src: TrialRateSource): RateLoader | undefined {
  if (src.loadRates) return src.loadRates;
  const { stationId, from, to } = src;
  if (!stationId || !from || !to) return undefined;
  return async (code) => {
    for (const date of [to, from]) {
      try {
        const d = await getStandardRates(stationId, date, code);
        if (d.saved.length)
          return new Map(
            d.saved.map((r) => [
              idKey(r.farmerId),
              { cow: num0(r.cow), buff: num0(r.buff), mix: num0(r.mix) },
            ]),
          );
      } catch {}
    }
    return new Map();
  };
}

const noRate = (r: RateRow): boolean =>
  !r.eff && !r.cow && !r.buff && !r.mix && !!r.code;

export async function buildTrialBills(
  raw: unknown,
  extended = false,
  source: TrialRateSource = {},
): Promise<FarmerBillData[]> {
  const json = trialFarmers(raw);
  if (!json) return [];
  const entries: Array<{ bill: FarmerBillData; value: Obj; key: string }> = [];
  for (const [key, v] of Object.entries(json)) {
    const value = asObj(v);
    if (!value) continue;
    const bill = parseFarmerBills({ [key]: value }, extended)[0];
    if (bill) entries.push({ bill, value, key });
  }
  if (!entries.length) return [];

  const master = await getPriorityList();
  const byCode = new Map(master.map((h) => [h.code, h]));
  const byName = new Map(master.map((h) => [normHead(h.name), h]));
  const find = (code: string, name: string) =>
    (code ? byCode.get(code) : undefined) ?? byName.get(normHead(name));

  const needed = new Set<string>();
  for (const { value, key } of entries)
    for (const r of scanRateRows(value, endOfKey(key)))
      if (noRate(r) && find(r.code, r.name)?.type !== "Variable")
        needed.add(r.code);
  const fallback = new Map<string, Map<string, HeadRates>>();
  const loader = needed.size ? standardScreenRates(source) : undefined;
  if (loader)
    await Promise.all(
      [...needed].map(async (code) => {
        try {
          fallback.set(code, await loader(code));
        } catch {}
      }),
    );

  const rankOf = (code: string, name: string): number => {
    const head = find(code, name);
    return head ? master.indexOf(head) : master.length;
  };

  return entries.map(({ bill, value, key }) => {
    const farmer = idKey(keyParts(key).id || bill.id);
    const picked: Array<BillHead & { rank: number }> = [];
    const debugRows: Array<Record<string, unknown>> = [];
    const push = (h: BillHead) => {
      picked.push({
        ...h,
        fix: find(h.code, h.name)?.type === "Fix",
        amount: r2n(h.amount),
        rank: rankOf(h.code, h.name),
      });
    };
    for (const r of scanAmountRows(value)) {
      const m = find(r.code, r.name);
      push({ ...r, nature: m?.nature ?? r.nature });
    }
    for (const r0 of scanRateRows(value, endOfKey(key))) {
      let r = r0;
      let from = "bill reply";
      if (noRate(r0)) {
        const saved = fallback.get(r0.code)?.get(farmer);
        if (saved) {
          r = { ...r0, ...saved };
          from = "Standard Deduction screen";
        }
      }
      const m = find(r.code, r.name);
      if (m?.type === "Variable") continue;
      const amount = headAmount(
        m?.type ?? typeFromSubType(r.subType),
        { cow: r.cow, buff: r.buff, mix: r.mix },
        bill.totals,
      );
      if (import.meta.env.DEV)
        debugRows.push({
          head: r.name,
          code: r.code,
          type:
            m?.type ?? typeFromSubType(r.subType) ?? "(not found: Standard)",
          cow: r.cow,
          buff: r.buff,
          mix: r.mix,
          effective: r.eff || "-",
          rateFrom: from,
          amount,
        });
      push({
        code: r.code,
        name: r.name,
        nature: m?.nature ?? guessNature(r.name),
        amount,
        priority: r.priority,
      });
    }
    if (import.meta.env.DEV && debugRows.length) {
      console.log(
        `[Farmer Bill Trial] ${bill.id} ${bill.name} · liters`,
        bill.totals.liters,
        "· amounts",
        bill.totals.amounts,
      );
      console.table(debugRows);
    }
    const heads = cutHeads(
      bill,
      picked.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...h }) => h),
    );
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