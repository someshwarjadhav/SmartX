import type * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Droplets,
  Milk,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { Button } from "../../../components/ui/Button";
import { TableLoader } from "../../../components/ui/TableLoader";
import { DataTable, type Column } from "../../../components/ui/DataTable";
import { EmptyState } from "../../../components/ui/EmptyState";
import { ExportBar } from "../../../components/ui/ExportBar";
import { reportActions } from "../../../components/ui/reportActions";
import type { ExportTable } from "../../../assets/excel/exporters";
import { SelectField, TextField } from "../../../components/ui/Fields";
import {
  FormCard,
  FormSubmit,
  SegmentedField,
} from "../../../components/ui/FormCard";
import { PageHeader } from "../../../components/ui/PageHeader";
import { Panel } from "../../../components/ui/Panel";
import { StatCard } from "../../../components/ui/StatCard";
import { Toast } from "../../../components/ui/Toast";
import { calcClr, type Party } from "../../../data/dispatch";
import { KIND_OPTIONS } from "../../../data/masters";
import {
  addRetailMilkSale,
  getRetailMilkSales,
  type RetailSaleFilter,
  type RetailSaleRow,
} from "../../../services/transaction/retailMilkSale.api";
import type { MilkKind } from "../../../types";
import { loadPartiesOfType } from "../../../services/transaction/tankerDispatch.api";
import { titleCase } from "../../../lib/titleCase";
import { useToast } from "../../../hooks/useToast";
import { nf, toISO } from "../../../lib/format";
import { handleEnterNavigation } from "../../../lib/enterNavigation";

const API_MILK: Record<MilkKind, "C" | "B" | "M"> = {
  cow: "C",
  buffalo: "B",
  mix: "M",
};

type FilterMilk = MilkKind | "all";
const FILTER_MILK_OPTIONS: Array<{ value: FilterMilk; label: string }> = [
  ...KIND_OPTIONS,
  { value: "all", label: "Both" },
];
/** "Z" is the backend code for Both. */
const FILTER_CODE: Record<FilterMilk, "C" | "B" | "M" | "Z"> = {
  all: "Z",
  ...API_MILK,
};
const monthStart = (iso: string): string => `${iso.slice(0, 8)}01`;

/** Filter value for every customer. It is never sent: the list is read for each customer in turn. */
const ALL_CUSTOMERS = "all";

/** The sales of one customer, or of all of them (4 requests at a time), newest date first. */
async function readSales(
  filter: RetailSaleFilter,
  customers: Party[],
): Promise<RetailSaleRow[]> {
  const ids =
    filter.partyId === ALL_CUSTOMERS
      ? customers.filter((p) => p.id).map((p) => p.id)
      : [filter.partyId];
  const found: RetailSaleRow[] = [];
  for (let i = 0; i < ids.length; i += 4) {
    const batch = await Promise.all(
      ids.slice(i, i + 4).map(async (id) =>
        (await getRetailMilkSales({ ...filter, partyId: id })).map((r) => ({
          ...r,
          key: `${id}-${r.key}`,
          partyId: r.partyId || id,
          // the name comes from the server query; the customer list is the fallback
          party: r.party || (customers.find((p) => p.id === id)?.name ?? ""),
        })),
      ),
    );
    found.push(...batch.flat());
  }
  return found.sort((a, b) => b.date.localeCompare(a.date));
}

const NO_SALE =
  "No sale saved for this selection. First fill the form above and press Submit, then press Show.";

