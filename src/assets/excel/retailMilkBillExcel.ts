import { excelFileName } from "./fileName";
import { oneExcelAtATime, reportPalette } from "./exporters";
import { milkLabel, milkSections, milkTypesOf, type RetailBill } from "../../services/billing/retailMilkBill.api";

export interface RetailBillExcelInfo {
  dairy: string;
  from: string; // dd-mm-yyyy
  to: string; // dd-mm-yyyy
}

type Value = string | number;
type Style = Record<string, unknown>;
interface Cell {
  v: Value;
  s: Style;
  span?: number;
}

const hex = (c: number[]) => c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("").toUpperCase();
const slashDate = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join("/") : s);
const num = (v: string): Value => (v !== "" && Number.isFinite(Number(v)) ? Number(v) : v);

/** The same grouped bill as on screen: one block per customer, a Total row per milk type, then the final totals. */
export function exportRetailMilkBillExcel(name: string, bills: RetailBill[], info: RetailBillExcelInfo): Promise<void> {
  return oneExcelAtATime(async () => {
    // imported directly: the cell colours and borders need xlsx-js-style
    const mod = await import("xlsx-js-style");
    const XLSX = mod.default ?? mod;
    const p = reportPalette();
    const edge = { style: "thin", color: { rgb: hex(p.line) } };
    const border = { top: edge, bottom: edge, left: edge, right: edge };
    const fill = (c: number[]) => ({ patternType: "solid", fgColor: { rgb: hex(c) } });
    const font = (extra: Style = {}) => ({ sz: 11, color: { rgb: hex(p.text) }, ...extra });
    const centre = { horizontal: "center", vertical: "center" };

    const title: Style = { font: font({ bold: true, sz: 16 }), alignment: centre };
    const sub: Style = { font: font({ bold: true, sz: 12 }), alignment: centre };
    const who: Style = { font: font({ bold: true }) };
    const period: Style = { font: font({ bold: true }), alignment: { horizontal: "right" } };
    const head: Style = { font: font({ bold: true, color: { rgb: hex(p.onBrand) } }), fill: fill(p.brand), border, alignment: centre };
    const cell: Style = { font: font(), border, alignment: centre };
    const total: Style = { font: font({ bold: true }), fill: fill(p.totalBg), border, alignment: centre };
    const label: Style = { font: font({ color: { rgb: hex(p.mute) } }), border };
    const value: Style = { font: font({ bold: true }), border, alignment: { horizontal: "right" } };

    const ws: Record<string, unknown> = {};
    const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];
    const heights: Array<{ hpt: number }> = [];
    let r = 0;
    let lastCol = 7;

    const row = (cells: Cell[], hpt = 18) => {
      let c = 0;
      for (const x of cells) {
        const span = x.span ?? 1;
        for (let k = 0; k < span; k++) {
          const v = k ? "" : x.v;
          ws[XLSX.utils.encode_cell({ r, c: c + k })] = typeof v === "number" ? { t: "n", v, z: "0.00", s: x.s } : { t: "s", v, s: x.s };
        }
        if (span > 1) merges.push({ s: { r, c }, e: { r, c: c + span - 1 } });
        c += span;
      }
      lastCol = Math.max(lastCol, c - 1);
      heights[r] = { hpt };
      r += 1;
    };
    /** A table row: 7 values on 8 columns, the Amt cell takes the last two. */
    const tableRow = (values: Value[], s: Style) => row(values.map((v, i) => ({ v, s, span: i === 6 ? 2 : 1 })));

    for (const b of bills) {
      row([{ v: info.dairy, s: title, span: 8 }], 24);
      row([{ v: "Retail Milk Sales Bill", s: sub, span: 8 }]);
      row([{ v: `Customer Name: ${b.party || "-"}`, s: who, span: 4 }, { v: `Date: ${info.from} To ${info.to}`, s: period, span: 4 }], 22);
      tableRow(["Date", "Milk", "Liter", "Fat", "SNF", "Rate", "Amt"], head);
      for (const sec of milkSections(b)) {
        for (const l of sec.lines) tableRow([slashDate(l.date), sec.label, l.qty, num(l.fat), num(l.snf), l.rate, l.amount], cell);
        tableRow([sec.label, "Total", sec.liter, sec.fat, sec.snf, sec.rate, sec.amount], total);
      }
      r += 1;
      const types = milkTypesOf(b);
      const pair = (text: string, n: number): Cell[] => [{ v: `${text}:`, s: label }, { v: n, s: value }];
      row([...types.flatMap((m) => pair(`${milkLabel(m)} Liter`, b.liters[m] ?? 0)), ...pair("Total Liter", b.totalLiter)]);
      row([...types.flatMap((m) => pair(`${milkLabel(m)} Amt`, b.amounts[m] ?? 0)), ...pair("Total Amt", b.totalAmount)]);
      row([
        ...types.flatMap((): Cell[] => [{ v: "", s: cell, span: 2 }]),
        { v: "Net Amt:", s: total },
        { v: b.totalAmount, s: { ...total, alignment: { horizontal: "right" } } },
      ]);
      r += 3; // gap before the next customer
    }

    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, r - 1), c: lastCol } });
    ws["!merges"] = merges;
    ws["!rows"] = heights;
    ws["!cols"] = Array.from({ length: lastCol + 1 }, () => ({ wch: 15 }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws as never, "Retail Milk Bill");
    XLSX.writeFile(wb, excelFileName(name), { compression: true });
  });
}
