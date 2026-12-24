import { milkLabel, milkSections, milkTypesOf, reading, type RetailBill } from "../../services/billing/retailMilkBill.api";
import { reportPalette } from "../../assets/excel/exporters";
import { brandImgHtml, getBrandLogo, loadLogoPixels, type LogoPixels } from "../brandLogo";

export interface RetailBillPrintInfo {
  dairy: string;
  from: string; // dd-mm-yyyy
  to: string; // dd-mm-yyyy
}

const esc = (v: string | number) =>
  String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

const dmy = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join("-") : s);

const slashDate = (s: string) => dmy(s).replace(/-/g, "/");

/** The totals block: one column for each milk type, then the final totals. ["", ""] is an empty box. */
function summaryRows(b: RetailBill): Array<Array<[string, string]>> {
  const types = milkTypesOf(b);
  return [
    [...types.map((m): [string, string] => [`${milkLabel(m)} Liter`, (b.liters[m] ?? 0).toFixed(2)]), ["Total Liter", b.totalLiter.toFixed(2)]],
    [...types.map((m): [string, string] => [`${milkLabel(m)} Amt`, (b.amounts[m] ?? 0).toFixed(2)]), ["Total Amt", b.totalAmount.toFixed(2)]],
    [...types.map((): [string, string] => ["", ""]), ["Net Amt", b.totalAmount.toFixed(2)]],
  ];
}

/** Short bills go two on a page; a long one gets its own page. */
function sheets(bills: RetailBill[], html: (b: RetailBill) => string): string {
  const short = (b: RetailBill) => b.lines.length + milkSections(b).length <= 9;
  const out: string[] = [];
  for (let n = 0; n < bills.length; n++) {
    const a = bills[n]!;
    const next = bills[n + 1];
    const pair = next && short(a) && short(next);
    out.push(`<div class="sheet">${html(a)}${pair ? html(next) : ""}</div>`);
    if (pair) n++;
  }
  return out.join("");
}

function billHtml(b: RetailBill, i: RetailBillPrintInfo, logo: LogoPixels | null): string {
  const brand = getBrandLogo();
  const sections = milkSections(b)
    .map((s) => {
      const rows = s.lines
        .map((l) => `<tr><td>${esc(slashDate(l.date))}</td><td>${esc(s.label)}</td><td>${l.qty.toFixed(2)}</td><td>${esc(reading(l.fat))}</td><td>${esc(reading(l.snf))}</td><td>${l.rate.toFixed(2)}</td><td>${l.amount.toFixed(2)}</td></tr>`)
        .join("");
      return `<tbody>${rows}<tr class="tot"><td>${esc(s.label)}</td><td>Total</td><td>${s.liter.toFixed(2)}</td><td>${s.fat.toFixed(2)}</td><td>${s.snf.toFixed(2)}</td><td>${s.rate.toFixed(2)}</td><td>${s.amount.toFixed(2)}</td></tr></tbody>`;
    })
    .join("");
  const summary = summaryRows(b)
    .map((row) => `<tr>${row.map(([label, value]) => (label ? `<td${label === "Net Amt" ? ' class="net"' : ""}><span>${esc(label)}:</span><b>${value}</b></td>` : "<td></td>")).join("")}</tr>`)
    .join("");
  return `<section class="bill">
  <header>
    <div>${logo ? `<img src="${logo.data}" alt="" style="display:block;height:56px;max-width:150px;object-fit:contain">` : brandImgHtml(brand, 56, 150)}</div>
    <div class="ttl"><h1>${esc(i.dairy)}</h1><p>Retail Milk Sales Bill</p></div>
    <div></div>
  </header>
  <div class="who"><span><b>Customer:</b> ${esc(b.party || "-")}</span><span><b>Bill Period:</b> ${esc(i.from)} To ${esc(i.to)}</span></div>
  <div class="scroll"><table>
    <thead><tr><th>Date</th><th>Milk</th><th>Liter</th><th>Fat</th><th>SNF</th><th>Rate</th><th>Amt</th></tr></thead>
    ${sections}
  </table></div>
  <div class="scroll"><table class="sum"><tbody>${summary}</tbody></table></div>
  <div class="sign"><span>Center Incharge Signature</span><span>Customer Signature</span></div>
</section>`;
}

