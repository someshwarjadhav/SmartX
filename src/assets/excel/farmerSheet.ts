import type { CollectionEntry } from "../../data/farmerCollection";
import type { ColType, ExportTable } from "./exporters";
import { fmtDateLong, fmtDateDots, time24 } from "../../lib/format";

/* Plant wise Excel sheet, shared by Farmer Collection and Farmerwise Collection. */

const r2 = (n: number): number => Math.round(n * 100) / 100;
const r2Fixed = (n: number): number => Number(n.toFixed(2));
export const KIND_TEXT: Record<string, string> = {
  cow: "Cow",
  buffalo: "Buffalo",
  mix: "Mix",
};

interface SheetCol {
  header: string;
  total?: "sum" | "wavg" | "ratio";
  num?: boolean;
  value: (r: CollectionEntry) => string | number;
}

const SHEET_COLS: Record<string, SheetCol> = {
  station: { header: "Station Id", value: (r) => r.stationCode || r.stationId },
  date: { header: "Date", value: (r) => fmtDateLong(r.date) },
  shift: { header: "Shift", value: (r) => (r.shift === "Morning" ? "M" : "E") },
  kind: { header: "Milk Type", value: (r) => KIND_TEXT[r.kind] ?? r.kind },
  farmerId: { header: "Farmer Id", value: (r) => r.farmerId },
  name: { header: "Name", value: (r) => r.farmerRaw ?? r.farmer },
  litres: { header: "Liter", total: "sum", num: true, value: (r) => r.litres },
  kg: {
    header: "Kg",
    total: "sum",
    num: true,
    value: (r) => (r.kg && r.kg > 0 ? r.kg : r2(r.litres * 1.03)),
  },
  fat: { header: "Fat", total: "wavg", num: true, value: (r) => r.fat },
  snf: { header: "Snf", total: "wavg", num: true, value: (r) => r.snf },
  clr: { header: "Clr", total: "wavg", num: true, value: (r) => r.clr ?? 0 },
  water: {
    header: "Water",
    total: "wavg",
    num: true,
    value: (r) => r.water ?? 0,
  },
  time: { header: "Time", value: (r) => r.time },
  rate: { header: "Rate", total: "ratio", num: true, value: (r) => r.rate },
  amount: { header: "Amount", total: "sum", num: true, value: (r) => r.amount },
  branch: { header: "BranchId", value: (r) => r.branchId || "1" },
  stationName: {
    header: "Station Name",
    value: (r) => r.centreRaw || r.centre || r.village || "",
  },
  kgFat: {
    header: "Kg Fat",
    total: "sum",
    num: true,
    value: (r) => r2Fixed((r.litres * r.fat) / 100),
  },
  kgSnf: {
    header: "Kg Snf",
    total: "sum",
    num: true,
    value: (r) => r2Fixed((r.litres * r.snf) / 100),
  },
  collDate: { header: "Collection Date", value: (r) => fmtDateDots(r.date) },
  collTime: { header: "Collection Time", value: (r) => time24(r.time) },
  sampleNo: { header: "Sample No", value: (r) => r.sampleNo ?? "" },
};

export const NEW_ORDER = [
  "station",
  "date",
  "shift",
  "kind",
  "farmerId",
  "name",
  "litres",
  "kg",
  "fat",
  "snf",
  "clr",
  "water",
  "time",
  "rate",
  "amount",
  "branch",
  "stationName",
  "kgFat",
  "kgSnf",
  "collDate",
  "collTime",
  "sampleNo",
];
export const OLD_ORDER = [
  "date",
  "farmerId",
  "name",
  "litres",
  "kg",
  "fat",
  "snf",
  "clr",
  "water",
  "kind",
  "time",
  "station",
  "shift",
  "rate",
  "amount",
  "branch",
  "stationName",
  "kgFat",
  "kgSnf",
  "collDate",
  "collTime",
  "sampleNo",
];

const asNumber = (v: string | number): number => {
  const n =
    typeof v === "number" ? v : Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? r2(n) : 0;
};

const PLAIN_INT = /^(0|[1-9]\d{0,14})$/;
const ID_COLS = new Set(["farmerId", "branch", "sampleNo"]);

export function sheetTable(
  order: string[],
  rows: CollectionEntry[],
  filename: string,
  numType: ColType,
  withTotal: boolean,
  exactFileName = false,
  title = "Farmer collection",
): ExportTable {
  const cols = order
    .map((k) => SHEET_COLS[k])
    .filter((c): c is SheetCol => !!c);
  const keyOf = (c: SheetCol): string =>
    order.find((k) => SHEET_COLS[k] === c) ?? "";
  const at = (key: string): number =>
    cols.findIndex((c) => c.header === SHEET_COLS[key]?.header);
  const litres = at("litres");
  const amount = at("amount");
  const asText = !withTotal;
  const idCol = cols.map(
    (c) =>
      ID_COLS.has(keyOf(c)) &&
      rows.every((r) => {
        const v = String(c.value(r) ?? "").trim();
        return v === "" || PLAIN_INT.test(v);
      }),
  );
  return {
    filename,
    ...(exactFileName ? { exactFileName: true } : {}),
    ...(withTotal ? {} : { noTotals: true }),
    title,
    columns: cols.map((c, i) => ({
      header: c.header,
      ...(asText
        ? c.num
          ? { align: "right" as const }
          : {}
        : c.num
          ? { type: numType }
          : idCol[i]
            ? { type: "id" as ColType }
            : {}),
      ...(!withTotal
        ? {}
        : c.total === "sum"
          ? { total: "sum" as const }
          : c.total === "wavg"
            ? { total: { wavg: litres } }
            : c.total === "ratio"
              ? { total: { ratio: [amount, litres] as [number, number] } }
              : {}),
    })),
    rows: rows.map((r) =>
      cols.map((c, i) => {
        if (asText)
          return c.num
            ? asNumber(c.value(r)).toFixed(2)
            : String(c.value(r) ?? "");
        return c.num
          ? asNumber(c.value(r))
          : idCol[i]
            ? String(c.value(r) ?? "").trim() === ""
              ? ""
              : Number(String(c.value(r)).trim())
            : c.value(r);
      }),
    ),
  };
}
