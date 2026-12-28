import type { CollectionEntry } from "../data/farmerCollection";
import { getBrandLogo } from "./brandLogo";

export const usesDairyCsv = (): boolean => {
  const key = getBrandLogo()?.key;
  return key === "numax" || key === "nutrymist";
};

const HEAD = "DATE,Shfit,CENTRE ID,milktype,QTY KG,FATE,LR,TEM";
const TEMPERATURE = 84;

const MILK: Record<string, string> = { cow: "cm", buffalo: "bm", mix: "mm" };

const num = (n: number | undefined): number =>
  Number.isFinite(n) ? Math.round((n as number) * 100) / 100 : 0;

const cell = (v: string | number): string => {
  const t = String(v);
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

const dmy = (iso: string): string =>
  iso.slice(0, 10).split("-").reverse().join("/");

export function buildDairyCsv(rows: CollectionEntry[]): string {
  const lines = rows.map((r) =>
    [
      dmy(r.date),
      r.shift === "Morning" ? "AM" : "PM",
      r.stationCode || r.stationId,
      MILK[r.kind] ?? r.kind,
      num(r.kg && r.kg > 0 ? r.kg : r.litres * 1.03),
      num(r.fat),
      num(r.clr),
      TEMPERATURE,
    ]
      .map(cell)
      .join(","),
  );
  return [HEAD, ...lines].join("\r\n") + "\r\n";
}

export function dairyCsvName(from: string, to: string, shift: string): string {
  const d = (iso: string) => dmy(iso).replace(/\//g, "-");
  const range = from === to ? d(from) : `${d(from)}_to_${d(to)}`;
  const part = shift === "Morning" ? "_am" : shift === "Evening" ? "_pm" : "";
  return `${range}${part}.csv`;
}

export function downloadDairyCsv(text: string, filename: string): void {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
