import { clearRequestMemo, listOf } from "../http/client";
import { dpuGet, dpuSaveAttempts, type SaveAttempt } from "../http/dpu";
import { ApiError, isEmptyReply } from "../http/errors";
import { encryptXorPayload } from "../../lib/portal/crypto";
import { isObj, norm, pick, type Obj } from "../utils/loose";
import { unwrapReply } from "./farmerMaster.api.ts";
import { getSession } from "../session";

const P = {
  route: "/Login/getMccRoute",
  max: "/Login/getMaxVlcc",
  create: "/Login/createVillage",
  update: "/Login/updateVillage",
  list: "/Login/getVillageDetails",
  one: "/Login/getVillageId",
};
const PUT_VILLAGE_URL = "https://smartx.shivinfotech.co.in/home/PutVillage";

export interface VlcRoute {
  routeId: string;
  routeName: string;
}

export interface VlcSlots {
  startId: string;
  endId: string;
  allocated: string;
  used: string;
  available: string;
  nextVillageId: string;
}

export interface VlcRecord {
  key: string;
  villageId: string;
  displayId: string;
  customId: string;
  villageName: string;
  agentName: string;
  contact: string;
  address: string;
  active: boolean;
  pcbNo: string;
  ekoPass: string;
  /** new password saved on the server (ekonewpass) */
  ekoNewPass: string;
  /** "1" = a password change is pending/applied, "0" = not (ekopassflag) */
  ekoPassFlag: string;
  type: string;
  routeId: string;
  rateId: string;
  dpuId: string;
  beneficiary: string;
  mccId: string;
}

export interface VlcInput {
  villageId: string;

  beneficiary: string;
  customerId: string;
  villageName: string;
  type: string;
  active: boolean;
  agentName: string;
  contact: string;
  pcbNo: string;
  currentPass: string;
  newPass: string;
  passApply: boolean;
}

/** default password the machine uses when no change is applied (same as the old Angular form) */
export const DEFAULT_PASS = "000000";
/**
 * Max password length the database column accepts. A longer value makes the server answer
 * "String or binary data would be truncated" and nothing is saved. If the column is made bigger, raise this number.
 * No min length and no character rules (digits-only like 123456 is fine).
 */
export const PASS_MAX = 6;
export const cleanPass = (v: string) => v.replace(/\s/g, "").slice(0, PASS_MAX);

export const emptyVlc = (nextId = ""): VlcInput => ({
  villageId: nextId,
  beneficiary: "",
  customerId: "",
  villageName: "",
  type: "Cooperative Society",
  active: true,
  agentName: "",
  contact: "",
  pcbNo: "",
  currentPass: DEFAULT_PASS,
  newPass: DEFAULT_PASS,
  passApply: false,
});

export const VLC_TYPES = ["Cooperative Society", "Private", "Individual"];

const q = encodeURIComponent;

async function orNone<T>(
  call: () => Promise<unknown>,
  onData: (json: unknown) => T,
  none: T,
): Promise<T> {
  let json: unknown;
  try {
    json = await call();
  } catch (e) {
    if (isEmptyReply(e)) return none;
    throw e;
  }
  return onData(json);
}

const asObj = (json: unknown): Obj => {
  const j = unwrapReply(json);
  if (Array.isArray(j)) return (j.find(isObj) as Obj | undefined) ?? {};
  if (isObj(j)) {
    const inner = j.Data ?? j.data;
    if (isObj(inner)) return inner;
    if (Array.isArray(inner))
      return (inner.find(isObj) as Obj | undefined) ?? {};
    return j;
  }
  return {};
};

const rowsOf = (json: unknown): Obj[] => {
  try {
    return listOf<Obj>(json).filter(isObj);
  } catch (e) {
    if (e instanceof ApiError && e.kind === "parse") return [];
    throw e;
  }
};