const num = (s: string): number => {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

/** "2026-12-29" -> "29-12-2026" */
const dmy = (s: string): string =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join("-") : s;

/** Smaller fields and less space between them, only on this page. */
const COMPACT =
  "[&_label]:!mb-1 [&_label]:!text-xs [&_input]:!h-10 [&_[data-dd]]:!h-10 [&_[role=radio]]:!h-8";

/**
 * Retail Milk Sale: the milk that is not sent by tanker is sold to customers (ice-cream parlour, hotel, cart sellers ...).
 * Only parties saved as Customer in Milk Purchase Party can be picked here (Tanker parties go to Tanker Dispatch).
 * Submit saves through AddRetailMilkSales. The grid lists the sales through GetRetailMilkSales.
 */
const RetailMilkSale: React.FC = () => {
  const toast = useToast();

  const [date, setDate] = useState(toISO(new Date()));
  const [parties, setParties] = useState<Party[]>([]);
  const [rows, setRows] = useState<RetailSaleRow[]>([]);

  const [partyId, setPartyId] = useState("");
  const [milk, setMilk] = useState<MilkKind>("cow");
  const [liter, setLiter] = useState("");
  const [fat, setFat] = useState("");
  const [snf, setSnf] = useState("");
  const [rate, setRate] = useState("");

  const [saving, setSaving] = useState(false);

  // Filter of the grid
  const [fParty, setFParty] = useState(ALL_CUSTOMERS);
  const [fMilk, setFMilk] = useState<FilterMilk>("all");
  const [fromDate, setFromDate] = useState(monthStart(toISO(new Date())));
  const [toDate, setToDate] = useState(toISO(new Date()));
  const [loading, setLoading] = useState(false);
  /** set after a Show that found nothing */
  const [emptyText, setEmptyText] = useState("");
  /** only the answer of the newest request is shown */
  const request = useRef(0);

  /** filter of the rows on screen: used in the name and heading of Excel / PDF / Print / CSV */
  const [applied, setApplied] = useState<RetailSaleFilter | null>(null);

  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    loadPartiesOfType("C")
      .then((list) => live && setParties(list))
      .catch(
        (e) =>
          live &&
          toast.show(
            e instanceof Error
              ? e.message
              : "The party list could not be loaded.",
            "error",
          ),
      );
    return () => {
      live = false;
    };
  }, []);

  const partyOptions = useMemo(
    () => [
      { value: "", label: "Select customer" },
      // "id - name", in id order, the same as the farmer list of Farmer Milk Collection
      ...parties
        .filter((p) => p.id)
        .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
        .map((p) => ({ value: p.id, label: `${p.id} - ${titleCase(p.name)}` })),
    ],
    [parties],
  );

  const clr = useMemo(() => calcClr(num(fat), num(snf)), [fat, snf]);
  /** Amount is never typed: it follows Liter x Rate. */
  const amount = useMemo(
    () => Math.round(num(liter) * num(rate) * 100) / 100,
    [liter, rate],
  );

  const problem = (): string | null => {
    if (!date) return "Select the date.";
    if (!partyId) return "Select a customer.";
    if (!(num(liter) > 0)) return "Enter the milk weight (liters).";
    if (!(num(fat) > 0)) return "Enter the fat.";
    if (!(num(snf) > 0)) return "Enter the SNF.";
    if (!(num(rate) > 0)) return "Enter the rate.";
    return null;
  };

  const submit = async () => {
    if (saving) return;
    const p = problem();
    if (p) return toast.show(p, "warn");
    setSaving(true);
    try {
      const message = await addRetailMilkSale({
        partyId,
        date,
        milk: API_MILK[milk],
        canQty: num(liter),
        fat: num(fat),
        snf: num(snf),
        clr,
        rate: num(rate),
        amount,
      });
      toast.show(message, "ok");
      // show the saved sale: set the grid filter to it and read the list again
      setFParty(partyId);
      setFMilk("all");
      setFromDate(monthStart(date));
      setToDate(date);
      void load({ partyId, milk: "Z", from: monthStart(date), to: date });
      setLiter("");
      setFat("");
      setSnf("");
      setRate("");
      window.setTimeout(
        () =>
          tableRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          }),
        120,
      );
    } catch (e) {
      toast.show(
        e instanceof Error ? e.message : "The sale could not be saved.",
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  const load = async (filter: RetailSaleFilter) => {
    const id = ++request.current;
    setLoading(true);
    try {
      const list = await readSales(filter, parties);
      if (id !== request.current) return;
      setRows(list);
      setApplied(filter);
      setEmptyText(list.length ? "" : NO_SALE);
      if (!list.length) toast.show(NO_SALE, "warn");
    } catch (e) {
      if (id !== request.current) return;
      setRows([]);
      toast.show(
        e instanceof Error ? e.message : "The sale list could not be loaded.",
        "error",
      );
    } finally {
      if (id === request.current) setLoading(false);
    }
  };

  const show = () => {
    if (!parties.length)
      return toast.show("The customer list is not loaded yet.", "warn");
    if (!fromDate || !toDate) return toast.show("Select both dates.", "warn");
    if (fromDate > toDate)
      return toast.show("From date cannot be after To date.", "warn");
    void load({
      partyId: fParty,
      milk: FILTER_CODE[fMilk],
      from: fromDate,
      to: toDate,
    });
  };

  const shown = rows;

  const sum = (rowsOf: RetailSaleRow[], f: (r: RetailSaleRow) => string) =>
    rowsOf.reduce((s, r) => s + num(f(r)), 0);
  const cowRows = shown.filter((r) => r.milk === "Cow");
  const buffRows = shown.filter((r) => r.milk === "Buffalo");

  const columns: Column<RetailSaleRow>[] = [
    {
      key: "no",
      header: "#",
      mobile: "hidden",
      cell: (r) => (
        <span className="tnum text-mute">{shown.indexOf(r) + 1}</span>
      ),
    },
    {
      key: "date",
      header: "Date",
      cell: (r) => <span className="tnum">{r.date}</span>,
    },
    {
      key: "party",
      header: "Name",
      mobile: "title",
      cell: (r) => (
        <span className="font-semibold">{titleCase(r.party) || "—"}</span>
      ),
    },
    { key: "milk", header: "Milk Type", cell: (r) => r.milk },
    {
      key: "qty",
      header: "Weight",
      align: "right",
      cell: (r) => <span className="tnum">{r.qty}</span>,
    },
    { key: "fat", header: "Fat", align: "right", cell: (r) => r.fat },
    { key: "snf", header: "SNF", align: "right", cell: (r) => r.snf },
    { key: "clr", header: "CLR", align: "right", cell: (r) => r.clr },
    { key: "rate", header: "Rate", align: "right", cell: (r) => r.rate },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      cell: (r) => <span className="tnum font-semibold">{r.amount}</span>,
    },
  ];

  /** The table on screen, for Excel / PDF / Print / CSV. */
  const exportTable = (): ExportTable => {
    const from = dmy(applied?.from ?? fromDate);
    const to = dmy(applied?.to ?? toDate);
    const code = applied?.milk ?? FILTER_CODE[fMilk];
    const milkName = { C: "Cow", B: "Buffalo", M: "Mix", Z: "All milk types" }[
      code
    ];
    const customer =
      partyOptions.find((o) => o.value === (applied?.partyId ?? fParty))
        ?.label ?? "All customers";
    return {
      filename: `retail-milk-sales-${from}-to-${to}`,
      title: "Retail Milk Sales",
      subtitle: `${from} to ${to}  |  ${customer}  |  ${milkName}`,
      columns: [
        { header: "#", type: "id" },
        { header: "Date" },
        { header: "Name" },
        { header: "Milk Type" },
        { header: "Weight", type: "num2", total: "sum", align: "right" },
        { header: "Fat", type: "num2", total: { wavg: 4 }, align: "right" },
        { header: "SNF", type: "num2", total: { wavg: 4 }, align: "right" },
        { header: "CLR", type: "num2", total: { wavg: 4 }, align: "right" },
        {
          header: "Rate",
          type: "num2",
          total: { ratio: [9, 4] },
          align: "right",
        },
        { header: "Amount", type: "num2", total: "sum", align: "right" },
      ],
      rows: shown.map((r, i) => [
        i + 1,
        dmy(r.date),
        titleCase(r.party),
        r.milk,
        num(r.qty),
        num(r.fat),
        num(r.snf),
        num(r.clr),
        num(r.rate),
        num(r.amount),
      ]),
    };
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Retail Milk Sale"
        subtitle="Milk sold to customers such as ice-cream parlours, hotels and cart sellers, from what is left after the tanker."
      />

      <div className="grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
        <StatCard
          index={0}
          tone="brand"
          label="Cow Milk"
          note="Liter"
          icon={Milk}
          value={sum(cowRows, (r) => r.qty)}
          format={(n) => nf(n, 1)}
        />
        <StatCard
          index={1}
          tone="ok"
          label="Buffalo Milk"
          note="Liter"
          icon={Droplets}
          value={sum(buffRows, (r) => r.qty)}
          format={(n) => nf(n, 1)}
        />
        <StatCard
          index={2}
          tone="warn"
          label="Total Milk"
          note="All milk types"
          icon={ShoppingBag}
          value={sum(shown, (r) => r.qty)}
          format={(n) => nf(n, 1)}
        />
        <StatCard
          index={3}
          tone="danger"
          label="Total Amount"
          note="All milk types"
          icon={Wallet}
          value={sum(shown, (r) => r.amount)}
          format={(n) => nf(n, 2)}
        />
      </div>

      <div
        className={`${COMPACT} [&_form]:!gap-3 [&_form]:!p-4 lg:[&_form]:grid-cols-12`}
      >
        <FormCard
          title="Retail Sale Info"
          subtitle="Pick the date, customer and milk, enter the weight and rate, then press Submit."
          icon={ShoppingBag}
          onSubmit={submit}
          enterNavigation
        >
          <TextField
            wrapperClassName="lg:col-span-3"
            label="Date"
            type="date"
            icon={<CalendarDays size={16} />}
            value={date}
            max={toISO(new Date())}
            onChange={(e) => setDate(e.target.value)}
          />
          <SelectField
            wrapperClassName="lg:col-span-5"
            label="Customer Name"
            value={partyId}
            onChange={setPartyId}
            options={partyOptions}
          />

          <SegmentedField<MilkKind>
            className="lg:col-span-4"
            label="Milk Type"
            value={milk}
            onChange={setMilk}
            options={KIND_OPTIONS}
          />
          <TextField
            wrapperClassName="lg:col-span-2"
            label="Weight (Liter)"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            placeholder="Liter"
            value={liter}
            onChange={(e) => setLiter(e.target.value)}
          />

          <TextField
            wrapperClassName="lg:col-span-2"
            label="Fat"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            placeholder="Fat"
            value={fat}
            onChange={(e) => setFat(e.target.value)}
          />
          <TextField
            wrapperClassName="lg:col-span-2"
            label="SNF"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            placeholder="SNF"
            value={snf}
            onChange={(e) => setSnf(e.target.value)}
          />
          <TextField
            wrapperClassName="lg:col-span-2"
            label="CLR"
            readOnly
            tabIndex={-1}
            placeholder="Auto"
            value={clr > 0 ? clr.toFixed(2) : ""}
            className="bg-soft/60"
          />
          <TextField
            wrapperClassName="lg:col-span-2"
            label="Rate"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            placeholder="Per liter"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
          <TextField
            wrapperClassName="lg:col-span-2"
            label="Total Amount"
            readOnly
            tabIndex={-1}
            placeholder="Auto"
            value={amount > 0 ? amount.toFixed(2) : ""}
            className="bg-soft/60"
          />
          <div className="flex justify-end sm:col-span-2 lg:col-span-12">
            <FormSubmit loading={saving} className="!h-10 sm:w-44">
              Submit
            </FormSubmit>
          </div>
        </FormCard>
      </div>

      <div ref={tableRef} className="scroll-mt-20">
        <Panel
          title="Records"
          subtitle={`${shown.length} sale${shown.length === 1 ? "" : "s"} found`}
          bodyClassName="!px-0 !pb-0 !pt-3"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <ExportBar
                disabled={loading || shown.length === 0}
                actions={reportActions({
                  build: exportTable,
                  count: shown.length,
                  unit: "sales",
                  toast: toast.show,
                })}
              />
            </div>
          }
        >
          <div
            className={`${COMPACT} grid items-end gap-3 px-4 pb-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-12`}
            onKeyDown={(e) => handleEnterNavigation(e, show)}
          >
            <SelectField
              wrapperClassName="lg:col-span-6 xl:col-span-3"
              label="Customer"
              value={fParty}
              onChange={setFParty}
              options={[
                { value: ALL_CUSTOMERS, label: "All customers" },
                ...partyOptions.slice(1),
              ]}
            />
            <SegmentedField<FilterMilk>
              className="lg:col-span-6 xl:col-span-4"
              label="Milk Type"
              value={fMilk}
              onChange={setFMilk}
              options={FILTER_MILK_OPTIONS}
            />
            <TextField
              wrapperClassName="lg:col-span-4 xl:col-span-2"
              label="From Date"
              type="date"
              value={fromDate}
              max={toISO(new Date())}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <TextField
              wrapperClassName="lg:col-span-4 xl:col-span-2"
              label="To Date"
              type="date"
              value={toDate}
              max={toISO(new Date())}
              onChange={(e) => setToDate(e.target.value)}
            />
            <Button
              onClick={show}
              loading={loading}
              className="!h-10 sm:col-span-2 lg:col-span-4 xl:col-span-1"
            >
              Show
            </Button>
          </div>

          {loading ? (
            <TableLoader label="Loading data…" />
          ) : shown.length === 0 ? (
            <div className="[&>div]:!py-8">
              <EmptyState
                title="No sale found"
                text={
                  emptyText ||
                  "Pick the customer, milk type and dates, then press Show."
                }
              />
            </div>
          ) : (
            <DataTable
              ariaLabel="Retail milk sales"
              columns={columns}
              rows={shown}
              loading={loading}
              rowKey={(r) => r.key}
            />
          )}
        </Panel>
      </div>

      <Toast message={toast.message} onClose={toast.close} />
    </div>
  );
};

export default RetailMilkSale;
