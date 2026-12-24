import { DPU } from "../http/dpuEndpoints";
import { plantId, send } from "../http/sealedPost";
import { isObj, norm, pick, rowsFrom, type Obj } from "../utils/loose";

/* Retail Milk Sales Bill: POST GetRetailMilkSalesBill { plantid, fromdate, todate }. It returns every customer of the plant. */

export interface RetailBillLine {
  partyId: string;
  party: string;
  date: string; // yyyy-mm-dd, "" when the reply has no date
  milk: string; // Cow | Buffalo | Mix
  qty: number;
  fat: string;
  snf: string;
  rate: number;
  amount: number;
}

export interface RetailBill {
  key: string;
  partyId: string;
  party: string;
  lines: RetailBillLine[];
  liters: Record<string, number>;
  amounts: Record<string, number>;
  totalLiter: number;
  totalAmount: number;
}

export const MILK_TYPES = ["Cow", "Buffalo", "Mix"] as const;
const MILK_NAME: Record<string, string> = { C: "Cow", COW: "Cow", B: "Buffalo", BUFF: "Buffalo", BUFFALO: "Buffalo", M: "Mix", MIX: "Mix" };

const QTY = ["canqty", "qty", "quantity", "liter", "litre", "liters", "ltr", "totalliter", "totalqty"];
const AMOUNT = ["amount", "totalamount", "amt", "totalamt"];

/** A reply may group the sales under each customer: the customer fields are copied onto every sale. */
function flatten(rows: Obj[], parent: Obj = {}): Obj[] {
  return rows.flatMap((row) => {
    const own: Obj = { ...parent };
    let children: Obj[] = [];
    let grouped = false;
    for (const [k, v] of Object.entries(row)) {
      if (!Array.isArray(v)) {
        own[k] = v;
        continue;
      }
      grouped = true;
      // the list name gives the milk type (cowdata ...) when a sale does not carry its own
      const name = norm(k);
      const milk = name.startsWith("cow") ? "Cow" : name.startsWith("buf") ? "Buffalo" : name.startsWith("mix") ? "Mix" : "";
      children = children.concat(v.filter(isObj).map((c) => (milk && !pick(c, ["milktype", "milk"]) ? { ...c, milktype: milk } : c)));
    }
    // a customer whose lists are all empty has no sale
    if (!children.length) return grouped ? [] : [own];
    // totals of the customer must not be read as the values of a single sale
    const head = Object.fromEntries(Object.entries(own).filter(([k]) => ![...QTY, ...AMOUNT].includes(norm(k))));
    return flatten(children, head);
  });
}

const isoDate = (s: string): string => {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return iso[0];
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(s);
  return dmy ? `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}` : s;
};

const toNum = (s: string): number => Number(s.replace(/,/g, "")) || 0;

export function parseRetailBillLines(reply: unknown): RetailBillLine[] {
  const rows = flatten(rowsFrom(reply));
  const lines: RetailBillLine[] = [];
  for (const r of rows) {
    const qtyText = pick(r, QTY);
    const amountText = pick(r, AMOUNT);
    if (!qtyText && !amountText) continue;
    const milk = pick(r, ["milktype", "milk"]);
    const qty = toNum(qtyText);
    const rate = toNum(pick(r, ["rate"]));
    lines.push({
      partyId: pick(r, ["partyid", "customerid"]),
      party: pick(r, ["partyname", "customername", "name"]),
      date: isoDate(pick(r, ["saledate", "date", "entrydate"])),
      milk: MILK_NAME[milk.toUpperCase()] ?? milk,
      qty,
      fat: pick(r, ["fat"]),
      snf: pick(r, ["snf"]),
      rate,
      amount: amountText ? toNum(amountText) : Math.round(qty * rate * 100) / 100,
    });
  }
  // rows came back but none could be read: say so, never show it as "no sale"
  if (rows.length && !lines.length) {
    throw new Error("The bill reply is in a format this page cannot read. Please share the API response with the developer.");
  }
  return lines;
}

/** One bill per customer, lines in date order. */
export function buildRetailBills(lines: RetailBillLine[]): RetailBill[] {
  const byId = new Map<string, RetailBill>();
  for (const l of lines) {
    const key = l.partyId || l.party.trim().toLowerCase();
    const bill = byId.get(key) ?? { key, partyId: l.partyId, party: l.party, lines: [], liters: {}, amounts: {}, totalLiter: 0, totalAmount: 0 };
    bill.party ||= l.party;
    bill.lines.push(l);
    bill.liters[l.milk] = (bill.liters[l.milk] ?? 0) + l.qty;
    bill.amounts[l.milk] = (bill.amounts[l.milk] ?? 0) + l.amount;
    bill.totalLiter += l.qty;
    bill.totalAmount += l.amount;
    byId.set(key, bill);
  }
  const bills = [...byId.values()];
  bills.forEach((b) => b.lines.sort((a, c) => a.date.localeCompare(c.date) || a.milk.localeCompare(c.milk)));
  return bills.sort((a, b) => a.party.localeCompare(b.party));
}

/** One section of the bill: the sales of one milk type with its total row. */
export interface MilkSection {
  milk: string;
  label: string; // as printed on the bill: Cow | Buff | Mix
  lines: RetailBillLine[];
  liter: number;
  amount: number;
  fat: number; // Fat, SNF and Rate of the total row are plain averages of the rows, as on the Farmer Bill
  snf: number;
  rate: number;
}

export const milkLabel = (milk: string): string => (milk === "Buffalo" ? "Buff" : milk || "Other");

const average = (values: Array<string | number>): number => {
  const nums = values.filter((v) => v !== "").map(Number).filter(Number.isFinite);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
};

/** Cow, Buff, Mix in this order. A milk type outside these gets its own section, so the totals always tally. */
export function milkTypesOf(bill: RetailBill): string[] {
  const known: readonly string[] = MILK_TYPES;
  return [...known, ...Object.keys(bill.liters).filter((m) => !known.includes(m))];
}

export function milkSections(bill: RetailBill): MilkSection[] {
  return milkTypesOf(bill).flatMap((milk) => {
    const lines = bill.lines.filter((l) => l.milk === milk);
    if (!lines.length) return [];
    return [{
      milk,
      label: milkLabel(milk),
      lines,
      liter: bill.liters[milk] ?? 0,
      amount: bill.amounts[milk] ?? 0,
      fat: average(lines.map((l) => l.fat)),
      snf: average(lines.map((l) => l.snf)),
      rate: average(lines.map((l) => l.rate)),
    }];
  });
}

/** Fat / SNF with two decimals; an empty or non-number value stays as it came. */
export const reading = (v: string): string => (v !== "" && Number.isFinite(Number(v)) ? Number(v).toFixed(2) : v);

export async function getRetailMilkSalesBill(from: string, to: string): Promise<RetailBillLine[]> {
  const body = { plantid: String(plantId()), fromdate: from, todate: to };
  if (import.meta.env.DEV) console.info("[GetRetailMilkSalesBill] body sent:", body);

  let reply: unknown;
  try {
    ({ reply } = await send(DPU.getRetailMilkSalesBill, body, "Retail milk sales bill", "xor"));
  } catch (e) {
    // "No Retail Milk Sales found." is an empty bill, not a failure
    if (e instanceof Error && /^\s*no\b.*\b(found|record|data)/i.test(e.message)) return [];
    throw e;
  }
  if (import.meta.env.DEV) console.info("[GetRetailMilkSalesBill] reply:", reply);
  return parseRetailBillLines(reply);
}
