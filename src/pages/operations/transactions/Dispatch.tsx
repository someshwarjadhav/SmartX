import type * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Droplets, Milk, Package, Truck } from "lucide-react";
import { DataTable, type Column } from "../../../components/ui/DataTable";
import { EmptyState } from "../../../components/ui/EmptyState";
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
import {
  DISPATCH_TYPES,
  TANKER_CAPACITY,
  calcClr,
  type DispatchRow,
  type DispatchType,
  type Party,
} from "../../../data/dispatch";
import { KIND_OPTIONS, SHIFT_OPTIONS, type Shift } from "../../../data/masters";
import type { MilkKind } from "../../../types";
import {
  addTankerDispatch,
  loadMilkPurchaseParties,
} from "../../../services/transaction/tankerDispatch.api";
import { useToast } from "../../../hooks/useToast";
import { nf, toISO } from "../../../lib/format";

const API_MILK: Record<MilkKind, "C" | "B" | "M"> = {
  cow: "C",
  buffalo: "B",
  mix: "M",
};
const API_SHIFT: Record<Shift, "M" | "E"> = { Morning: "M", Evening: "E" };

const labelOf = <T extends string | number>(
  options: Array<{ value: T; label: string }>,
  value: T,
): string => options.find((o) => o.value === value)?.label ?? String(value);

