import { titleCase } from "../../lib/titleCase";
import { DPU } from "../http/dpuEndpoints";
import { plantId, send, userId } from "../http/sealedPost";
import { isObj, pick } from "../utils/loose";
import type { Party, PartyType } from "../../data/dispatch";

/* Milk Purchase Party: AddMilkPurchaseParty (save). */

export interface PartyInput {
  /** T = Tanker party, C = Customer */
  type: PartyType;
  name: string;
  mobile: string;
  email: string;
  address: string;
}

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
export async function addMilkPurchaseParty(
  p: PartyInput,
): Promise<{ message: string; party: Party }> {
  const body = {
    PlantId: plantId(),
    // saved with the first letter of every word in capitals
    PartyName: titleCase(p.name),
    PartyType: p.type, // T = Tanker, C = Customer (the backend column is still to be confirmed)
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
  return {
    message: message || "Party added",
    party: {
      id: idFromReply(reply),
      type: p.type,
      name: body.PartyName,
      mobile: body.MobileNo,
      email: body.Email,
      address: body.Address,
    },
  };
}
