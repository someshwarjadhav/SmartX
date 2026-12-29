import type * as React from "react";
import { useMemo, useState } from "react";
import { Banknote, Search } from "lucide-react";
import { Card, CardHeader } from "../../../components/operations/ui/Card";
import { Button } from "../../../components/operations/ui/Button";
import { Field, Input } from "../../../components/operations/ui/Fields"; //Select
import { PastDateInput } from "../../../components/operations/ui/PastDateInput";
import {
  DataTable,
  type Column,
} from "../../../components/operations/ui/DataTable";
import { MilkLoader } from "../../../components/operations/MilkLoader";
import {
  CardTitle,
  ReportBar,
  ReportPage,
  Reveal,
  type ExportKind,
} from "../../../components/operations/ReportKit";
import { useCentreOptions } from "../../../hooks/useCentres";
import { usePlantScope } from "../../../hooks/usePlantScope";
import { PlantSelectField } from "../../../components/operations/ReportFilters";
import {
  exportCSV,
  exportExcel,
  exportPDF,
  downloadTablePDF,
  type ExportCol,
} from "../../../assets/excel/portalExport";
import { DEFAULT_PAGE_SIZE } from "../../../lib/portal/global";
import { todayISO } from "../../../lib/portal/format";
import {
  getCashSummary,
  type SummaryType,
} from "../../../services/billing/cashPaymentSummary.api.ts";
import { ApiError } from "../../../services/http/errors";
import { pick, type Obj } from "../../../services/utils/loose";
import { validateDateRange, validatePastLimit, defaultFromDate } from "../../../lib/dateRange";
import { useCenters } from "../../../hooks/useSessionData";
import { stripRoute } from "../../../lib/titleCase";
import { useToast } from "../../../context/ToastContext";

interface Row {
  raw: Obj;
  station: string;
  key: string;
}

const get = (r: Row, names: string[]) => pick(r.raw, names);

const FIELDS = {
  id: [
    "farmerid",
    "codeno",
    "farmercode",
    "vlccid",
    "vlcid",
    "villageid",
    "stationid",
  ],
  name: ["farmername", "vlccname", "vlcname", "villagename", "name"],
  cowQty: ["cowqty"],
  buffQty: ["buffaloqty", "buffqty"],
  qty: ["qty", "totalqty", "totalliter", "liter", "ltr", "totalltr"],
  kgFat: ["kgfat"],
  fat: ["avgfat", "fat"],
  kgSnf: ["kgsnf"],
  snf: ["avgsnf", "snf"],
  rate: ["avgrate", "rate", "rtpl"],
  amount: ["amount", "totalamount", "amt"],
  advance: ["advance"],
  cattleFeed: ["cattlefeed"],
  incentive: [["cowcomm"], ["buffcomm"]],
  transport: [["cowtrans"], ["bufftrans"]],
  deposit: [["cowdeposit"], ["buffdeposit"]],
  payable: ["payableamount", "payable", "netamount", "netpayable", "netamt"],
};

