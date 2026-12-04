import { getSession } from "../session";
import { ApiError, EmptyReplyError } from "../http/errors";
import { GLOBALS } from "../../lib/portal/global";
import { dpuWrite } from "../http/dpu";
import AES from "crypto-js/aes";
import Base64 from "crypto-js/enc-base64";
import Utf8 from "crypto-js/enc-utf8";
import { lib } from "crypto-js/core";
import { encryptPayload, encryptXorPayload } from "../../lib/portal/crypto";
import { isObj, pick } from "../utils/loose";
import { DPU } from "../http/dpuEndpoints";
import type { DispatchType, Party } from "../../data/dispatch";

/** Plant id given by the login. No silent default: a wrong plant would save into another plant. */
const plantId = (): number => {
  const id = Number(String(GLOBALS.plantid ?? "").trim());
  if (!Number.isFinite(id) || id <= 0)
    throw new ApiError("Plant id not found. Please log in again.", "auth");
  return id;
};

/** Id of the logged in user, sent as CreatedBy. */
const userId = (): number => {
  const id = Number(String(GLOBALS.userid ?? "").trim());
  if (!Number.isFinite(id) || id <= 0)
    throw new ApiError("Please log in again.", "auth");
  return id;
};

const authHeaders = (): Record<string, string> => {
  const token = getSession()?.token;
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

/** AES-128-CBC with the IV in front of the cipher text: base64(iv + cipher). */
const encryptIvPrefixed = (value: unknown): string => {
  const secret = String(import.meta.env.VITE_ENCRYPTION_KEY ?? "")
    .trim()
    .replace(/^(['"])(.*)\1$/, "$2")
    .trim();
  const iv = lib.WordArray.random(16);
  const enc = AES.encrypt(JSON.stringify(value), Utf8.parse(secret), { iv });
  return iv.concat(enc.ciphertext).toString(Base64);
};

/**
 * The server answers "Invalid encrypted payload." when the body is not in the layout it expects.
 * The field is always `Payload` (plain JSON gets "The Payload field is required"); only the way the
 * value is encrypted differs. Each layout is tried in order and the one that works is remembered.
 * A refused layout stores nothing, so trying the next one can never create a duplicate.
 */
const LAYOUTS: Array<{ name: string; body: (v: unknown) => unknown }> = [
  { name: "aes", body: (v) => ({ Payload: encryptPayload(v) }) },
  { name: "xor", body: (v) => ({ Payload: encryptXorPayload(v) }) },
  { name: "aes-iv-first", body: (v) => ({ Payload: encryptIvPrefixed(v) }) },
];
// Only "the server could not decrypt this layout" moves on to the next layout.
// Any other answer (for example a real validation message) is shown as it is.
const REFUSED = /invalid\s*encrypted|decrypt|payload field is required/i;
let winner = "";

const post = async (path: string, value: unknown): Promise<unknown> => {
  const ordered = [
    ...LAYOUTS.filter((l) => l.name === winner),
    ...LAYOUTS.filter((l) => l.name !== winner),
  ];
  const said: string[] = [];
  for (const l of ordered) {
    try {
      const reply = await dpuWrite(
        path,
        {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(l.body(value)),
        },
        1,
      );
      checkSaved(reply, "Save");
      winner = l.name;
      return reply;
    } catch (e) {
      const refused =
        e instanceof ApiError &&
        e.kind === "server" &&
        REFUSED.test(e.message);
      if (!refused) throw e;
      said.push(`${l.name}: ${e.message.replace(/\s+/g, " ").slice(0, 50)}`);
    }
  }
  throw new ApiError(`Server refused every layout. ${said.join(" | ")}`, "server");
};

/** Throws when the server says the save failed, else returns its message. */
const checkSaved = (reply: unknown, what: string): string => {
  if (typeof reply === "string") {
    const t = reply.trim();
    if (/^(error|fail|exception)/i.test(t)) throw new ApiError(t, "server");
    return t;
  }
  if (!isObj(reply)) return "";
  const ok = reply.Success ?? reply.success ?? reply.status ?? reply.Status;
  const msg = String(reply.Message ?? reply.message ?? "").trim();
  if (ok === false || String(ok).toLowerCase() === "false")
    throw new ApiError(msg || `${what} failed.`, "server");
  return msg;
};

const send = async (
  path: string,
  value: unknown,
  what: string,
): Promise<{ message: string; reply: unknown }> => {
  try {
    const reply = await post(path, value);
    return { message: checkSaved(reply, what), reply };
  } catch (e) {
    // A save is sent once. An empty reply means the server took it.
    if (e instanceof EmptyReplyError) return { message: "", reply: null };
    throw e;
  }
};

/* ---------------- Milk Purchase Party ---------------- */

export interface PartyInput {
  name: string;
  mobile: string;
  email: string;
  address: string;
}

/** Parties added in this session: they fill the Party combo of the Tanker Dispatch form. */
let knownParties: Party[] = [];
export const getKnownParties = (): Party[] => knownParties;

const idFromReply = (reply: unknown): string => {
  if (typeof reply === "number") return String(reply);
  if (typeof reply === "string") return /^\d+$/.test(reply.trim()) ? reply.trim() : "";
  if (!isObj(reply)) return "";
  const own = pick(reply, ["partyid", "id", "newid", "insertedid"]);
  if (own) return own;
  const inner = reply.data ?? reply.Data ?? reply.result ?? reply.Result;
  return inner === undefined ? "" : idFromReply(inner);
};

/** POST AddMilkPurchaseParty */
export async function addMilkPurchaseParty(p: PartyInput): Promise<string> {
  const body = {
    PlantId: plantId(),
    PartyName: p.name.trim(),
    MobileNo: p.mobile.trim(),
    Email: p.email.trim(),
    Address: p.address.trim(),
    CreatedBy: userId(),
  };
  const { message, reply } = await send(
    DPU.addMilkPurchaseParty,
    body,
    "Party save",
  );
  const id = idFromReply(reply);
  knownParties = [
    ...knownParties,
    {
      id,
      name: body.PartyName,
      mobile: body.MobileNo,
      email: body.Email,
      address: body.Address,
    },
  ].sort((a, b) => a.name.localeCompare(b.name));
  return message || "Party added";
}

/* ---------------- Tanker Dispatch ---------------- */

export interface DispatchInput {
  partyId: string;
  date: string; // yyyy-mm-dd
  shift: "M" | "E";
  milk: "C" | "B" | "M";
  type: DispatchType;
  canQty: number;
  fat: number;
  snf: number;
  clr: number;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** POST AddTankerDispatch */
export async function addTankerDispatch(d: DispatchInput): Promise<string> {
  const body = {
    PlantId: plantId(),
    PartyId: Number(d.partyId),
    DispatchDate: d.date,
    Shift: d.shift,
    MilkType: d.milk,
    DispatchType: d.type,
    CanQty: round2(d.canQty),
    Fat: round2(d.fat),
    Snf: round2(d.snf),
    Clr: round2(d.clr),
    CreatedBy: userId(),
  };
  const { message } = await send(
    DPU.addTankerDispatch,
    body,
    "Dispatch save",
  );
  return message || "Dispatch saved";
}
