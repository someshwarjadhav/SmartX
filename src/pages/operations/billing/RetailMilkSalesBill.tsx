import type * as React from "react";
import { Fragment, useEffect, useRef, useState } from "react";
import { Search, Wallet } from "lucide-react";
import { Card, CardHeader } from "../../../components/operations/ui/Card";
import { Button } from "../../../components/operations/ui/Button";
import { Field, Input, Select } from "../../../components/operations/ui/Fields";
import { PastDateInput } from "../../../components/operations/ui/PastDateInput";
import { ReportPager } from "../../../components/operations/ui/ReportPager";
import { MilkLoader } from "../../../components/operations/MilkLoader";
import { CardTitle, ReportBar, Reveal, type BarKind } from "../../../components/operations/ReportKit";
import { validateDateRange, validatePastLimit } from "../../../lib/dateRange";
import { friendlyError } from "../../../lib/friendlyError";
import { todayISO } from "../../../lib/portal/format";
import { DEFAULT_PAGE_SIZE } from "../../../lib/portal/global";
import { filterRows } from "../../../lib/tableSearch";
import { titleCase } from "../../../lib/titleCase";
import { downloadRetailMilkBills, printRetailMilkBills } from "../../../lib/portal/retailMilkBillPrint";
import { exportExcel, type ExportTable } from "../../../assets/excel/exporters";
import { getSession } from "../../../services/session";
import { getBrandLogo } from "../../../lib/brandLogo";
import { loadPartiesOfType } from "../../../services/transaction/tankerDispatch.api";
import type { Party } from "../../../data/dispatch";
import {
  buildRetailBills,
  getRetailMilkSalesBill,
  milkLabel,
  milkSections,
  milkTypesOf,
  reading,
  type RetailBill,
  type RetailBillLine,
} from "../../../services/billing/retailMilkBill.api";

const dmy = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join("-") : s);

const slashDate = (s: string) => dmy(s).replace(/-/g, "/");

/** The 10-day period of a date: 1-10, 11-20, 21-end of month. */
function period(date: string): { from: string; to: string } {
  const day = Number(date.slice(8, 10));
  const ym = date.slice(0, 8);
  const last = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate();
  const [s, e] = day <= 10 ? [1, 10] : day <= 20 ? [11, 20] : [21, last];
  return { from: `${ym}${String(s).padStart(2, "0")}`, to: `${ym}${String(e).padStart(2, "0")}` };
}

const HEAD = "border border-line bg-soft px-2 py-1.5 text-center font-bold";
const CELL = "border border-line px-2 py-1.5 text-center";
const BOX = "flex items-center justify-between gap-2 border-b border-r border-line px-3 py-1.5";

const Box: React.FC<{ label: string; value: number; strong?: boolean }> = ({ label, value, strong }) => (
  <div className={BOX}>
    <span className={strong ? "font-bold text-mute" : "text-mute"}>{label}:</span>
    <b>{value.toFixed(2)}</b>
  </div>
);

const BillCard: React.FC<{ bill: RetailBill; range: string }> = ({ bill, range }) => {
  const types = milkTypesOf(bill);
  // Cow, Buff, Mix and Total in one row on a wide screen
  const columns = { "--cols": types.length + 1 } as React.CSSProperties;
  return (
    <article className="mx-auto w-full max-w-[860px] overflow-hidden rounded-2xl border border-line bg-panel">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-line px-4 py-2.5 text-sm">
        <p><span className="font-bold">Customer Name:</span> <span className="font-semibold">{titleCase(bill.party) || "—"}</span></p>
        <p><span className="font-bold">Date:</span> <span className="tnum">{range}</span></p>
      </div>
      <div className="space-y-3 p-3">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-[13px] tnum">
            <thead>
              <tr>{["Date", "Milk", "Liter", "Fat", "SNF", "Rate", "Amt"].map((h) => <th key={h} className={HEAD}>{h}</th>)}</tr>
            </thead>
            {milkSections(bill).map((s) => (
              <tbody key={s.milk}>
                {s.lines.map((l, i) => (
                  <tr key={i}>
                    <td className={CELL}>{slashDate(l.date)}</td>
                    <td className={CELL}>{s.label}</td>
                    <td className={CELL}>{l.qty.toFixed(2)}</td>
                    <td className={CELL}>{reading(l.fat)}</td>
                    <td className={CELL}>{reading(l.snf)}</td>
                    <td className={CELL}>{l.rate.toFixed(2)}</td>
                    <td className={CELL}>{l.amount.toFixed(2)}</td>
                  </tr>
                ))}
                <tr className="bg-soft font-bold">
                  <td className={CELL}>{s.label}</td>
                  <td className={CELL}>Total</td>
                  <td className={CELL}>{s.liter.toFixed(2)}</td>
                  <td className={CELL}>{s.fat.toFixed(2)}</td>
                  <td className={CELL}>{s.snf.toFixed(2)}</td>
                  <td className={CELL}>{s.rate.toFixed(2)}</td>
                  <td className={CELL}>{s.amount.toFixed(2)}</td>
                </tr>
              </tbody>
            ))}
          </table>
        </div>
        <div style={columns} className="grid grid-cols-2 border-l border-t border-line text-[13px] tnum md:grid-flow-col md:grid-cols-[repeat(var(--cols),minmax(0,1fr))] md:grid-rows-3">
          {types.map((m) => (
            <Fragment key={m}>
              <Box label={`${milkLabel(m)} Liter`} value={bill.liters[m] ?? 0} />
              <Box label={`${milkLabel(m)} Amt`} value={bill.amounts[m] ?? 0} />
              <div className="hidden border-b border-r border-line md:block" />
            </Fragment>
          ))}
          <Box label="Total Liter" value={bill.totalLiter} strong />
          <Box label="Total Amt" value={bill.totalAmount} strong />
          <div className={`${BOX} col-span-2 bg-soft md:col-span-1`}>
            <span className="font-bold text-mute">Net Amt:</span>
            <b className="text-base">{bill.totalAmount.toFixed(2)}</b>
          </div>
        </div>
      </div>
    </article>
  );
};