export async function getMccRoute(
  mccid: string,
  plantid: string,
): Promise<VlcRoute[]> {
  return orNone<VlcRoute[]>(
    () => dpuGet(`${P.route}?mccid=${q(mccid)}&plantid=${q(plantid)}`, 0),
    (json) =>
      rowsOf(json)
        .map((r) => ({
          routeId: pick(r, ["routeid", "id"]),
          routeName: pick(r, ["routename", "name"]),
        }))
        .filter((r) => r.routeId),
    [],
  );
}

const num = (v: string) => (v !== "" && Number.isFinite(Number(v)) ? Number(v) : NaN);

function slotValue(o: Obj, exact: string[], like: string[], not: string[] = []) {
  const keys = Object.keys(o);
  for (const w of exact) {
    const k = keys.find((x) => norm(x) === w);
    if (k === undefined) continue;
    const v = o[k];
    if ((typeof v === "string" && v.trim()) || typeof v === "number")
      return String(v).trim();
  }
  for (const k of keys) {
    const n = norm(k);
    if (!like.some((l) => n.includes(l)) || not.some((x) => n.includes(x)))
      continue;
    const v = o[k];
    if ((typeof v === "string" && v.trim()) || typeof v === "number")
      return String(v).trim();
  }
  return "";
}

export async function getMaxVlcc(
  mccid: string,
  plantid: string,
): Promise<VlcSlots | null> {
  const json = await orNone<unknown>(
    () => dpuGet(`${P.max}?mccid=${q(mccid)}&plantid=${q(plantid)}`, 0),
    (j) => j,
    null,
  );
  const un = unwrapReply(json);
  let o = asObj(json);
  let scalarNext = "";
  if (typeof un === "number" && Number.isFinite(un)) scalarNext = String(un);
  else if (typeof un === "string" && /^\d{3,}$/.test(un.trim())) scalarNext = un.trim();
  if (scalarNext) o = { nextvillageid: scalarNext };
  const out: VlcSlots = {
    startId: slotValue(o, ["startid", "startstationid", "fromid"], ["start"]),
    endId: slotValue(o, ["endid", "endstationid", "toid"], ["end"]),
    allocated: slotValue(
      o,
      ["allocatedslots", "allocatedstationid", "allocated", "totalslots", "total"],
      ["alloc", "total"],
    ),
    used: slotValue(
      o,
      ["usedslots", "usedstationid", "used"],
      ["used", "occupied"],
    ),
    available: slotValue(
      o,
      ["availableslots", "availablestationid", "available", "freeslots"],
      ["avail", "free", "remain", "balance"],
    ),
    nextVillageId: slotValue(
      o,
      ["nextvillageid", "nextvlccid", "nextvlcid", "nextstationid", "maxvillageid", "maxvlccid"],
      ["next"],
    ),
  };

  let allocated = num(out.allocated);
  const used = num(out.used);
  let available = num(out.available);
  const start = num(out.startId);
  const end = num(out.endId);
  if (Number.isNaN(allocated) && !Number.isNaN(start) && !Number.isNaN(end) && end >= start)
    allocated = end - start + 1;
  if (Number.isNaN(allocated) && !Number.isNaN(used) && !Number.isNaN(available))
    allocated = used + available;
  if (Number.isNaN(available) && !Number.isNaN(allocated) && !Number.isNaN(used))
    available = Math.max(allocated - used, 0);
  if (!Number.isNaN(allocated)) out.allocated = String(allocated);
  if (!Number.isNaN(available)) out.available = String(available);

  return Object.values(out).some(Boolean) ? out : null;
}

export function nextIdFromRows(rows: Array<{ villageId: string }>): string {
  const ids = rows
    .map((r) => r.villageId.trim())
    .filter((v) => /^\d{5,}$/.test(v))
    .map(Number);
  return ids.length ? String(Math.max(...ids) + 1) : "";
}

const INACTIVE = /^(0|false|n|no|closed|(in|de)[\s_-]?active(d)?)$/i;
const flag = (v: string) => !INACTIVE.test(v.trim());

