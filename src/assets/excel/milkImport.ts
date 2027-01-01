export const DPU_TYPES = [
  { id: "DEEP", label: "Deep DPU" },
  { id: "STIPL", label: "STIPL DPU" },
] as const;

export type DpuType = (typeof DPU_TYPES)[number]["id"];

export interface MilkImportRow {
  line: number;
  station: string;
  date: string;
  shift: string;
  farmerId: string;
  milk: string;
  fat: number;
  snf: number;
  time: string;
  water: number;
  qty: number;
  rate: number;
  amount: number;
  errors: string[];
}

type Field =
  | "station"
  | "date"
  | "shift"
  | "farmerId"
  | "milk"
  | "fat"
  | "snf"
  | "time"
  | "water"
  | "qty"
  | "rate"
  | "amount";

const ALIASES: Record<Field, string[]> = {
  station: ["station", "stationid", "vlccid", "vlcid"],
  date: ["date", "dtdate", "trdate"],
  shift: ["sft", "shift"],
  farmerId: ["farmercode", "farmerid", "code"],
  milk: ["animal", "milktype"],
  fat: ["fat"],
  snf: ["snf"],
  time: ["time"],
  water: ["wat", "water"],
  qty: ["ltr", "liter", "litre", "qty"],
  rate: ["rate", "rtpl"],
  amount: ["amount", "amt"],
};

const REQUIRED: Field[] = [
  "station",
  "date",
  "shift",
  "farmerId",
  "milk",
  "fat",
  "snf",
  "qty",
  "rate",
  "amount",
];

const norm = (s: unknown): string =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const text = (v: unknown): string => String(v ?? "").trim();

const numberOf = (v: unknown): number => {
  const t = text(v);
  return t === "" ? NaN : Number(t);
};

const pad = (n: number | string): string => String(n).padStart(2, "0");

const realDate = (y: number, m: number, d: number): string => {
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y &&
    x.getUTCMonth() === m - 1 &&
    x.getUTCDate() === d
    ? `${y}-${pad(m)}-${pad(d)}`
    : "";
};

/** dd-mm-yyyy, dd/mm/yyyy, yyyy-mm-dd or an Excel date number */
const dateOf = (v: unknown): string => {
  if (typeof v === "number") {
    const x = new Date(Math.round((Math.floor(v) - 25569) * 86400000));
    return Number.isNaN(x.getTime()) ? "" : x.toISOString().slice(0, 10);
  }
  const t = text(v);
  let m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
  if (m) return realDate(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  return m ? realDate(Number(m[1]), Number(m[2]), Number(m[3])) : "";
};

/** "13:09" or an Excel time fraction */
const timeOf = (v: unknown): string => {
  if (typeof v === "number") {
    const mins = Math.round((v % 1) * 1440) % 1440;
    return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
  }
  const m = /^(\d{1,2}):(\d{2})/.exec(text(v));
  return m && Number(m[1]) < 24 && Number(m[2]) < 60
    ? `${pad(m[1])}:${m[2]}`
    : "";
};

const milkOf = (v: unknown): string => {
  const x = norm(v);
  if (x === "c" || x === "cow") return "C";
  if (x === "b" || x === "buff" || x === "buffalo") return "B";
  if (x === "m" || x === "mix") return "M";
  return "";
};

export async function parseMilkFile(
  file: File,
  dpu: DpuType,
): Promise<MilkImportRow[]> {
  const XLSX = await import("xlsx");
  // raw: a CSV value stays as typed (otherwise 01-02-2027 could be read as 2nd January)
  const book = XLSX.read(await file.arrayBuffer(), {
    type: "array",
    raw: true,
  });
  const sheet = book.Sheets[book.SheetNames[0]!]!;
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: true,
  });

  // Both DPU types use these column names today. If a DPU sends another layout, map it here by `dpu`.
  void dpu;

  const headers = (grid[0] ?? []).map(norm);
  const at = {} as Record<Field, number>;
  (Object.keys(ALIASES) as Field[]).forEach((f) => {
    at[f] = headers.findIndex((h) => ALIASES[f].includes(h));
  });
  const missing = REQUIRED.filter((f) => at[f] < 0);
  if (missing.length)
    throw new Error(
      `These columns are missing in the file: ${missing.map((f) => ALIASES[f][0]!.toUpperCase()).join(", ")}.`,
    );

  const rows: MilkImportRow[] = [];
  grid.slice(1).forEach((cells, i) => {
    if (cells.every((c) => text(c) === "")) return;
    const get = (f: Field): unknown => (at[f] < 0 ? "" : cells[at[f]]);
    const r: MilkImportRow = {
      line: i + 2,
      station: text(get("station")),
      date: dateOf(get("date")),
      shift: text(get("shift")).charAt(0).toUpperCase(),
      farmerId: text(get("farmerId")),
      milk: milkOf(get("milk")),
      fat: numberOf(get("fat")),
      snf: numberOf(get("snf")),
      time: timeOf(get("time")),
      water: numberOf(get("water")) || 0,
      qty: numberOf(get("qty")),
      rate: numberOf(get("rate")),
      amount: numberOf(get("amount")),
      errors: [],
    };
    if (!r.station) r.errors.push("Station is empty");
    if (!r.date) r.errors.push("Wrong date");
    if (r.shift !== "M" && r.shift !== "E")
      r.errors.push("Shift must be M or E");
    if (!/^\d+$/.test(r.farmerId) || Number(r.farmerId) < 1)
      r.errors.push("Wrong farmer code");
    if (!r.milk) r.errors.push("Animal must be C, B or M");
    if (!(r.qty > 0)) r.errors.push("Wrong Ltr");
    if (!(r.fat > 0)) r.errors.push("Wrong Fat");
    if (!(r.snf > 0)) r.errors.push("Wrong SNF");
    if (!(r.rate >= 0)) r.errors.push("Wrong rate");
    if (!(r.amount >= 0)) r.errors.push("Wrong amount");
    rows.push(r);
  });
  return rows;
}
