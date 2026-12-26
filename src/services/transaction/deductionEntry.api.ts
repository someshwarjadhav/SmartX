import { dpuGet, dpuSaveAttempts, type SaveAttempt } from "../http/dpu";
import { DPU } from "../http/dpuEndpoints";
import { clearRequestMemo } from "../http/client";
import { decryptXorPayload, encryptXorPayload } from "../../lib/portal/crypto";
import { payloadLayouts, replyMessage } from "../http/dpuHelpers";
import { ApiError } from "../http/errors";
import { isObj, norm, pickLike, type Obj } from "../utils/loose";
import { getSession } from "../session";
import { listActiveHeads } from "../master/deductionMaster.api";
import { GLOBALS } from "../../lib/portal/global";
import { plantIdOf } from "../billing/cattleFeed.api";

export const HEAD_PATH = DPU.getBillHead;
export const LIST_PATH = DPU.billDeductionDetailsMA;
export const TRIAL_LIST_PATH = DPU.billDeductionDetailsMATrial;
export const SAVE_PATH = DPU.addBillDeduction;

export interface DeductionType {
  code: string;

  name: string;
}

export interface DeductionRow {
  farmerId: string;
  farmerName: string;

  billAmount: number;
  finalBillAmount?: number;
  short?: boolean;

  deduction: number;

  remaining: number;

  original: number;

  extras?: Record<string, string>;
}

const KNOWN_KEYS = new Set(
  [
    "farmerid",
    "farmercode",
    "codeno",
    "farmername",
    "name",
    "billamount",
    "finalbillamount",
    "finalpayablebill",
    "deduction",
    "deductionamount",
    "remaining",
    "remainingamount",
  ].map(norm),
);