function mapVillage(r: Obj, i: number, routeId: string): VlcRecord {
  const villageId = pick(r, ["villageid", "vlccid", "vlcid"]);
  const status = pick(r, ["villagestatus", "status", "isactive"]);
  const ses = getSession();

  const customId =
    pick(r, ["customstationid", "customvillageid"]) ||
    ses?.stationByVlcc?.[villageId] ||
    "";
  const displayId = customId || pick(r, ["stationid"]) || villageId;
  const villageName =
    pick(r, ["villageagentaddress"]) ||
    ses?.vlccNames?.[villageId] ||
    pick(r, ["villagename", "vlcname", "name"]);
  const rawAgent = pick(r, ["villageagentname", "agentname"]);
  const agentName = rawAgent && rawAgent !== villageId ? rawAgent : "";

  return {
    key: `${villageId || "x"}:${i}`,
    villageId,
    displayId,
    customId: customId && customId !== villageId ? customId : "",
    villageName,
    agentName,
    contact: pick(r, ["villageagentcontact", "contact", "mobile"]),
    address: pick(r, ["villageagentaddress", "address"]),
    active: status === "" ? true : flag(status),
    pcbNo: pick(r, ["pcbsrno", "ekopcbno", "pcbno", "pcbserialno"]),
    // the server sends the current password as "euppass" and the pending one as "ekonewpass"
    ekoPass: pick(r, ["euppass", "ekopass"]),
    ekoNewPass: pick(r, ["ekonewpass"]),
    ekoPassFlag: pick(r, ["ekopassflag"]),
    type: pick(r, ["type", "vlctype"]),
    routeId: pick(r, ["routeid"]) || routeId,
    rateId: pick(r, ["villagerateid", "rateid"]),
    dpuId: pick(r, ["dpuid"]),
    beneficiary: pick(r, ["beneficiaryname"]),
    mccId: pick(r, ["mccid"]),
  };
}

async function listForm(
  mccid: string,
  routeParam: string,
  routeid: string,
): Promise<VlcRecord[]> {
  return orNone<VlcRecord[]>(
    () =>
      dpuGet(
        `${P.list}?mccid=${q(mccid)}&routeid=${q(routeParam)}`,
        0,
        undefined,
        true,
      ),
    (json) => {
      const un = unwrapReply(json);
      if (typeof un === "string" && un.trim() && !/no\s*record/i.test(un))
        throw new ApiError(un.trim(), "server");
      return rowsOf(json).map((x, i) => mapVillage(x, i, routeid));
    },
    [],
  );
}

/**
 * @param strict true = show exactly what the list API returns for this route (VLC Master page).
 *               false = also add centres found through the "all routes" lists (reports / dropdowns).
 */
export async function getVillageDetails(
  mccid: string,
  routeid: string,
  strict = false,
): Promise<VlcRecord[]> {
  let primary: VlcRecord[] = [];
  let firstError: unknown = null;
  for (const r of routeid.trim() ? [routeid, ` ${routeid}`] : []) {
    try {
      primary = await listForm(mccid, r, routeid);
      if (primary.length) break;
    } catch (e) {
      if (firstError === null) firstError = e;
    }
  }

  if (strict) {
    if (!primary.length && firstError) throw firstError;
    return primary.map((x, i) => ({ ...x, key: `${x.villageId || "x"}:${i}` }));
  }

  // The route-wise list can leave out centres that the old portal shows. Ask for the whole MCC
  // too ("0" / blank = all routes) and add what is missing for this route.
  // only "0" (= all routes). A blank routeid= gives 400 Bad Request on this API.
  const all = await Promise.all(
    ["0"].map((r) => listForm(mccid, r, "").catch(() => [] as VlcRecord[])),
  );
  const have = new Set(primary.map((x) => x.villageId));
  const extra: VlcRecord[] = [];
  for (const row of all.flat()) {
    if (!row.villageId || have.has(row.villageId)) continue;
    if (row.routeId && row.routeId !== routeid) continue;
    have.add(row.villageId);
    extra.push({ ...row, routeId: routeid });
  }
  const merged = [...primary, ...extra].map((x, i) => ({
    ...x,
    key: `${x.villageId || "x"}:${i}`,
  }));
  if (!merged.length && firstError) throw firstError;
  return merged;
}

