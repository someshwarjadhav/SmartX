import { ApiError, EmptyReplyError } from "../http/errors";
import { dpuWrite } from "../http/dpu";
import { DPU } from "../http/dpuEndpoints";
import { authHeaders, plantId, send, userId } from "../http/sealedPost";
import { encryptPayload, encryptXorPayload } from "../../lib/portal/crypto";
import { pick, rowsFrom } from "../utils/loose";
import type { DispatchType, Party } from "../../data/dispatch";

/* Tanker Dispatch page: MilkPurchaseParties (party list for the combo) and AddTankerDispatch (save). */

const partyOf = (r: Record<string, unknown>): Party => ({
  id: pick(r, ["partyid", "id", "party_id"]),
  name: pick(r, ["partyname", "name", "party"]),
  mobile: pick(r, ["mobileno", "mobile", "phone"]),
  email: pick(r, ["email", "emailid"]),
  address: pick(r, ["address", "city"]),
});

/**
 * MilkPurchaseParties (list of the login's plant, only for the Party combo of this page).
 * POST /Login/MilkPurchaseParties needs a body (the plant id is the condition). The way the body is
 * sealed is not known yet, so a few styles are tried in turn (a read, so trying again is harmless)
 * and the one that works is remembered.
 */
const STYLES: Array<{ name: string; body: (plant: number) => unknown }> = [
  { name: "aes", body: (n) => ({ Payload: encryptPayload({ PlantId: n }) }) },
  { name: "xor", body: (n) => ({ Payload: encryptXorPayload({ PlantId: n }) }) },
  { name: "plain", body: (n) => ({ PlantId: n }) },
];
let working = "";

export async function loadMilkPurchaseParties(): Promise<Party[]> {
  const plant = plantId();
  const ordered = [
    ...STYLES.filter((s) => s.name === working),
    ...STYLES.filter((s) => s.name !== working),
  ];
  const said: string[] = [];
  for (const style of ordered) {
    try {
      const reply = await dpuWrite(
        DPU.milkPurchaseParties,
        {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(style.body(plant)),
        },
        1,
      );
      working = style.name;
      return rowsFrom(reply)
        .map(partyOf)
        .filter((p) => p.name)
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (e) {
      if (e instanceof EmptyReplyError) {
        working = style.name;
        return [];
      }
      said.push(
        `${style.name}: ${(e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 70)}`,
      );
    }
  }
  throw new ApiError(`Party list failed. ${said.join(" | ")}`, "server");
}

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