// same look as the VLC Milk Bill print
const CSS = `
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; padding: 20px; color: #0b1a3d; background: #eef3fc; font: 12px/1.45 Inter, "Segoe UI", sans-serif; }
  .toolbar { text-align: right; max-width: 900px; margin: 0 auto 14px; }
  .toolbar button { cursor: pointer; padding: 9px 20px; border: 1px solid #cddbf3; border-radius: 10px; background: #fff; color: #0b1a3d; font-weight: 700; }
  .bill { max-width: 900px; margin: 0 auto 22px; padding: 18px; background: #fff; border: 1px solid #cddbf3; border-radius: 18px; break-inside: avoid; }
  header { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; margin-bottom: 12px; padding: 14px 20px; border: 1px solid #bcd0f7; border-bottom: 4px solid #2563eb; border-radius: 16px; background: linear-gradient(120deg, #eaf1ff 0%, #dbe8ff 60%, #cfe0ff 100%); }
  .ttl { text-align: center; } h1 { margin: 0; font-size: 21px; } .ttl p { margin: 3px 0 0; color: #5b6b8f; }
  .who { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
  .who span { padding: 4px 11px; border: 1px solid #cddbf3; border-radius: 999px; background: #f1f5fe; }
  .who b { color: #2563eb; }
  .scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 6px 9px; border: 1px solid #cddbf3; text-align: center; }
  th { background: #2563eb; color: #fff; }
  thead { display: table-header-group; } tr { break-inside: avoid; }
  .tot td { font-weight: 800; background: #e3ecfd; }
  .sum { margin-top: 12px; table-layout: fixed; break-inside: avoid; }
  .sum span { float: left; color: #5b6b8f; } .sum b { float: right; } .sum .net { background: #e3ecfd; }
  .sign { display: flex; justify-content: space-between; gap: 40px; margin-top: 40px; color: #5b6b8f; }
  .sign span { flex: 1; padding-top: 5px; border-top: 1px dashed #5b6b8f; text-align: center; }
  @media screen and (max-width: 600px) {
    body { padding: 10px; font-size: 11px; }
    .bill { padding: 10px; }
    header { grid-template-columns: auto 1fr; gap: 8px; }
    .scroll table { min-width: 560px; }
    .toolbar button { width: 100%; }
    .sign { gap: 16px; }
  }
  @page { size: A4 portrait; margin: 10mm; }
  @media print {
    body { padding: 0; background: #fff; font-size: 11px; } .toolbar { display: none; } .scroll { overflow: visible; }
    .sheet { break-after: page; } .sheet:last-child { break-after: auto; }
    .bill { border: 0; padding: 0; margin: 0; } .bill + .bill { margin-top: 14px; padding-top: 14px; border-top: 1px dashed #5b6b8f; }
    header { margin-bottom: 10px; padding: 6px 12px; } h1 { font-size: 17px; }
    th, td { padding: 3px 6px; } .sum { margin-top: 8px; } .sign { margin-top: 26px; }
  }
`;