export async function getVillageById(
  villageid: string,
): Promise<VlcRecord | null> {
  const json = await orNone<unknown>(
    () => dpuGet(`${P.one}?villageid=${q(villageid)}`, 0, undefined, true),
    (j) => j,
    null,
  );
  const o = asObj(json);
  return Object.keys(o).length ? mapVillage(o, 0, "") : null;
}

/**
 * The list API (getVillageDetails) does not return every VLC - centres that were just added
 * (or have no rate yet) are missing, although the old portal shows them. Station ids are
 * sequential, so we look the missing ones up one by one with getVillageId:
 *   1. gaps between the first allocated id and the last listed id
 *   2. ids after the last listed id, in windows of 10, until a window finds nothing
 */
export async function findUnlistedVillages(
  known: VlcRecord[],
  opts: { mccid: string; routeId: string; startId?: string; endId?: string },
): Promise<VlcRecord[]> {
  const have = new Set(known.map((r) => r.villageId));
  const nums = known
    .map((r) => r.villageId.trim())
    .filter((v) => /^\d{5,}$/.test(v))
    .map(Number);
  const start = Number(opts.startId);
  const first = Number.isFinite(start) && start > 0 ? start : nums.length ? Math.min(...nums) : 0;
  if (!first) return [];
  const last = nums.length ? Math.max(...nums) : first - 1;
  const endRaw = Number(opts.endId);
  const cap = Number.isFinite(endRaw) && endRaw >= first ? endRaw : Infinity;

  const mine = (r: VlcRecord | null, id: number): r is VlcRecord =>
    !!r &&
    r.villageId === String(id) &&
    (!r.routeId || r.routeId === opts.routeId) &&
    (!r.mccId || !opts.mccid || r.mccId === opts.mccid);

  const lookup = async (ids: number[]) =>
    (
      await Promise.all(
        ids.map(async (id) => {
          const r = await getVillageById(String(id)).catch(() => null);
          return mine(r, id) ? r : null;
        }),
      )
    ).filter((r): r is VlcRecord => r !== null);

  const out: VlcRecord[] = [];
  const gaps: number[] = [];
  for (let id = first; id <= Math.min(last, cap) && gaps.length < 100; id++)
    if (!have.has(String(id))) gaps.push(id);
  out.push(...(await lookup(gaps)));

  let next = Math.max(last, first - 1) + 1;
  for (let w = 0; w < 6 && next <= cap; w++) {
    const ids: number[] = [];
    for (let i = 0; i < 10 && next + i <= cap; i++) ids.push(next + i);
    const found = await lookup(ids.filter((id) => !have.has(String(id))));
    if (!found.length) break;
    out.push(...found);
    next += 10;
  }
  return out.map((r, i) => ({ ...r, key: `${r.villageId}:u${i}`, routeId: r.routeId || opts.routeId }));
}