const num = (s: string): number => {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

const Dispatch: React.FC = () => {
  const toast = useToast();

  const [date, setDate] = useState(toISO(new Date()));
  const [milk, setMilk] = useState<MilkKind>("cow");
  const [shift, setShift] = useState<Shift>("Morning");
  const [type, setType] = useState<DispatchType>(1);
  const [partyId, setPartyId] = useState("");
  const [cans, setCans] = useState("");
  const [liter, setLiter] = useState("");
  const [fat, setFat] = useState("");
  const [snf, setSnf] = useState("");
  const [saving, setSaving] = useState(false);

  const [parties, setParties] = useState<Party[]>([]);
  useEffect(() => {
    let live = true;
    loadMilkPurchaseParties()
      .then((list) => live && setParties(list))
      .catch((e) => live && toast.show(e instanceof Error ? e.message : "The party list could not be loaded.","error"));
    return () => {
      live = false;
    };
  }, []);
  const partyOptions = useMemo(
    () => [
      { value: "", label: "Select party" },
      ...parties
        .filter((p) => p.id)
        .map((p) => ({ value: p.id, label: p.name })),
    ],
    [parties],
  );

  const tableRef = useRef<HTMLDivElement>(null);
  /** After a save, bring the table up so the new record is visible without scrolling. */
  const showTable = () =>
    window.setTimeout(
      () => tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      120,
    );

  const [allRows, setAllRows] = useState<DispatchRow[]>([]);
  const rows = useMemo(
    () => allRows.filter((r) => r.date === date),
    [allRows, date],
  );

  const clr = useMemo(() => calcClr(num(fat), num(snf)), [fat, snf]);

  const problem = (): string | null => {
    if (!partyId) return "Select a party.";
    if (type === 1 && !(num(cans) > 0)) return "Enter the can quantity.";
    if (!(num(liter) > 0)) return "Enter the liters.";
    if (type === 2 && num(liter) > TANKER_CAPACITY)
      return `A tanker carries at most ${TANKER_CAPACITY} liters.`;
    if (!(num(fat) > 0)) return "Enter the fat.";
    if (!(num(snf) > 0)) return "Enter the SNF.";
    return null;
  };

  const submit = async () => {
    if (saving) return;
    const p = problem();
    if (p) return toast.show(p, "warn");
    setSaving(true);
    try {
      const msg = await addTankerDispatch({
        partyId,
        date,
        shift: API_SHIFT[shift],
        milk: API_MILK[milk],
        type,
        canQty: type === 1 ? num(cans) : num(liter),
        fat: num(fat),
        snf: num(snf),
        clr,
      });
      const row: DispatchRow = {
        key: `${Date.now()}`,
        date,
        shift: labelOf(SHIFT_OPTIONS, shift),
        milk: labelOf(KIND_OPTIONS, milk),
        type: labelOf(DISPATCH_TYPES, type),
        party: parties.find((x) => x.id === partyId)?.name ?? "",
        cans: type === 1 ? String(num(cans)) : "0",
        liter: num(liter).toFixed(2),
        fat: num(fat).toFixed(1),
        snf: num(snf).toFixed(1),
        clr: clr.toFixed(2),
      };
      setAllRows((list) => [row, ...list]);
      toast.show(msg, "ok");
      showTable();
      setCans("");
      setLiter("");
      setFat("");
      setSnf("");
    } catch (e) {
      toast.show(
        e instanceof Error ? e.message : "The dispatch could not be saved.",
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  const totalLiter = rows.reduce((s, r) => s + num(r.liter), 0);
  const tankers = rows.filter((r) => r.type === "Tanker").length;

  const columns: Column<DispatchRow>[] = [
    { key: "shift", header: "Shift", cell: (r) => r.shift },
    { key: "milk", header: "Milk", cell: (r) => r.milk },
    { key: "type", header: "Type", cell: (r) => r.type },
    {
      key: "party",
      header: "Party",
      mobile: "title",
      cell: (r) => <span className="font-semibold">{r.party || "—"}</span>,
    },
    { key: "cans", header: "Can Qty", align: "right", cell: (r) => r.cans },
    {
      key: "liter",
      header: "Liter",
      align: "right",
      cell: (r) => <span className="tnum">{r.liter}</span>,
    },
    { key: "fat", header: "Fat", align: "right", cell: (r) => r.fat },
    { key: "snf", header: "SNF", align: "right", cell: (r) => r.snf },
    { key: "clr", header: "CLR", align: "right", cell: (r) => r.clr },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Tanker Dispatch"
        subtitle="Milk sent to a plant or union, by can or by tanker."
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          index={0}
          tone="brand"
          label="Total Liter"
          note="Dispatched on this date"
          icon={Milk}
          value={totalLiter}
          format={(n) => nf(n, 1)}
        />
        <StatCard
          index={1}
          tone="ok"
          label="Entries"
          note="Records for this date"
          icon={Droplets}
          value={rows.length}
          format={(n) => nf(Math.round(n))}
        />
        <StatCard
          index={2}
          tone="warn"
          label="Tanker"
          note="Tanker dispatches"
          icon={Truck}
          value={tankers}
          format={(n) => nf(Math.round(n))}
        />
        <StatCard
          index={3}
          tone="danger"
          label="Can"
          note="Can dispatches"
          icon={Package}
          value={rows.length - tankers}
          format={(n) => nf(Math.round(n))}
        />
      </div>

      <FormCard
        title="Dispatch Info"
        subtitle="Pick the date, party, milk and shift, enter the quantity, then press Submit."
        onSubmit={submit}
      >
        <TextField
          wrapperClassName="xl:col-span-3"
          label="Dispatch Date"
          type="date"
          icon={<CalendarDays size={16} />}
          value={date}
          max={toISO(new Date())}
          onChange={(e) => setDate(e.target.value)}
        />
        <SelectField
          wrapperClassName="xl:col-span-3"
          label="Party"
          value={partyId}
          onChange={setPartyId}
          options={partyOptions}
        />
        <SegmentedField<MilkKind>
          className="xl:col-span-3"
          label="Milk Type"
          value={milk}
          onChange={setMilk}
          options={KIND_OPTIONS}
        />
        <SegmentedField<Shift>
          className="xl:col-span-3"
          label="Shift"
          value={shift}
          onChange={setShift}
          options={SHIFT_OPTIONS}
        />

        <SegmentedField<DispatchType>
          className="xl:col-span-3"
          label="Dispatch Type"
          value={type}
          onChange={(v) => {
            setType(v);
            setCans("");
          }}
          options={DISPATCH_TYPES}
        />
        <TextField
          wrapperClassName="xl:col-span-3"
          label="Can Qty"
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          placeholder="Can Qty"
          disabled={type === 2}
          value={type === 2 ? "" : cans}
          onChange={(e) => setCans(e.target.value)}
        />
        <TextField
          wrapperClassName="xl:col-span-3"
          label="Liter"
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          placeholder="Liter"
          hint={type === 2 ? `Tanker: up to ${TANKER_CAPACITY} L` : undefined}
          value={liter}
          onChange={(e) => setLiter(e.target.value)}
        />
        <TextField
          wrapperClassName="xl:col-span-3"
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
          wrapperClassName="xl:col-span-3"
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
          wrapperClassName="xl:col-span-3"
          label="CLR (Calculated)"
          readOnly
          tabIndex={-1}
          placeholder="CLR (Calculated)"
          value={clr > 0 ? clr.toFixed(2) : ""}
          className="bg-soft/60"
        />
        <div className="flex items-end sm:col-span-2 xl:col-span-6">
          <FormSubmit loading={saving}>Submit</FormSubmit>
        </div>
      </FormCard>

      <div ref={tableRef} className="scroll-mt-20">
      <Panel
        title="Records"
        subtitle={`${rows.length} entr${rows.length === 1 ? "y" : "ies"} on this date`}
        bodyClassName="px-0 pb-0 pt-3"
      >
        {rows.length === 0 ? (
          <EmptyState
            title="No records found"
            text="Nothing was dispatched on the selected date."
          />
        ) : (
          <DataTable
            ariaLabel="Dispatch records"
            columns={columns}
            rows={rows}
            rowKey={(r) => r.key}
          />
        )}
      </Panel>
      </div>

      <Toast message={toast.message} onClose={toast.close} />
    </div>
  );
};

export default Dispatch;