/** Opens the bills in a new tab; printing (or Ctrl+P -> Save as PDF) is done there. False = pop-up blocked. */
export function printRetailMilkBills(bills: RetailBill[], info: RetailBillPrintInfo): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  // the tab is opened at once (else the browser blocks it) and filled when the logo is ready
  w.document.write("<p>Preparing the bill…</p>");
  void loadLogoPixels(getBrandLogo())
    .catch(() => null)
    .then((logo) => {
      w.document.open();
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Retail Milk Sales Bill</title><style>${CSS}</style></head><body>
      <div class="toolbar"><button type="button" onclick="window.print()">Print Bill</button></div>
      ${sheets(bills, (b) => billHtml(b, info, logo))}
      </body></html>`);
      w.document.close();
      w.focus();
    });
  return true;
}

/** Saves the same bills as a PDF file: two short bills on one A4 page, a long bill on a page of its own. */
export async function downloadRetailMilkBills(bills: RetailBill[], info: RetailBillPrintInfo, filename: string): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const theme = reportPalette();
  const logo = await loadLogoPixels(getBrandLogo());
  const M = 40;
  const TOP = 22; // just below the blue bar
  const BOTTOM = 22;
  const GAP = 30; // between two bills of one page
  const SIGN = 48; // room of the signature lines below the totals

  type Doc = InstanceType<typeof jsPDF>;
  const lastY = (doc: Doc) => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const styles = { fontSize: 9, cellPadding: 3, textColor: theme.text, lineColor: theme.line, lineWidth: 0.5, halign: "center" as const };
  const headStyles = { fillColor: theme.brand, textColor: theme.onBrand, lineColor: theme.brand, lineWidth: 0.5 };

  /** Draws one bill from y downwards and returns where it ends. */
  const draw = (doc: Doc, b: RetailBill, y: number): number => {
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    doc.setTextColor(...theme.text);
    doc.setDrawColor(...theme.text);
    if (logo) {
      const k = Math.min(110 / logo.w, 38 / logo.h);
      doc.addImage(logo.data, logo.format, M, y, logo.w * k, logo.h * k);
    }
    doc.setFont("helvetica", "bold").setFontSize(14);
    doc.text(info.dairy, W / 2, y + 13, { align: "center" });
    doc.setFontSize(10);
    doc.text("Retail Milk Sales Bill", W / 2, y + 28, { align: "center" });
    doc.setFontSize(9);
    doc.text(`Customer: ${b.party || "-"}`, M, y + 54);
    doc.text(`Bill Period: ${info.from} To ${info.to}`, W - M, y + 54, { align: "right" });

    const body: string[][] = [];
    const totalRows = new Set<number>();
    milkSections(b).forEach((sec) => {
      sec.lines.forEach((l) => body.push([slashDate(l.date), sec.label, l.qty.toFixed(2), reading(l.fat), reading(l.snf), l.rate.toFixed(2), l.amount.toFixed(2)]));
      totalRows.add(body.length);
      body.push([sec.label, "Total", sec.liter.toFixed(2), sec.fat.toFixed(2), sec.snf.toFixed(2), sec.rate.toFixed(2), sec.amount.toFixed(2)]);
    });
    autoTable(doc, {
      startY: y + 62,
      margin: { left: M, right: M, top: TOP, bottom: BOTTOM },
      theme: "grid",
      styles,
      headStyles,
      rowPageBreak: "avoid",
      head: [["Date", "Milk", "Liter", "Fat", "SNF", "Rate", "Amt"]],
      body,
      didParseCell: (d) => {
        if (d.section === "body" && totalRows.has(d.row.index)) {
          d.cell.styles.fillColor = theme.totalBg;
          d.cell.styles.fontStyle = "bold";
        }
      },
    });

    // the totals and the signatures stay together: a new page when both do not fit
    const summary = summaryRows(b);
    let start = lastY(doc) + 8;
    if (start + summary.length * 17 + SIGN > H - BOTTOM) {
      doc.addPage();
      start = TOP;
    }
    autoTable(doc, {
      startY: start,
      margin: { left: M, right: M, top: TOP, bottom: BOTTOM },
      theme: "grid",
      styles: { ...styles, halign: "left" },
      body: summary.map((row) => row.map(([label, value]) => (label ? `${label}: ${value}` : ""))),
      didParseCell: (d) => {
        if (d.column.index === milkTypesOf(b).length) d.cell.styles.fontStyle = "bold";
      },
    });

    const line = lastY(doc) + 34;
    doc.setDrawColor(...theme.text);
    doc.setLineWidth(0.6);
    doc.setFont("helvetica", "normal").setFontSize(9);
    doc.line(M, line, M + 170, line);
    doc.line(W - M - 170, line, W - M, line);
    doc.text("Center Incharge Signature", M + 85, line + 11, { align: "center" });
    doc.text("Customer Signature", W - M - 85, line + 11, { align: "center" });
    return line + SIGN - 34;
  };

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  let y = TOP;
  let onPage = 0; // bills already on this page

  bills.forEach((b) => {
    // the height is found by drawing the bill once on a very tall scrap page
    const height = draw(new jsPDF({ unit: "pt", format: [W, 14000] }), b, TOP) - TOP;
    if (onPage && (onPage === 2 || y + GAP + height > H - BOTTOM)) {
      doc.addPage();
      y = TOP;
      onPage = 0;
    }
    if (onPage) {
      // dashed line to cut the two bills apart
      doc.setDrawColor(...theme.line);
      doc.setLineDashPattern([4, 3], 0);
      doc.line(M, y + GAP / 2, W - M, y + GAP / 2);
      doc.setLineDashPattern([], 0);
      y += GAP;
    }
    const first = doc.getNumberOfPages();
    y = draw(doc, b, y);
    // a bill that ran over to more pages shares its last page with nothing
    onPage = doc.getNumberOfPages() > first ? 2 : onPage + 1;
  });

  // the blue bar on top of every page, as in the Report PDFs
  for (let n = 1; n <= doc.getNumberOfPages(); n++) {
    doc.setPage(n);
    doc.setFillColor(...theme.brand);
    doc.rect(0, 0, W, 8, "F");
  }

  doc.save(`${filename}.pdf`);
}