export async function findFreeVillageId(
  start: string,
  end: string,
): Promise<string> {
  const first = Number(start);
  if (!Number.isFinite(first) || first <= 0) return start;
  const last = Number(end) > first ? Number(end) : first + 40;
  for (let id = first, tries = 0; id <= last && tries < 40; id++, tries++) {
    const found = await getVillageById(String(id)).catch(() => null);
    if (!found || found.villageId !== String(id)) return String(id);
  }
  return "";
}

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function toPayload(
  f: VlcInput,
  ctx: {
    mccid: string;
    routeid: string;
    userId: string;
    rateId?: string;
    dpuId?: string;
  },
) {
  const today = new Date();
  const close = new Date(today);
  close.setFullYear(today.getFullYear() + 1);
  const name = f.villageName.trim();
  return {
    villageid: f.villageId.trim(),

    beneficiaryname:
      f.beneficiary.trim() || f.customerId.trim() || f.villageId.trim(),
    villagename: name,
    villageagentname: f.agentName.trim(),
    villageagentaddress: name,
    villageagentcontact: f.contact.trim(),
    routeid: ctx.routeid,
    mccid: ctx.mccid,
    villageopendate: ymd(today),
    villageclosedate: ymd(close),
    villagestatus: f.active ? "1" : "0",
    villagerateid: ctx.rateId || "0",
    createdby: ctx.userId || "web",
    createddate: ymd(today),
    type: f.type,
    dpuId: ctx.dpuId || "0",
    ekopcbno: f.pcbNo.trim(),
    // current password: never sent empty ("0" / blank means the default 000000)
    ekopass:
      !f.currentPass.trim() || f.currentPass.trim() === "0"
        ? DEFAULT_PASS
        : f.currentPass.trim(),
    // new password: only used when "Password Apply" is ticked, otherwise 000000
    ekonewpass: f.passApply ? f.newPass.trim() : DEFAULT_PASS,
    ekopassflag: f.passApply ? "1" : "0",
  };
}

type Ctx = Parameters<typeof toPayload>[1];

function attempts(path: string, row: Record<string, unknown>): SaveAttempt[] {
  return [
    { label: "xor-object", path, body: { payload: encryptXorPayload(row) } },
    { label: "plain-object", path, body: row },
    { label: "xor-array", path, body: { payload: encryptXorPayload([row]) } },
  ];
}

export const isAlreadyExists = (e: unknown): boolean =>
  e instanceof Error && /already\s+exist|duplicate/i.test(e.message);

export async function createVillage(f: VlcInput, ctx: Ctx): Promise<string> {
  const msg = await dpuSaveAttempts(
    "createVillage",
    attempts(P.create, toPayload(f, ctx)),
    "POST",
  );
  clearRequestMemo();
  return msg;
}

export async function updateVillage(f: VlcInput, ctx: Ctx): Promise<string> {
  const row = toPayload(f, ctx);
  let msg: string;
  try {
    msg = await dpuSaveAttempts("updateVillage", attempts(P.update, row), "PUT");
  } catch (e) {
    // some servers only accept POST on this route
    if (!(e instanceof Error) || !/error (404|405)\b/.test(e.message)) throw e;
    msg = await dpuSaveAttempts(
      "updateVillagePost",
      attempts(P.update, row),
      "POST",
    );
  }
  clearRequestMemo();
  return msg;
}

export async function putVillageStations(
  stationIds: string[],
  customStationIds: string[],
  loginId: string,
): Promise<void> {
  if (!stationIds.length) return;
  const url =
    `${PUT_VILLAGE_URL}?request=${q(stationIds.join(","))}` +
    `&customstationid=${q(customStationIds.join(","))}` +
    `&loginId=${q(loginId)}`;
  const res = await fetch(url, { method: "GET" }).catch(() => {
    throw new ApiError("Cannot reach the server. Check your connection and try again.", "network");
  });
  const text = (await res.text().catch(() => "")).trim();
  if (!res.ok)
    throw new ApiError(
      `The customer id could not be linked (error ${res.status}).`,
      "server",
    );
  if (/"success"\s*:\s*false/i.test(text))
    throw new ApiError(
      text.replace(/<[^>]*>/g, " ").slice(0, 160) ||
        "The customer id could not be linked.",
      "server",
    );
  clearRequestMemo();
}

export const assertConfigured = (mccid: string, plantid: string) => {
  if (!mccid || !plantid)
    throw new ApiError(
      "MCC id / Plant id is missing in your login record. Please sign in again.",
      "config",
    );
};