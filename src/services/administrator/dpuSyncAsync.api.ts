import {
  clearRequestMemo,
  gatewayText,
  listOf,
  parseGatewayText,
} from "../http/client";
import { openDpuReply } from "../http/dpu";
import { DPU_HOST } from "../http/dpuEndpoints";
import { environment } from "../config";
import { getSession } from "../session";
import { ApiError, EmptyReplyError } from "../http/errors";
import {
  isObj,
  pick,
  pickValue,
  rowsFrom,
  type Obj,
} from "../utils/loose";

const BASE = `${DPU_HOST}/api/Login`;


const LIST_URL = `${BASE}/FarmerMaster`;

const UPDATE_URLS = [`${environment.staticIP}/home/UpdateFarmerBuff`];
let workingUpdateUrl: string | null = null;

const authHeaders = (): Record<string, string> => {
  const token = getSession()?.token;
  return token ? { Authorization: `Bearer ${token}` } : {};
};

const q = encodeURIComponent;

export const SYNC_FIELDS = {
  farmerId: ["farmerid", "farmer", "farmercode", "memberid", "id"],
  farmerName: ["farmername", "name", "membername"],

  
  sync: ["farmerbuff"],
};

export interface SyncMember {
  id: string;
  name: string;

  synced: boolean;

  // true only when the list reply has the farmerbuff column
  flagKnown: boolean;
}

const isOn = (v: unknown): boolean => {
  if (typeof v === "boolean") return v;
  const t = String(v ?? "").trim();
  return Number(t) === 1 || t.toLowerCase() === "true";
};

// only the server value decides the tick; nothing saved on this browser is mixed in
function readSync(raw: Obj): { on: boolean; known: boolean } {
  const v = pickValue(raw, SYNC_FIELDS.sync);
  return { on: isOn(v), known: v !== undefined };
}

function toList(json: unknown): Obj[] {
  if (isObj(json)) {
    const ok = json.Success ?? json.success;
    if (ok === false) {
      const message = String(json.Message ?? json.message ?? "").trim();
      if (!message || /no\s*(record|data|farmer)/i.test(message)) return [];
      throw new ApiError(message, "server");
    }
  }
  try {
    return listOf<Obj>(json).filter(isObj);
  } catch {
    return rowsFrom(json);
  }
}

export async function getSyncMembers(villageId: string): Promise<SyncMember[]> {
  clearRequestMemo();

  const text = await gatewayText(
    LIST_URL,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
      },
      body: JSON.stringify({ VillageIds: villageId }),
      cache: "no-store",
    },
    1,
    true,
  );
  const list = toList(openDpuReply(parseGatewayText(text), 0, true));

  return list
    .map((raw): SyncMember => {
      const s = readSync(raw);
      return {
        id: pick(raw, SYNC_FIELDS.farmerId),
        name: pick(raw, SYNC_FIELDS.farmerName),
        synced: s.on,
        flagKnown: s.known,
      };
    })
    .filter((m) => m.id);
}

export async function updateSyncMembers(
  villageId: string,
  farmerIds: string[],
): Promise<void> {
  const qs = `?villageid=${q(villageId)}&farmerids=${q(farmerIds.join(","))}`;
  const urls = workingUpdateUrl
    ? [workingUpdateUrl, ...UPDATE_URLS.filter((u) => u !== workingUpdateUrl)]
    : UPDATE_URLS;
  let text = "";
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i]!;
    try {
      text = await gatewayText(
        url + qs,
        {
          method: "GET",
          headers: url.startsWith(BASE) ? authHeaders() : {},
          cache: "no-store",
        },
        0,
        true,
      );
      workingUpdateUrl = url;
      break;
    } catch (e) {
      const notFound =
        e instanceof ApiError && /error (404|405)\b/.test(e.message);
      if (!notFound) throw e;
      if (i === urls.length - 1) {
        throw new ApiError(
          "The update API (UpdateFarmerBuff) was not found (404) on: " +
            urls.join(" , ") +
            ". Ask the backend team for the exact UpdateFarmerBuff URL on the DPU server and put it in UPDATE_URLS in dpuSyncAsync.api.ts.",
          "server",
        );
      }
    }
  }
  clearRequestMemo();

  let json: unknown;
  try {
    json = openDpuReply(parseGatewayText(text), 0, true);
  } catch (e) {
    if (e instanceof EmptyReplyError) return;

    const t = text.trim();
    if (t && !t.startsWith("<") && !/^(error|fail|exception)/i.test(t)) return;
    throw e;
  }
  if (isObj(json)) {
    const ok = json.Success ?? json.success;
    if (ok === false) {
      throw new ApiError(
        String(json.Message ?? json.message ?? "").trim() ||
          "The server could not update the Sync/Async status.",
        "server",
      );
    }
  } else if (
    typeof json === "string" &&
    /^(error|fail|exception)/i.test(json.trim())
  ) {
    throw new ApiError(json.trim(), "server");
  }
}