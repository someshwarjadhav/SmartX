import { useDraft } from "../../../hooks/useDraft";
import { validateDateRange, validatePastLimit } from "../../../lib/dateRange";
import type * as React from "react";
import { useMemo, useRef, useState } from "react";
import { Landmark, Search } from "lucide-react";
import { Card, CardHeader } from "../../../components/operations/ui/Card";
import { Button } from "../../../components/operations/ui/Button";
import { Field, Input } from "../../../components/operations/ui/Fields";
import { PastDateInput } from "../../../components/operations/ui/PastDateInput";
import { MultiSelect } from "../../../components/operations/ui/MultiSelect";
import { ReportPager } from "../../../components/operations/ui/ReportPager";
import { EmptyState } from "../../../components/operations/EmptyState";
import { MilkLoader } from "../../../components/operations/MilkLoader";
import {
  CardTitle,
  ReportBar,
  ReportPage,
  Reveal,
  type ExportKind,
} from "../../../components/operations/ReportKit";
import { ErrorBlock } from "../../../components/operations/Widget";
import { useCentreOptions } from "../../../hooks/useCentres";
import { usePlantScope } from "../../../hooks/usePlantScope";
import { PlantSelectField } from "../../../components/operations/ReportFilters";
import { useToast } from "../../../context/ToastContext";
import { DEFAULT_PAGE_SIZE, GLOBALLABELS } from "../../../lib/portal/global";
import { nf, todayISO } from "../../../lib/portal/format";
import { cn } from "../../../lib/portal/cn";
import {
  exportCSV,
  exportExcel,
  exportPDF, downloadTablePDF,
  type ExportCol,
} from "../../../assets/excel/portalExport";
import { exportBansiPaymentExcel } from "../../../assets/excel/bansiPaymentExcel";
import { excelLayout } from "../../../assets/excel/bansiExcel";
import {
  getBankPaymentSummary,
  BANK_PAY_TYPES,
  type BankPayResult,
  type BankPayRow,
  type BankPayType,
} from "../../../services/billing/bankPaymentSummary.api.ts";
import { clipTitle } from "../../../lib/clipTitle";
import { filterRows } from "../../../lib/tableSearch";

const dmy = (s: string) => s.split("-").reverse().join("-");
const f2 = (n: number) => n.toFixed(2);
const sum = (rows: BankPayRow[], pick: (r: BankPayRow) => number) =>
  rows.reduce((a, r) => a + pick(r), 0);

type Status = "idle" | "loading" | "ready" | "error";

const TH =
  "whitespace-nowrap border-b border-line bg-soft/70 px-3 py-3 text-xs font-semibold text-mute";
const TD = "whitespace-nowrap border-b border-line/70 px-3 py-2.5 tnum";