export const prettyKey = (k: string): string =>
  k
    .replace(/[_\-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

export interface ExtraColumn {
  key: string;
  label: string;
}

const SHOWN_FIRST: Array<[string, string]> = [
  ["memberthev", "Member Thev"],
  ["commission", "Commission"],
  ["printing", "Printing"],
  ["bonus", "Bonus"],
  ["management", "Management"],
  ["loan", "Loan"],
  ["totaladditions", "Total Additions"],
  ["totaldeductions", "Total Deductions"],
];

export function extraColumns(rows: DeductionRow[]): ExtraColumn[] {
  const seen = new Set<string>();
  const found: ExtraColumn[] = [];
  for (const r of rows)
    for (const k of Object.keys(r.extras ?? {})) {
      if (seen.has(k)) continue;
      seen.add(k);
      const known = SHOWN_FIRST.find(([n]) => n === norm(k));
      found.push({
        key: k,
        label: known ? known[1] : prettyKey(k.replace(/^[SOPFV]_/i, "")),
      });
    }
  const rank = (c: ExtraColumn) => {
    const i = SHOWN_FIRST.findIndex(([n]) => n === norm(c.key));
    return i < 0 ? SHOWN_FIRST.length : i;
  };
  return found
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
    .map((x) => x.c);
}

const showCell = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? two(v) : "";
  if (typeof v === "object") return JSON.stringify(v);
  const t = String(v).trim();
  return /^-?\d+(\.\d+)?$/.test(t) ? two(parseFloat(t)) : t;
};

export const money = (v: number): number =>
  Math.round((v + Number.EPSILON) * 100) / 100;
export const two = (v: number): string => money(v).toFixed(2);

export const toNum = (v: unknown): number => {
  const x = parseFloat(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(x) ? x : 0;
};

export interface RowCalc {
  payable: number;
  remaining: number;

  error: string | null;
}

export function calcRow(
  row: DeductionRow,
  deduction: number,
  allowOverRemaining = false,
): RowCalc {
  const d = money(deduction);
  const bill = row.finalBillAmount ?? row.billAmount;
  if (!(d >= 0))
    return {
      payable: money(bill),
      remaining: money(row.original),
      error: "Deduction cannot be negative.",
    };
  if (!allowOverRemaining && d > money(row.original))
    return {
      payable: money(bill),
      remaining: money(row.original),
      error: `Deduction is more than the remaining amount (${two(row.original)}).`,
    };
  if (!allowOverRemaining && d > money(bill))
    return {
      payable: money(bill),
      remaining: money(row.original),
      error: `Deduction is more than the ${row.finalBillAmount === undefined ? "bill" : "final bill"} amount (${two(bill)}).`,
    };
  return {
    payable: money(bill - d),
    remaining: allowOverRemaining ? 0 : money(row.original - d),
    error: null,
  };
}

const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g;
const WRAP_KEYS = [
  "message",
  "data",
  "result",
  "response",
  "table",
  "rows",
  "list",
];

function listOf(reply: unknown): Obj[] {
  let v = reply;
  for (let i = 0; i < 5; i++) {
    if (typeof v === "string") {
      const t = v.trim();
      if (!t) return [];
      if (/^[[{]/.test(t)) {
        try {
          v = JSON.parse(t.replace(CONTROL, ""));
          continue;
        } catch {
          return [];
        }
      }
      try {
        const opened = decryptXorPayload(t);
        if (typeof opened === "string") {
          const clean = opened.replace(CONTROL, "").trim();
          if (!/^[[{]/.test(clean)) return [];
          v = JSON.parse(clean);
        } else v = opened;
        continue;
      } catch {
        return [];
      }
    }
    if (Array.isArray(v)) return v.filter(isObj);
    if (!isObj(v)) return [];
    const obj: Obj = v;
    const keys = Object.keys(obj).filter((k) => WRAP_KEYS.includes(norm(k)));
    const key =
      keys.find((k) => typeof obj[k] === "object" && obj[k] !== null) ??
      keys.find((k) => {
        const s = obj[k];
        return (
          typeof s === "string" &&
          (/^\s*[[{]/.test(s) ||
            /^[A-Za-z0-9+/_=-]{16,}$/.test(s.replace(/\s+/g, "")))
        );
      });
    if (!key) return [];
    v = obj[key];
  }
  return [];
}

function failure(reply: unknown): string | null {
  if (!isObj(reply)) return null;
  const ok = reply.Success ?? reply.success ?? reply.status ?? reply.Status;
  if (ok !== false) return null;
  const m = replyMessage(reply);

  return !m || /no\s*(record|data)/i.test(m) ? null : m;
}

const text = (v: unknown): string =>
  v === null || v === undefined ? "" : String(v).trim();

function field(r: Obj, names: string[]): unknown {
  const wanted = names.map(norm);
  for (const k of Object.keys(r)) if (wanted.includes(norm(k))) return r[k];
  return undefined;
}

async function readWith(path: string, queries: string[]): Promise<unknown> {
  let last: unknown;
  for (let i = 0; i < queries.length; i++) {
    try {
      return await dpuGet(`${path}?${queries[i]}`, 0);
    } catch (e) {
      last = e;
      const refused =
        e instanceof ApiError && /error (400|404|415|422)\b/i.test(e.message);
      if (!refused) throw e;
    }
  }
  throw last;
}

const FALLBACK_HEAD_STATION = "7010101";

function parseTypes(reply: unknown): DeductionType[] {
  const seen = new Set<string>();
  const out: DeductionType[] = [];
  for (const r of listOf(reply)) {
    const code =
      text(
        field(r, [
          "refcode",
          "headid",
          "billheadid",
          "headcode",
          "refid",
          "id",
          "code",
        ]),
      ) || pickLike(r, ["refcode", "headid", "headcode"]);
    const name =
      text(
        field(r, [
          "headname",
          "billheadname",
          "refname",
          "name",
          "description",
        ]),
      ) || pickLike(r, ["headname", "name"]);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, name: name || code });
  }
  return out;
}

let headStationThatWorked = { scope: "", id: "" };

export async function getDeductionTypes(
  vlcid: string,
): Promise<DeductionType[]> {
  const master = await listActiveHeads().catch(() => null);
  if (!master) return getBillHeads(vlcid);
  const seen = new Set<string>();
  const out: DeductionType[] = [];
  for (const h of master) {
    if (h.type !== "Variable" || seen.has(h.code)) continue;
    seen.add(h.code);
    out.push({ code: h.code, name: h.name });
  }
  return out;
}

async function getBillHeads(vlcid: string): Promise<DeductionType[]> {
  const s = getSession();
  const scope = String(s?.scope ?? "");
  const ids = [
    headStationThatWorked.scope === scope ? headStationThatWorked.id : "",
    vlcid,
    s?.stationId,
    GLOBALS.stationid,
    s?.mccLoginId,
    s?.mccId,
    FALLBACK_HEAD_STATION,
  ]
    .map((x) => String(x ?? "").trim())
    .filter((x, i, all) => x && !x.includes(",") && all.indexOf(x) === i);
  let last: unknown;
  let answered = false;
  for (const id of ids) {
    try {
      const reply = await readWith(HEAD_PATH, [
        `stationid=${encodeURIComponent(id)}`,
        `id=${encodeURIComponent(id)}`,
      ]);
      answered = true;
      const bad = failure(reply);
      if (bad) throw new ApiError(bad, "server");
      const out = parseTypes(reply);
      if (out.length) {
        headStationThatWorked = { scope, id };
        return out;
      }
    } catch (e) {
      if (e instanceof ApiError && e.kind === "auth") throw e;
      last = e;
    }
  }
  if (!answered && last) throw last;
  return [];
}

export interface ListQuery {
  vlcid: string;
  reftype: string;
  from: string;
  to: string;
}

/** The server's "Message" text, e.g. "Milk Bill Process Already Done." */
export function noteOf(reply: unknown): string {
  let v = reply;
  for (let i = 0; i < 5; i++) {
    if (typeof v === "string") {
      try {
        const t = v.trim();
        const opened = /^[[{]/.test(t) ? t : decryptXorPayload(t);
        v =
          typeof opened === "string"
            ? JSON.parse(opened.replace(CONTROL, ""))
            : opened;
      } catch {
        return "";
      }
    }
    if (!isObj(v)) return "";
    const m = text(field(v, ["message"]));
    // a sentence has spaces; a wrapped (encrypted / JSON) payload is opened below
    if (/\s/.test(m) && !/^[[{]/.test(m)) return m;
    v =
      field(v, ["data"]) ??
      field(v, ["result"]) ??
      field(v, ["response"]) ??
      field(v, ["message"]);
  }
  return "";
}

export async function getDeductions(
  q: ListQuery,
  path: string = LIST_PATH,
  onMessage?: (message: string) => void,
): Promise<DeductionRow[]> {
  const base =
    `reftype=${encodeURIComponent(q.reftype)}` +
    `&fromdate=${encodeURIComponent(q.from)}` +
    `&todate=${encodeURIComponent(q.to)}` +
    `&stationid=${encodeURIComponent(q.vlcid)}`;

  const query =
    path === TRIAL_LIST_PATH
      ? `${base}&plantid=${encodeURIComponent(plantIdOf())}`
      : base;
  const reply = await readWith(path, [query, `id=0&${query}`]);
  const bad = failure(reply);
  if (bad) throw new ApiError(bad, "server");
  onMessage?.(noteOf(reply));

  const rows: DeductionRow[] = [];
  for (const r of listOf(reply)) {
    const farmerId = text(field(r, ["farmerid", "farmercode", "codeno"]));
    if (!farmerId) continue;
    const billAmount = toNum(field(r, ["billamount"]));
    const deduction = toNum(field(r, ["deduction", "deductionamount"]));
    const remaining = Math.max(
      0,
      toNum(field(r, ["remaining", "remainingamount"])),
    );
    rows.push({
      farmerId,
      farmerName: text(field(r, ["farmername", "name"])),
      billAmount,
      ...(path === TRIAL_LIST_PATH
        ? {
            finalBillAmount: toNum(
              field(r, ["finalbillamount", "finalpayablebill"]) ?? billAmount,
            ),
          }
        : {}),
      deduction,
      remaining,
      original: money(remaining + deduction),
      ...(path === TRIAL_LIST_PATH
        ? {
            extras: Object.fromEntries(
              Object.keys(r)
                .filter((k) => !KNOWN_KEYS.has(norm(k)))
                .map((k) => [k, showCell(r[k])]),
            ),
          }
        : {}),
    });
  }
  const shown = rows.filter((r) => r.billAmount > 0);
  return shown;
}

export interface SaveInput {
  vlcid: string;
  reftype: string;
  from: string;
  to: string;
  rows: Array<{ row: DeductionRow; deduction: number }>;

  allowOverRemaining?: boolean;
}

export function saveLayouts(
  s: SaveInput,
  path: string = SAVE_PATH,
): SaveAttempt[] {
  const isZeroFlag = s.allowOverRemaining ? 1 : 0;
  const details = (numeric: boolean) =>
    s.rows.map(({ row, deduction }) => {
      const calc = calcRow(row, deduction, s.allowOverRemaining);
      return {
        Farmerid: numeric ? toNum(row.farmerId) : row.farmerId,
        FarmerName: row.farmerName,
        deductionamount: numeric ? money(deduction) : String(money(deduction)),

        remainingamount: numeric
          ? calc.remaining
          : s.allowOverRemaining
            ? "0"
            : two(calc.remaining),
        billamount: numeric ? money(row.billAmount) : two(row.billAmount),

        iszero: numeric ? isZeroFlag : String(isZeroFlag),
      };
    });

  const dedType = Number.isFinite(Number(s.reftype))
    ? Number(s.reftype)
    : s.reftype;
  const portal = {
    StationId: s.vlcid,
    DeductionType: dedType,
    FromDate: s.from,
    ToDate: s.to,
    Details: details(false),
  };
  const numeric = { ...portal, Details: details(true) };
  const attempts = payloadLayouts(path, portal);
  attempts.splice(1, 0, {
    label: "xor-numeric",
    path,
    body: { Payload: encryptXorPayload(numeric) },
  });

  const dmy = (iso: string): string => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  };
  const station = getSession()?.stationByVlcc?.[s.vlcid];
  const variants: Array<[string, Obj]> = [
    ["xor-dmy", { ...portal, FromDate: dmy(s.from), ToDate: dmy(s.to) }],
    [
      "xor-dmy-numeric",
      { ...numeric, FromDate: dmy(s.from), ToDate: dmy(s.to) },
    ],
  ];
  if (station && station !== s.vlcid) {
    variants.push(
      ["xor-station", { ...portal, StationId: station }],
      [
        "xor-station-dmy",
        {
          ...portal,
          StationId: station,
          FromDate: dmy(s.from),
          ToDate: dmy(s.to),
        },
      ],
    );
  }
  for (const [label, obj] of variants)
    attempts.push({ label, path, body: { Payload: encryptXorPayload(obj) } });

  attempts.push({
    label: "xor-array",
    path,
    body: { Payload: encryptXorPayload([portal]) },
  });
  return attempts;
}

export async function saveDeductions(s: SaveInput): Promise<string> {
  const bad = s.rows.find(
    ({ row, deduction }) => calcRow(row, deduction, s.allowOverRemaining).error,
  );
  if (bad)
    throw new ApiError(
      `Farmer ${bad.row.farmerId}: ${calcRow(bad.row, bad.deduction, s.allowOverRemaining).error}`,
      "config",
    );
  if (!s.rows.length) throw new ApiError("There is nothing to save.", "config");
  const message = await dpuSaveAttempts(
    "deductionEntry",
    saveLayouts(s),
    "POST",
    /no\s*vlcc|error\s*in\s*data/i,
  );
  clearRequestMemo();
  return message || "Record saved";
}
