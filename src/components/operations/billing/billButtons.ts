import type { BarKind } from "../ReportKit";

/* One set of export buttons (same order, name and colour) for every Billing tab. */
export const BILL_KINDS: BarKind[] = ["print", "download", "xls", "csv"];
export const BILL_LABELS: Partial<Record<BarKind, string>> = {
  print: "Print Bill",
  download: "Download PDF",
  xls: "Excel Export",
  csv: "CSV",
};