type Status = "idle" | "loading" | "ready" | "error";

const RetailMilkSalesBill: React.FC = () => {
  const [parties, setParties] = useState<Party[]>([]);
  const [partyId, setPartyId] = useState("");
  const [from, setFrom] = useState(() => period(todayISO()).from);
  const [to, setTo] = useState(() => period(todayISO()).to);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<RetailBillLine[]>([]);
  const [applied, setApplied] = useState({ from: "", to: "" });
  const [needle, setNeedle] = useState("");
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [page, setPage] = useState(1);
  const ticket = useRef(0);

  useEffect(() => {
    getBrandLogo();
    let live = true;
    loadPartiesOfType("C")
      .then((list) => live && setParties(list.filter((p) => p.id)))
      .catch((e) => live && setNote((e instanceof Error && e.message) || "The customer list could not be loaded. All customers can still be shown."));
    return () => {
      live = false;
    };
  }, []);

  const nameOf = (id: string) => parties.find((p) => String(p.id) === id)?.name ?? "";
  // the customer is picked on screen: the API returns every customer of the plant
  const wanted = nameOf(partyId).trim().toLowerCase();
  const shownLines = lines
    .map((l) => (l.party ? l : { ...l, party: nameOf(l.partyId) }))
    .filter((l) => !partyId || (l.partyId ? l.partyId === partyId : l.party.trim().toLowerCase() === wanted));
  const bills = filterRows(buildRetailBills(shownLines), needle, (b) => [
    b.party,
    b.totalLiter.toFixed(2),
    b.totalAmount.toFixed(2),
    ...b.lines.flatMap((l) => [dmy(l.date), l.milk]),
  ]);
  const safePage = Math.min(page, Math.max(1, Math.ceil(bills.length / pageSize)));
  const visible = bills.slice((safePage - 1) * pageSize, safePage * pageSize);
  const ready = status === "ready" && bills.length > 0;
  const range = `${dmy(applied.from)} To ${dmy(applied.to)}`;

  /** A changed filter removes the old bill (and drops a running request): it shows again only after Show Record. */
  const reset = () => {
    ticket.current += 1;
    setStatus("idle");
    setLines([]);
    setNeedle("");
    setNote("");
    setPage(1);
  };

  /** A new From date selects the end of its 10-day period. */
  const pickFrom = (value: string) => {
    reset();
    setFrom(value);
    if (/^[12]\d{3}-\d{2}-\d{2}$/.test(value)) setTo(period(value).to);
  };

  const show = async () => {
    setNote("");
    const rangeError = validateDateRange(from, to) ?? validatePastLimit(from);
    const mine = ++ticket.current;
    if (rangeError) {
      setStatus("error");
      setError(rangeError);
      return;
    }
    setStatus("loading");
    setPage(1);
    setLines([]);
    try {
      const list = await getRetailMilkSalesBill(from, to);
      if (mine !== ticket.current) return;
      setLines(list);
      setApplied({ from, to });
      setStatus("ready");
    } catch (e) {
      if (mine !== ticket.current) return;
      setStatus("error");
      setError(e instanceof Error ? e.message : "The bill could not be loaded.");
    }
  };

  /** Plain table (one row per sale, Total row at the end), the same style as the Excel of the other pages. */
  const excelTable = (name: string): ExportTable => ({
    filename: name,
    title: "Retail Milk Sales",
    columns: [
      { header: "Customer Id" },
      { header: "Customer Name" },
      { header: "Date" },
      { header: "Milk" },
      { header: "Liter", type: "num2", total: "sum" },
      { header: "Fat", type: "num2", total: { wavg: 4 } },
      { header: "SNF", type: "num2", total: { wavg: 4 } },
      { header: "Rate", type: "num2", total: { ratio: [8, 4] } },
      { header: "Amount", type: "num2", total: "sum" },
    ],
    rows: bills.flatMap((b) => {
      const id = b.partyId || String(parties.find((p) => p.name.trim().toLowerCase() === b.party.trim().toLowerCase())?.id ?? "");
      return milkSections(b).flatMap((s) =>
        s.lines.map((l) => [id, titleCase(b.party), dmy(l.date), s.label, l.qty, Number(l.fat) || 0, Number(l.snf) || 0, l.rate, l.amount]),
      );
    }),
  });

  const run = (kind: BarKind) => {
    if (!ready) return;
    setNote("");
    const name = `retail-milk-bill-${applied.from}-to-${applied.to}`;
    const info = { dairy: getSession()?.mccName || "SmartX Dairy", from: dmy(applied.from), to: dmy(applied.to) };
    if (kind === "print") {
      if (!printRetailMilkBills(bills, info)) setNote("Allow pop-ups in your browser to print the bill.");
    } else if (kind === "pdf") {
      downloadRetailMilkBills(bills, info, name)
        .catch(() => setNote("The bill PDF could not be created. Please try again."));
    } else {
      exportExcel(excelTable(name.replace("-bill-", "-table-")))
        .catch(() => setNote("The Excel file could not be created. Please try again."));

    }
  };

  return (
    <div className="min-w-0 space-y-4">
      <Reveal>
        <h1 className="font-display text-3xl font-extrabold leading-tight sm:text-[2rem]">Retail Milk Sales Bill</h1>
        <p className="mt-1 text-mute">Choose the customer and dates, then press Show Record.</p>
      </Reveal>

      <Reveal delay={0.05}>
        <Card>
          <CardHeader title={<CardTitle icon={Wallet}>Customer Bill</CardTitle>} />
          <div className="grid gap-x-4 gap-y-3 px-5 pb-5 pt-3 sm:grid-cols-2 sm:px-6 sm:pb-6 xl:grid-cols-4">
            <Field label="Customer Name">
              <Select value={partyId} onChange={(e) => {
                  reset();
                  setPartyId(e.target.value);
                }}>
                <option value="">All customers</option>
                {/* "id - name", in id order, the same as Retail Milk Sale */}
                {[...parties]
                  .sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }))
                  .map((p) => <option key={p.id} value={String(p.id)}>{`${p.id} - ${titleCase(p.name)}`}</option>)}
              </Select>
            </Field>
            <Field label="From Date">
              <PastDateInput type="date" value={from} onChange={(e) => pickFrom(e.target.value)} />
            </Field>
            <Field label="To Date">
              <Input type="date" value={to} min={from} onChange={(e) => {
                  reset();
                  setTo(e.target.value);
                }} />
            </Field>
            <div className="flex items-end">
              <Button className="w-full" icon={<Search size={16} />} loading={status === "loading"} onClick={show}>
                Show Record
              </Button>
            </div>
          </div>
        </Card>
      </Reveal>

      <Reveal delay={0.1}>
        <Card>
          <ReportBar
            count={bills.length}
            disabled={!ready}
            kinds={["print", "pdf", "xls"]}
            labels={{ print: "Print Bill", pdf: "PDF Export", xls: "Excel Export" }}
            onExport={run}
            left={
              <div className="flex flex-wrap items-center gap-3">
                <div className="w-48 max-w-full">
                  <Input
                    placeholder="Search any column"
                    aria-label="Search bills"
                    value={needle}
                    disabled={status !== "ready"}
                    onChange={(e) => {
                      setNeedle(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <span className="font-bold">Result per page:</span>
                  <div className="w-24">
                    <Select
                      value={String(pageSize)}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setPage(1);
                      }}
                    >
                      {[10, 25, 50, 100, 250].map((n) => <option key={n} value={n}>{n}</option>)}
                    </Select>
                  </div>
                </label>
              </div>
            }
          />
          {note && <p className="px-6 pt-3 text-sm text-danger">{friendlyError(note)}</p>}
          {status === "loading" && <div className="p-6"><MilkLoader label="Loading customer bills…" /></div>}
          {status === "error" && <p className="px-6 py-10 text-center text-sm text-danger">{friendlyError(error)}</p>}
          {status === "idle" && <p className="px-6 py-10 text-center text-sm text-mute">Select a customer and dates, then press Show Record.</p>}
          {status === "ready" && bills.length === 0 && <p className="px-6 py-10 text-center text-sm text-mute">No sale found for this customer and these dates.</p>}
          {ready && (
            <div className="space-y-4 p-4 sm:p-5">
              {visible.map((b) => <BillCard key={b.key} bill={b} range={range} />)}
            </div>
          )}
          {ready && <ReportPager total={bills.length} page={safePage} size={pageSize} onPage={setPage} />}
        </Card>
      </Reveal>
    </div>
  );
};

export default RetailMilkSalesBill;
