import { DPU } from "../http/dpuEndpoints";
import { plantId, send, userId } from "../http/sealedPost";
import { pick, rowsFrom } from "../utils/loose";

/* Retail Milk Sale: milk sold to customers (ice-cream parlour, hotel, retail buyer). Save: AddRetailMilkSales, list: GetRetailMilkSales. */

export interface RetailSaleInput {
  partyId: string;
  date: string; // yyyy-mm-dd
  milk: "C" | "B" | "M";
  /** milk quantity in liters, sent as CanQty */
  canQty: number;
  fat: number;
  snf: number;
  clr: number;
  rate: number;
  /** canQty x rate, calculated by the page */
  amount: number;
}

/** One saved sale, as shown in the Records table. */
export interface RetailSaleRow {
  key: string;
  date: string;
  milk: string;
  partyId: string;
  party: string;
  qty: string;
  fat: string;
  snf: string;
  clr: string;
  rate: string;
  amount: string;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** POST AddRetailMilkSales (body = RetailMilkSalesRequest) */
export async function addRetailMilkSale(d: RetailSaleInput): Promise<string> {
  const body = {
    PlantId: plantId(),
    PartyId: Number(d.partyId),
    SaleDate: d.date,
    MilkType: d.milk,
    CanQty: round2(d.canQty),
    Fat: round2(d.fat),
    Snf: round2(d.snf),
    Clr: round2(d.clr),
    Rate: round2(d.rate),
    Amount: round2(d.amount),
    CreatedBy: userId(),
  };
  // Dev only: the body is encrypted on the wire, so show it here to check the values.
  if (import.meta.env.DEV) console.info("[AddRetailMilkSales] body sent:", body);
  const { message } = await send(DPU.addRetailMilkSales, body, "Retail milk sale save");
  return message || "Retail milk sale saved";
}

export interface RetailSaleFilter {
  partyId: string;
  /** "Z" = Both */
  milk: "C" | "B" | "M" | "Z";
  from: string; // yyyy-mm-dd
  to: string; // yyyy-mm-dd
}

const MILK_NAME: Record<string, string> = { C: "Cow", B: "Buffalo", M: "Mix" };

/** POST GetRetailMilkSales: PlantId comes from the login, the other four from the filter. */
export async function getRetailMilkSales(f: RetailSaleFilter): Promise<RetailSaleRow[]> {
  const body = {
    PlantId: String(plantId()),
    PartyId: f.partyId,
    MilkType: f.milk,
    FromDate: f.from,
    ToDate: f.to,
  };
  if (import.meta.env.DEV) console.info("[GetRetailMilkSales] body sent:", body);

  let reply: unknown;
  try {
    // this API takes the XOR ("DPU Encrypt") payload, not the AES one
    ({ reply } = await send(DPU.getRetailMilkSales, body, "Retail milk sale list", "xor"));
  } catch (e) {
    // "No Retail Milk Sales found." is an empty list, not a failure
    if (e instanceof Error && /^\s*no\b.*\b(found|record|data)/i.test(e.message)) return [];
    throw e;
  }

  return rowsFrom(reply).map((r, i) => {
    const milk = pick(r, ["milktype", "milk"]);
    const num = (names: string[], digits = 2) => (Number(pick(r, names)) || 0).toFixed(digits);
    return {
      key: `${pick(r, ["id", "saleid", "retailsaleid"])}-${i}`,
      date: pick(r, ["saledate", "date"]).slice(0, 10),
      milk: MILK_NAME[milk.toUpperCase()] ?? milk,
      partyId: pick(r, ["partyid"]),
      party: pick(r, ["partyname", "name"]),
      qty: num(["canqty", "qty", "quantity", "liter"]),
      fat: num(["fat"], 1),
      snf: num(["snf"], 1),
      clr: num(["clr"]),
      rate: num(["rate"]),
      amount: num(["amount", "totalamount"]),
    };
  });
}