const BankPaymentSummary: React.FC = () => {
  const toast = useToast();
  const today = todayISO();
  const centres = useCentreOptions(true);

  const { plantOptions, plant, setPlant, belongs } = usePlantScope();
  const plantCentres = centres.filter((c) => belongs(c.id));

  const [type, ] = useState<BankPayType>("farmer");
  const [picked, setPicked] = useDraft<string[]>("picked", []);
  const [from, setFrom] = useDraft("from", today);
  const [to, setTo] = useDraft("to", today);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState<BankPayResult | null>(null);
  const [applied, setApplied] = useState({
    type: "farmer" as BankPayType,
    from: "",
    to: "",
    vlcs: [] as string[],
  });
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [page, setPage] = useState(1);
  const [needle, setNeedle] = useDraft("needle", "");
  const ticket = useRef(0);

  const idLabel = "Id";
  const allRows = result?.rows ?? [];
  const multi = applied.vlcs.length > 1;

  const labelOf = (id: string) => centres.find((c) => c.id === id)?.label ?? id;

  const rows = useMemo(
    () =>
      filterRows(allRows, needle, (r) => [
        labelOf(r.vlcId),
        r.id,
        r.name,
        r.bankName,
        r.accountNo,
        r.ifsc,
        r.contact,
        r.billAmount,
        r.remaining,
        r.deduction,
        ...Object.values(r.heads),
        r.totalAdditions,
        r.totalDeductions,
        r.payable,
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allRows, needle, centres],
  );
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * pageSize, current * pageSize);
  const ready = status === "ready" && allRows.length > 0;

  // one column per head of the reply, in the order the API sends them
  const heads = useMemo(
    () => [...new Set(allRows.flatMap((r) => Object.keys(r.heads)))],
    [allRows],
  );
  const amounts: Array<{ header: string; value: (r: BankPayRow) => number }> = [
    { header: "Bill Amount", value: (r) => r.billAmount },
    { header: "Remaining", value: (r) => r.remaining },
    { header: "Deduction", value: (r) => r.deduction },
    ...heads.map((h) => ({ header: h, value: (r: BankPayRow) => r.heads[h] ?? 0 })),
    { header: "Total Additions", value: (r) => r.totalAdditions },
    { header: "Total Deductions", value: (r) => r.totalDeductions },
    { header: "Final Payable Bill", value: (r) => r.payable },
  ];
  const texts: Array<{ header: string; value: (r: BankPayRow) => string }> = [
    { header: "Bank Name", value: (r) => r.bankName },
    { header: "Account No", value: (r) => r.accountNo },
    { header: "IFSC", value: (r) => r.ifsc },
    { header: "Contact", value: (r) => r.contact },
  ];
  const totals = amounts.map((a) => sum(rows, a.value));

  const changePlant = (p: string) => {
    setPlant(p);
    setPicked((s) => s.filter((id) => belongs(id, p)));
  };

  const submit = async () => {
    if (!picked.length) return;
    const rangeError = validateDateRange(from, to) ?? validatePastLimit(from);
    if (rangeError) return;
    const mine = ++ticket.current;
    const ids = plantCentres
      .map((c) => c.id)
      .filter((id) => picked.includes(id));
    setStatus("loading");
    setError("");
    setPage(1);
    try {
      const r = await getBankPaymentSummary(type, from, to, ids);
      if (mine !== ticket.current) return;
      setResult(r);
      setApplied({ type, from, to, vlcs: ids });
      setStatus("ready");
      if (r.rows.length === 0 && r.failed.length === 0)
        toast("Please freeze Milk Bill Process !", "info");
    } catch (e) {
      if (mine !== ticket.current) return;
      setResult(null);
      setStatus("error");
      setError(
        e instanceof Error
          ? e.message
          : "The payment summary could not be loaded.",
      );
    }
  };

  const cols: Array<ExportCol<BankPayRow>> = [
    ...(multi
      ? [{ header: "VLC", value: (r: BankPayRow) => labelOf(r.vlcId) }]
      : []),
    { header: idLabel, value: (r) => r.id },
    { header: "Name", value: (r) => r.name },
    ...texts,
    ...amounts.map((a) => ({
      header: a.header,
      value: (r: BankPayRow) => f2(a.value(r)),
    })),
  ];

  const run = (kind: ExportKind) => {
    if (!ready) return;
    const name = `${applied.type}-bank-payment-summary-${applied.from}-to-${applied.to}`;
    if (kind === "csv") {
      exportCSV(name, cols, rows, { idsAsText: true });
      toast("CSV file downloaded");
    } else if (kind === "xls") {
      if (excelLayout() === "bansi") {
        exportBansiPaymentExcel<BankPayRow>({
          rows,
          from: applied.from,
          to: applied.to,
          fileLabel: "Bank Payment Summary",
          centreOf: (r) => r.vlcId,
          idOf: (r) => r.id,
          nameOf: (r) => r.name,
          centreLabel: (id: string) =>
            centres.find((c) => c.id === id)?.plainLabel ?? labelOf(id),
          texts,
          cols: amounts.map((a) => ({ ...a, agg: "sum" as const, dec: 2 as const })),
          weightIndex: 0,
        })
          .then(() => toast("XLS file downloaded"))
          .catch(() => toast("The Excel file could not be created", "error"));
        return;
      }
      exportExcel(name, cols, rows, {
        idsAsText: true,
      });
      toast("XLS file downloaded");
    } else {
      const lead = cols.length - amounts.length;
      const pdf: Parameters<typeof exportPDF>[3] = {
        subtitle: `Bank Payment Summary · ${dmy(applied.from)} To ${dmy(applied.to)}`,
        meta: [
          ["Type", BANK_PAY_TYPES.find((t) => t.id === applied.type)?.label ?? ""],
          ["VLC", applied.vlcs.map(labelOf).join(", ")],
        ],
        summary: [
          { label: "Farmers", value: String(total) },
          { label: "Bill Amount", value: f2(sum(rows, (r) => r.billAmount)) },
          { label: "Total Deductions", value: f2(sum(rows, (r) => r.totalDeductions)) },
          { label: "Final Payable Bill", value: f2(sum(rows, (r) => r.payable)), tone: "ok" },
        ],
        totals: [
          { text: "Total", span: lead, align: "left" },
          ...totals.map((v) => ({ text: f2(v) })),
        ],
        compact: true,
        landscape: true,
      };
      if (kind === "pdf") {
        downloadTablePDF(name, cols, rows, pdf)
          .then(() => toast("PDF downloaded"))
          .catch(() => toast("The PDF could not be created", "error"));
        return;
      }
      exportPDF(name, cols, rows, pdf);
      toast("Print dialog opened");
    }
  };

  return (
    <ReportPage title="Bank Payment Summary">
      <Reveal delay={0.05}>
        <Card>
          <CardHeader
            title={<CardTitle icon={Landmark}>Milk Payment</CardTitle>}
          />
          <div className="grid gap-x-4 gap-y-4 px-5 pb-5 pt-4 sm:px-6 sm:pb-6 md:grid-cols-2 lg:grid-cols-4">
            <PlantSelectField
              value={plant}
              onChange={changePlant}
              options={plantOptions}
            />
            <Field label={GLOBALLABELS.vlcName}>
              <MultiSelect
                options={plantCentres}
                value={picked}
                onChange={setPicked}
                placeholder="Select VLC"
              />
            </Field>
            <Field label={GLOBALLABELS.fromDate}>
              <PastDateInput
                type="date"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>
            <Field label={GLOBALLABELS.toDate}>
              <PastDateInput
                type="date"
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
              />
            </Field>
            <div className="md:col-span-2 lg:col-span-5">
              <Button
                className="w-full"
                icon={<Search size={16} />}
                loading={status === "loading"}
                disabled={!picked.length}
                onClick={() => void submit()}
              >
                Submit
              </Button>
            </div>
          </div>
        </Card>
      </Reveal>

      <Reveal delay={0.1}>
        <Card>
          <ReportBar
            count={total}
            pager={{
              page: current,
              size: pageSize,
              onSize: (n) => {
                setPageSize(n);
                setPage(1);
              },
            }}
            disabled={!ready || total === 0}
            kinds={["xls", "pdf", "print", "csv"]}
            onExport={run}
            left={
              <div className="w-56 max-w-full">
                <Input
                  icon={<Search size={16} />}
                  placeholder="Search any column"
                  aria-label="Search payment summary"
                  value={needle}
                  onChange={(e) => {
                    setNeedle(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
            }
          />

          {status === "loading" && (
            <div className="p-6">
              <MilkLoader label="Loading payment summary…" />
            </div>
          )}
          {status === "error" && (
            <ErrorBlock message={error} onRetry={() => void submit()} />
          )}

          {status !== "loading" && status !== "error" && (
            <div className="overflow-x-auto">
              <table
                className="clip-cells w-full border-separate border-spacing-0 text-[13px]"
                onMouseOver={clipTitle}
              >
                <thead>
                  <tr>
                    {multi && <th className={cn(TH, "text-left")}>VLC</th>}
                    <th className={cn(TH, "text-left")}>{idLabel}</th>
                    <th className={cn(TH, "text-left")}>Name</th>
                    {texts.map((t) => (
                      <th key={t.header} className={cn(TH, "text-left")}>
                        {t.header}
                      </th>
                    ))}
                    {amounts.map((a) => (
                      <th key={a.header} className={cn(TH, "text-right")}>
                        {a.header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr
                      key={r.key}
                      className="transition-colors hover:bg-brand/[0.06]"
                    >
                      {multi && <td className={TD}>{labelOf(r.vlcId)}</td>}
                      <td className={TD}>{r.id}</td>
                      <td className={cn(TD, "font-semibold")}>
                        {r.name || "—"}
                      </td>
                      {texts.map((t) => (
                        <td key={t.header} className={TD}>
                          {t.value(r) || "—"}
                        </td>
                      ))}
                      {amounts.map((a, i) => (
                        <td
                          key={a.header}
                          className={cn(
                            TD,
                            "text-right",
                            i === amounts.length - 1 && "font-bold",
                          )}
                        >
                          {nf(a.value(r), 2)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {ready && total > 0 && (
                    <tr className="bg-soft font-bold">
                      <td
                        className={cn(TD, "border-t-2 border-t-brand")}
                        colSpan={(multi ? 3 : 2) + texts.length}
                      >
                        Total ({total})
                      </td>
                      {totals.map((v, i) => (
                        <td
                          key={amounts[i].header}
                          className={cn(TD, "border-t-2 border-t-brand text-right")}
                        >
                          {nf(v, 2)}
                        </td>
                      ))}
                    </tr>
                  )}
                </tbody>
              </table>
              {status === "idle" && (
                <EmptyState
                  title="Nothing to show yet"
                  hint="Select the VLCs and dates, then press Submit."
                />
              )}
              {status === "ready" && total === 0 && (
                <EmptyState
                  title="No record found"
                  hint={
                    needle.trim()
                      ? "Nothing matches your search."
                      : "Try other VLCs or dates."
                  }
                />
              )}
            </div>
          )}

          {status === "ready" && total > 0 && (
            <ReportPager
              total={total}
              page={current}
              size={pageSize}
              onPage={setPage}
            />
          )}
        </Card>
      </Reveal>
    </ReportPage>
  );
};

export default BankPaymentSummary;