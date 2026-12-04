import { dpuReadEncrypted } from "../http/dpu";
import { DPU } from "../http/dpuEndpoints";
import { pick, pickLike, rowsFrom, type Obj } from "../utils/loose";
import type { Center } from "../mappers/center.mapper.ts";

const ID_KEYS = [
  "vlccid",
  "vlcid",
  "vlccode",
  "centerid",
  "centreid",
  "villageid",
  "dcsid",
  "dcscode",
  "id",
  "code",
];
const NAME_KEYS = [
  "villagename",
  "vlccname",
  "vlcname",
  "centername",
  "centrename",
  "dcsname",
  "name",
  "village",
];

export const cleanCentreName = (n: string): string =>
  n
    .replace(/\s*\|\s*[\w-]*\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

const ROUTE_ID_KEYS = [
  "routeid",
  "routecode",
  "routeno",
  "route",
  "routesupervisorid",
  "mccid",
  "plantid",
];
const ROUTE_NAME_KEYS = [
  "routename",
  "routetitle",
  "routedesc",
  "mccname",
  "plantname",
];
const NAME_NOT = [
  "route",
  "mcc",
  "plant",
  "agent",
  "farmer",
  "user",
  "union",
  "society",
  "bank",
  "branch",
  "dairy",
  "file",
  "login",
  "contact",
];
const STATION_KEYS = [
  "customstationid",
  "stationid",
  "stationcode",
  "stationno",
  "station",
];


const customFromName = (n: string): string => {
  const i = n.lastIndexOf("|");
  return i < 0 ? "" : n.slice(i + 1).trim();
};


function sharedNames(rows: Obj[]): Set<string> {
  const idsOf = new Map<string, Set<string>>();
  for (const row of rows) {
    const id = pick(row, ID_KEYS);
    const n = cleanCentreName(pick(row, NAME_KEYS)).toLowerCase();
    if (!id || !n) continue;
    const set = idsOf.get(n) ?? new Set<string>();
    set.add(id);
    idsOf.set(n, set);
  }
  const out = new Set<string>();
  for (const [n, ids] of idsOf) if (ids.size > 1) out.add(n);
  return out;
}


function centreName(row: Obj, shared: Set<string>): string {
  const own = cleanCentreName(
    pick(row, NAME_KEYS) || pickLike(row, ["name"], NAME_NOT),
  );
  const place = cleanCentreName(pick(row, ["villageagentaddress"]));
  const generic = !own || shared.has(own.toLowerCase());
  return generic && place ? place : own;
}

export function parseCenters(json: unknown): Center[] {
  const out: Center[] = [];
  const rows = rowsFrom(json);
  const shared = sharedNames(rows);
  for (const row of rows) {
    const id = pick(row, ID_KEYS);
    if (!id || out.some((c) => c.id === id)) continue;

    const name = centreName(row, shared);
    out.push({
      id,
      name,
      label: name || id,
      routeId: pick(row, ROUTE_ID_KEYS) || undefined,
      routeName: pick(row, ROUTE_NAME_KEYS) || undefined,
      stationId:
        pick(row, STATION_KEYS) ||
        customFromName(pick(row, ["customvillagename"])) ||
        undefined,
      raw: row,
    });
  }
  return out;
}


const MAX_IDS_PER_CALL = 120;
const PARALLEL_CALLS = 4;

export async function getDpuCenter(
  id: string,
  param: "id" | "stationid" | "userid" | "mccid" = "id",
): Promise<unknown> {
  
  const field =
    param === "id"
      ? "Id"
      : param === "stationid"
        ? "StationId"
        : param === "userid"
          ? "UserId"
          : "MccId";
  const call = (value: string) =>
    dpuReadEncrypted("FarmerCollectionDpu", DPU.farmerCollectionDpu, {
      [field]: value,
    });

  const ids =
    param === "id" || param === "stationid"
      ? id.split(/[,;\s]+/).filter(Boolean)
      : [];
  if (ids.length <= MAX_IDS_PER_CALL) return call(id);

  const chunks: string[] = [];
  for (let i = 0; i < ids.length; i += MAX_IDS_PER_CALL)
    chunks.push(ids.slice(i, i + MAX_IDS_PER_CALL).join(","));

  const replies: Obj[][] = chunks.map(() => []);
  let next = 0;
  let failed = 0;
  let firstError: unknown;
  const worker = async () => {
    while (next < chunks.length) {
      const mine = next++;
      try {
        replies[mine] = rowsFrom(await call(chunks[mine]));
      } catch (e) {
        failed++;
        firstError ??= e;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL_CALLS, chunks.length) }, worker),
  );
  if (failed === chunks.length && firstError) throw firstError;
  if (failed)
    console.warn(
      `[centres] ${failed} of ${chunks.length} centre calls failed; the list may be incomplete`,
    );
  return replies.flat();
}


export const getCenter = (id: string): Promise<unknown> => getDpuCenter(id);