const num = (s: string) => {
  const n = parseFloat(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const money = (n: number) =>
  n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const numOf = (r: Row, names: string[]): number | null => {
  const t = get(r, names);
  return t === "" ? null : num(t);
};

const partsOf = (r: Row, parts: string[][]): number | null => {
  const v = parts.map((p) => numOf(r, p));
  return v.every((x) => x === null)
    ? null
    : v.reduce<number>((t, x) => t + (x ?? 0), 0);
};

const payableOf = (r: Row): number | null => {
  const sent = numOf(r, FIELDS.payable);
  if (sent !== null) return sent;
  const amount = numOf(r, FIELDS.amount);
  if (amount === null) return null;
  return (
    amount +
    (partsOf(r, FIELDS.incentive) ?? 0) +
    (partsOf(r, FIELDS.transport) ?? 0) -
    (partsOf(r, FIELDS.deposit) ?? 0) -
    (numOf(r, FIELDS.advance) ?? 0) -
    (numOf(r, FIELDS.cattleFeed) ?? 0)
  );
};

type NumKey = "qty" | "rate" | "amount" | "add" | "ded" | "net";
type Abs = Record<NumKey, number> & {
  key: string;
  route: string;
  code: string;
  name: string;
  type: string;
};
const NUMS: Array<[NumKey, string]> = [
  ["qty", "Qty(l)"],
  ["rate", "Rate/Lt"],
  ["amount", "Amount(Rs.)"],
  ["add", "Add"],
  ["ded", "Ded"],
  ["net", "Net Amount"],
];

const VlcPaymentSummary: React.FC = () => {
  const allOptions = useCentreOptions(true);
  // Plant/MCC Name: Submit loads every VLC of the picked plant ("All" = every centre).
  // `allOptions` stays the full list, so names in an already shown result keep their labels.
  const { plantOptions, plant, setPlant, belongs } = usePlantScope();
  const options = allOptions.filter((o) => belongs(o.id));
  const today = todayISO();

  const [type] = useState<SummaryType>("farmer"); //setType
  const [from, setFrom] = useState(defaultFromDate);
  const [to, setTo] = useState(today);

  const [applied, setApplied] = useState<{
    type: SummaryType;
    ids: string[];
    from: string;
    to: string;
  } | null>(null);

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [needle, setNeedle] = useState("");

  const toast = useToast();

  const labelOf = (id: string) =>
    allOptions.find((o) => o.id === id)?.label ?? id;

  const submit = async () => {
    if (loading || options.length === 0) return;

    const rangeError = validateDateRange(from, to) ?? validatePastLimit(from);
    if (rangeError) return toast(rangeError, "warn");
    const f = { type, ids: options.map((o) => o.id), from, to };
    setApplied(f);
    setLoading(true);
    setNeedle("");
    try {
      const results = await Promise.allSettled(
        f.ids.map((id) =>
          getCashSummary({
            type: f.type,
            fromdate: f.from,
            todate: f.to,
            stationid: id,
          }),
        ),
      );
      const merged: Row[] = [];
      const problems: string[] = [];
      results.forEach((res, i) => {
        if (res.status === "fulfilled")
          res.value.forEach((raw, n) =>
            merged.push({ raw, station: f.ids[i], key: `${f.ids[i]}-${n}` }),
          );
        else
          problems.push(
            res.reason instanceof ApiError
              ? res.reason.message
              : "The summary could not be loaded.",
          );
      });
      const unique = [...new Set(problems)];
      if (merged.length === 0 && unique.length > 0) {
        setRows([]);
        setApplied(null);
        const text = unique.join(" ");

        toast(text, /freeze/i.test(text) ? "info" : "error");
        return;
      }
      setRows(merged);
      if (unique.length > 0)
        toast(
          `${problems.length} of ${f.ids.length} centres: ${unique.join(" ")}`,
          "warn",
        );
    } finally {
      setLoading(false);
    }
  };

  const centers = useCenters();

  const abstract = useMemo<Abs[]>(() => {
    const map = new Map<string, Abs>();
    const cow = new Set<string>();
    const buff = new Set<string>();
    for (const r of rows) {
      let a = map.get(r.station);
      if (!a) {
        const parts = labelOf(r.station).split("|");
        const code = parts[parts.length - 1].trim();
        const route = centers.find((c) => c.id === r.station)?.routeName;
        a = {
          key: r.station,
          route: route ? stripRoute(route) : "No Route",
          code,
          name: parts.length > 1 ? parts.slice(0, -1).join("|").trim() : code,
          type: "",
          qty: 0,
          rate: 0,
          amount: 0,
          add: 0,
          ded: 0,
          net: 0,
        };
        map.set(r.station, a);
      }
      if ((numOf(r, FIELDS.cowQty) ?? 0) > 0) cow.add(r.station);
      if ((numOf(r, FIELDS.buffQty) ?? 0) > 0) buff.add(r.station);
      a.qty += numOf(r, FIELDS.qty) ?? 0;
      a.amount += numOf(r, FIELDS.amount) ?? 0;
      a.add +=
        (partsOf(r, FIELDS.incentive) ?? 0) +
        (partsOf(r, FIELDS.transport) ?? 0);
      a.ded +=
        (partsOf(r, FIELDS.deposit) ?? 0) +
        (numOf(r, FIELDS.advance) ?? 0) +
        (numOf(r, FIELDS.cattleFeed) ?? 0);
      a.net += payableOf(r) ?? 0;
    }
    return [...map.values()]
      .map((a) => ({
        ...a,
        type: buff.has(a.key)
          ? cow.has(a.key)
            ? "M.Bulk"
            : "B.Bulk"
          : "C.Bulk",
        rate: a.qty ? a.amount / a.qty : 0,
      }))
      .sort(
        (x, y) =>
          x.route.localeCompare(y.route) ||
          x.code.localeCompare(y.code, undefined, { numeric: true }),
      );
  }, [rows, centers, allOptions]);

  const visible = useMemo(() => {
    const q = needle.trim().toLowerCase();
    return q
      ? abstract.filter((a) =>
          `${a.route} ${a.code} ${a.name} ${a.type}`.toLowerCase().includes(q),
        )
      : abstract;
  }, [abstract, needle]);

  const columns: Column<Abs>[] = [
    {
      key: "route",
      header: "Route",
      sort: (a) => a.route,
      cell: (a) => a.route,
    },
    { key: "code", header: "Code", sort: (a) => a.code, cell: (a) => a.code },
    {
      key: "name",
      header: "Agent Name",
      sort: (a) => a.name,
      cell: (a) => a.name,
    },
    { key: "type", header: "Type", sort: (a) => a.type, cell: (a) => a.type },
    ...NUMS.map(([key, header]) => ({
      key,
      header,
      align: "right" as const,
      sort: (a: Abs) => a[key],
      cell: (a: Abs) => money(a[key]),
    })),
  ];

  const sumOf = (k: NumKey) => visible.reduce((t, a) => t + a[k], 0);
  const totals = {
    qty: sumOf("qty"),
    amount: sumOf("amount"),
    payable: sumOf("net"),
  };


  const run = (kind: ExportKind) => {
    if (!applied) return;
    const lines: string[][] = [];
    let route = "";
    visible.forEach((a, i) => {
      if (a.route !== route) {
        route = a.route;
        lines.push(["", "", `Route : ${route}`, "", "", "", "", "", "", ""]);
      }
      lines.push([
        String(i + 1),
        a.code,
        a.name,
        a.type,
        ...NUMS.map(([k]) => a[k].toFixed(2)),
      ]);
    });
    const qty = sumOf("qty");
    const total = NUMS.map(([k]) =>
      (k === "rate" ? (qty ? sumOf("amount") / qty : 0) : sumOf(k)).toFixed(2),
    );
    const cols: ExportCol<string[]>[] = [
      "S.No",
      "Code",
      "Agent Name",
      "Type",
      ...NUMS.map(([, h]) => h),
    ].map((header, i) => ({ header, value: (r: string[]) => r[i] }));
    const slash = (d: string) => d.split("-").reverse().join("/");
    const name = `vlc-payment-summary-${applied.from}-${applied.to}`;
    const range = `Routewise Purchase Abstract (${slash(applied.from)} - ${slash(applied.to)})`;
    const pdf = {
      subtitle: range,
      landscape: true,
      recordCount: visible.length,
      totals: [{ text: "Total", span: 4 }, ...total.map((text) => ({ text }))],
    };
    const sheet = [...lines, ["", "", "Total", "", ...total]];
    if (kind === "xls") void exportExcel(name, cols, sheet, { total: false });
    else if (kind === "csv") exportCSV(name, cols, sheet);
    else if (kind === "pdf")
      void downloadTablePDF(name, cols, lines, {
        ...pdf,
        subtitle: `VLC Payment Summary · ${range}`,
      });
    else exportPDF("VLC Payment Summary", cols, lines, pdf);
  };

  return (
    <ReportPage
      title="VLC Payment Summary"
      subtitle="Choose the Plant/MCC and the dates, then press Submit."
    >
      <Reveal delay={0.05}>
        <Card>
          <CardHeader
            title={<CardTitle icon={Banknote}>VLC Payment Summary</CardTitle>}
          />
          <div className="grid gap-4 p-5 sm:grid-cols-3 sm:p-6">
            {/* <Field label="Type">
              <Select
                value={type}
                onChange={(e) => setType(e.target.value as SummaryType)}
              >
                {SUMMARY_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field> */}

            <PlantSelectField
              value={plant}
              onChange={setPlant}
              options={plantOptions}
            />

            <Field label="From Date">
              <PastDateInput
                type="date"
                value={from}
                max={today}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>
            <Field
              label="To Date"
              hint={
                from && to && from > to
                  ? "To Date must not be before From Date."
                  : undefined
              }
            >
              <PastDateInput
                type="date"
                value={to}
                max={today}
                onChange={(e) => setTo(e.target.value)}
              />
            </Field>

            <div className="sm:col-span-3">
              <Button
                className="w-full"
                icon={<Search size={16} />}
                loading={loading}
                disabled={options.length === 0}
                onClick={() => void submit()}
              >
                Submit
              </Button>
            </div>
          </div>
        </Card>
      </Reveal>

      {applied && (
        <Reveal delay={0.1}>
          <Card>
            <ReportBar
              count={visible.length}
              hideCount={loading}
              disabled={loading || visible.length === 0}
              kinds={["xls", "pdf", "print", "csv"]}
              onExport={run}
              left={
                <div className="w-56 max-w-full">
                  <Input
                    placeholder="Search any column"
                    value={needle}
                    onChange={(e) => setNeedle(e.target.value)}
                  />
                </div>
              }
            />
            {loading ? (
              <MilkLoader label="Loading summary…" />
            ) : visible.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-mute">
                {rows.length === 0
                  ? "No record for these filters."
                  : "Nothing matches your search."}
              </p>
            ) : (
              <>
                <dl className="grid grid-cols-3 gap-3 border-b border-line px-4 py-3 text-sm sm:px-6">
                  <div>
                    <dt className="text-xs text-mute">Total Qty</dt>
                    <dd className="font-bold tnum">{money(totals.qty)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-mute">Total Amount</dt>
                    <dd className="font-bold tnum">{money(totals.amount)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-mute">Payable Amount</dt>
                    <dd className="font-bold tnum">{money(totals.payable)}</dd>
                  </div>
                </dl>
                <DataTable
                  columns={columns}
                  rows={visible}
                  rowKey={(r) => r.key}
                  pageSize={DEFAULT_PAGE_SIZE}
                  pageSizes={[10, 25, 50, 100, 250]}
                  sizeLabel="Result per page"
                />
              </>
            )}
          </Card>
        </Reveal>
      )}
    </ReportPage>
  );
};

export default VlcPaymentSummary;
