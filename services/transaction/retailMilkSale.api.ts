import { DPU } from "../http/dpuEndpoints";
import { plantId, send, userId } from "../http/sealedPost";

/* Retail Milk Sale: milk sold to customers (ice-cream parlour, hotel, retail buyer). Save: AddRetailMilkSales. */

export interface RetailSaleInput {
  partyId: string;
  date: string; // yyyy-mm-dd
  shift: "M" | "E";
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
  shift: string;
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
