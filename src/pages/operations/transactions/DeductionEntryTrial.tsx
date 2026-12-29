import { validateDateRange } from "../../../lib/dateRange";
import type * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, PackageCheck, Save, Wallet } from "lucide-react";
import { Card, CardHeader } from "../../../components/operations/ui/Card";
import { Button } from "../../../components/operations/ui/Button";
import { Field, Input, Select } from "../../../components/operations/ui/Fields";
import { PastDateInput } from "../../../components/operations/ui/PastDateInput";
import { useBillToDate } from "../../../hooks/useBillToDate";
import { MilkLoader } from "../../../components/operations/MilkLoader";
import {
  CardTitle,
  ReportPage,
  Reveal,
} from "../../../components/operations/ReportKit";
import { ErrorBlock } from "../../../components/operations/Widget";
import { useSmoothLoading } from "../../../hooks/useSmoothLoading";
import { useCentreOptions } from "../../../hooks/useCentres";
import { useToast } from "../../../context/ToastContext";
import { cn } from "../../../lib/portal/cn";
import { inr, todayISO } from "../../../lib/portal/format";
import { clearRequestMemo } from "../../../services/http/client";
import { ApiError } from "../../../services/http/errors";
import {
  calcRow,
  extraColumns,
  getDeductionTypes,
  getDeductions,
  money,
  saveDeductions,
  toNum,
  two,
  TRIAL_LIST_PATH,
  type DeductionRow,
  type DeductionType,
} from "../../../services/transaction/deductionEntry.api";
import { getPriorityList } from "../../../services/billing/deductionPriority.api";
import {
  cutByPriority,
  limitDeduction,
} from "../../../services/billing/priorityCut";

const rs = (v: number): string => `${v < 0 ? "-" : ""}${inr(Math.abs(v), 2)}`;

const rsText = (v: string | undefined): string =>
  v && /^-?\d+(\.\d+)?$/.test(v.trim()) ? rs(parseFloat(v)) : v || "—";

const msg = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;

const FROZEN_NOTE = /already\s*(done|froz|freez)|bill\s*(is\s*)?frozen/i;

const th =
  "whitespace-nowrap border-b border-line bg-soft/70 px-4 py-3 text-left text-xs font-semibold text-mute first:rounded-tl-xl last:rounded-tr-xl";

const td =
  "grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] items-center gap-3 py-1.5 text-right text-sm before:min-w-0 before:break-words before:text-left before:text-xs before:font-semibold before:text-mute before:content-[attr(data-label)] xl:table-cell xl:whitespace-nowrap xl:border-b xl:border-line/70 xl:px-4 xl:py-3 xl:text-left xl:before:hidden";

const DeductionEntryTrial: React.FC = () => {
  const toast = useToast();
  const centres = useCentreOptions();

  const [vlc, setVlc] = useState("");
  const [types, setTypes] = useState<DeductionType[]>([]);
  const [typeCode, setTypeCode] = useState("");
  const [typesLoading, setTypesLoading] = useState(false);
  const [typesError, setTypesError] = useState<string | null>(null);
  const [typesTick, setTypesTick] = useState(0);
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  useBillToDate(from, setTo);

  const [isZero, setIsZero] = useState(false);

  const [rows, setRows] = useState<DeductionRow[]>([]);

  const [typed, setTyped] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const showLoader = useSmoothLoading(loading);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ticket = useRef(0);
  const [note, setNote] = useState("");

  type Applied = { vlcId: string; typeCode: string; from: string; to: string };
  const [applied, setApplied] = useState<Applied | null>(null);

  const vlcId = vlc || centres[0]?.id || "";
  const frozen = FROZEN_NOTE.test(note);

  const reset = () => {
    ticket.current++;
    setRows([]);
    setTyped({});
    setLoaded(false);
    setApplied(null);
    setNote("");
    setError(null);
    setLoading(false);
  };

  useEffect(() => {
    if (!vlcId) return;
    let alive = true;
    setTypesLoading(true);
    setTypesError(null);
    getDeductionTypes(vlcId)
      .then((list) => {
        if (!alive) return;
        setTypes(list);
        setTypeCode((cur) =>
          list.some((t) => t.code === cur) ? cur : (list[0]?.code ?? ""),
        );
      })
      .catch((e) => {
        if (!alive) return;
        setTypes([]);
        setTypeCode("");
        setTypesError(msg(e, "The deduction types could not be loaded."));
      })
      .finally(() => {
        if (alive) setTypesLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [vlcId, typesTick]);

  const show = async (f: Applied = { vlcId, typeCode, from, to }) => {
    if (!f.vlcId || !f.typeCode || loading) return;
    if (validateDateRange(f.from, f.to)) return;
    clearRequestMemo();
    reset();
    setLoading(true);
    const mine = ticket.current;
    let message = "";
    try {
      const [found, heads] = await Promise.all([
        getDeductions(
          { vlcid: f.vlcId, reftype: f.typeCode, from: f.from, to: f.to },
          TRIAL_LIST_PATH,
          (m) => {
            message = m;
          },
        ),
        getPriorityList(),
      ]);
      const list = found.map((r) => cutByPriority(r, heads, f.typeCode));
      if (mine !== ticket.current) return;
      setRows(list);
      setNote(message);
      setTyped(
        Object.fromEntries(list.map((r) => [r.farmerId, two(r.deduction)])),
      );
      setApplied(f);
      setLoaded(true);
    } catch (e) {
      if (mine !== ticket.current) return;
      setError(msg(e, "The farmers could not be loaded."));
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
  };

  const extras = useMemo(() => extraColumns(rows), [rows]);

  const view = useMemo(
    () =>
      rows.map((row) => {
        if (frozen) {
          const bill = row.finalBillAmount ?? row.billAmount;
          return {
            row,
            text: two(row.deduction),
            calc: {
              payable: Math.max(0, money(bill - row.deduction)),
              remaining: row.remaining,
              error: null,
            },
          };
        }
        const raw = typed[row.farmerId] ?? two(row.deduction);
        const amount = limitDeduction(row, toNum(raw), isZero);
        const text = toNum(raw) === amount ? raw : two(amount);
        return { row, text, calc: calcRow(row, amount, isZero) };
      }),
    [rows, typed, isZero, frozen],
  );

  const totals = useMemo(
    () => ({
      deduction: view.reduce((s, v) => s + toNum(v.text), 0),
      payable: view.reduce((s, v) => s + v.calc.payable, 0),
    }),
    [view],
  );

  const setText = (id: string, value: string) =>
    setTyped((t) => ({ ...t, [id]: value }));

  const commit = (id: string) => {
    const v = view.find((x) => x.row.farmerId === id);
    if (v) setText(id, two(toNum(v.text)));
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, id: string) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    commit(id);
    const boxes = Array.from(
      document.querySelectorAll<HTMLInputElement>("[data-ded-box]"),
    );
    boxes[boxes.indexOf(e.currentTarget) + 1]?.focus();
  };

  const submit = async () => {
    if (saving || frozen || !loaded || !applied || view.length === 0) return;
    setSaving(true);
    try {
      const reply = await saveDeductions({
        vlcid: applied.vlcId,
        reftype: applied.typeCode,
        from: applied.from,
        to: applied.to,
        allowOverRemaining: isZero,
        rows: view.map((v) => ({ row: v.row, deduction: toNum(v.text) })),
      });
      toast(reply || "Deduction saved");
      setSaving(false);
      await show(applied);
    } catch (e) {
      setError(msg(e, "The deduction could not be saved."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ReportPage title="Deduction Entry Trial">
      <Reveal delay={0.05}>
        <Card>
          <CardHeader
            title={<CardTitle icon={Wallet}>Bill Deduction</CardTitle>}
          />
          <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
            <Field label="VLC Name" className="sm:col-span-1 lg:col-span-2">
              <Select
                value={vlcId}
                onChange={(e) => {
                  setVlc(e.target.value);
                }}
              >
                {centres.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="min-w-0 sm:col-span-1 lg:col-span-2">
              <Field label="Deduction Type">
                <Select
                  value={typeCode}
                  disabled={typesLoading || types.length === 0}
                  onChange={(e) => {
                    setTypeCode(e.target.value);
                  }}
                >
                  {types.length === 0 && (
                    <option value="">
                      {typesLoading ? "Loading…" : "No type found"}
                    </option>
                  )}
                  {types.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <label className="mt-2 flex w-fit max-w-full cursor-pointer select-none items-start gap-2 text-sm font-medium text-ink">
                <input
                  type="checkbox"
                  checked={isZero}
                  disabled={frozen}
                  onChange={(e) => setIsZero(e.target.checked)}
                  className="mt-0.5 h-[18px] w-[18px] shrink-0 cursor-pointer rounded border-line accent-brand"
                />
                <span className="min-w-0 break-words">
                  Is Zero Deduction Allowed?
                </span>
              </label>
            </div>

            <Field label="From Date">
              <PastDateInput
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                }}
              />
            </Field>
            <Field label="To Date">
              <PastDateInput
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                }}
              />
            </Field>
            <div className="grid grid-cols-2 items-end gap-3 sm:col-span-2 sm:gap-4 lg:self-end">
              <Button
                className="h-11 w-full min-w-0 px-3 sm:px-4"
                icon={<Eye size={16} />}
                loading={loading}
                disabled={!vlcId || !typeCode || !from || !to}
                onClick={() => void show()}
              >
                Show
              </Button>
              <Button
                className="h-11 w-full min-w-0 bg-ok px-3 text-white hover:bg-ok/90 sm:px-4"
                icon={<Save size={16} />}
                loading={saving}
                disabled={frozen || !loaded || view.length === 0}
                onClick={() => void submit()}
              >
                Submit
              </Button>
            </div>
            {note && (
              <p
                role="status"
                className="text-left text-sm font-bold text-red-600 sm:col-span-2 lg:col-span-4"
              >
                {note}
              </p>
            )}
          </div>
        </Card>
      </Reveal>

      {typesError && (
        <ErrorBlock
          message={typesError}
          onRetry={() => setTypesTick((n) => n + 1)}
          busy={typesLoading}
          compact
        />
      )}

      {error && (
        <ErrorBlock
          message={error}
          onRetry={() => void show()}
          busy={loading}
        />
      )}

      {(showLoader || loaded) && (
        <Reveal delay={0.1}>
          <Card>
            {showLoader ? (
              <MilkLoader label="Loading farmers…" />
            ) : view.length === 0 ? (
              <p className="flex items-center justify-center gap-2 px-6 py-10 text-center text-sm text-mute">
                <PackageCheck size={16} />
                No record found for this VLC and these dates.
              </p>
            ) : (
              <>
                <CardHeader
                  title={<CardTitle icon={Wallet}>Farmers</CardTitle>}
                  subtitle={`${view.length} farmer${view.length === 1 ? "" : "s"} · Deduction ${rs(totals.deduction)} · Final Bill ${rs(totals.payable)}`}
                />
                <div className="max-w-full overflow-x-auto p-3 sm:p-4">
                  <table className="block w-full border-separate border-spacing-0 text-sm xl:table xl:min-w-[1100px]">
                    <thead className="hidden xl:table-header-group">
                      <tr>
                        <th className={th}>Farmer Id</th>
                        <th className={th}>Farmer Name</th>
                        <th className={th}>Ded Amount</th>
                        <th className={th}>Final Bill Amount</th>
                        <th className={th}>Rem Ded Amount</th>
                        <th className={th}>Bill Amount</th>
                        {extras.map((c) => (
                          <th key={c.key} className={th}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="block xl:table-row-group">
                      {view.map(({ row, text, calc }) => (
                        <tr
                          key={row.farmerId}
                          className="mb-3 block rounded-xl border border-line bg-panel px-3 py-2 shadow-card xl:mb-0 xl:table-row xl:rounded-none xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none xl:hover:bg-brand/[0.06]"
                        >
                          <td className={td} data-label="Farmer Id">
                            <span className="font-semibold">
                              {row.farmerId}
                            </span>
                          </td>
                          <td className={td} data-label="Farmer Name">
                            <span className="min-w-0 break-words text-right md:text-left">
                              {row.farmerName || "—"}
                            </span>
                          </td>
                          <td
                            className={cn(td, "xl:align-top")}
                            data-label="Ded Amount"
                          >
                            <div className="w-40 max-w-full xl:w-36">
                              <Input
                                data-ded-box
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="any"
                                aria-label={`Deduction for farmer ${row.farmerId}`}
                                value={text}
                                disabled={frozen}
                                onChange={(e) =>
                                  setText(row.farmerId, e.target.value)
                                }
                                onBlur={() => commit(row.farmerId)}
                                onKeyDown={(e) => onKey(e, row.farmerId)}
                                className="h-10 text-right"
                              />
                            </div>
                          </td>
                          <td
                            className={cn(td, "font-semibold tnum")}
                            data-label="Final Bill Amount"
                          >
                            {rs(calc.payable)}
                          </td>
                          <td
                            className={cn(td, "tnum")}
                            data-label="Rem Ded Amount"
                          >
                            {rs(calc.remaining)}
                          </td>
                          <td
                            className={cn(td, "tnum")}
                            data-label="Bill Amount"
                          >
                            {rs(row.billAmount)}
                          </td>
                          {extras.map((c) => (
                            <td
                              key={c.key}
                              className={cn(td, "tnum")}
                              data-label={c.label}
                            >
                              {rsText(row.extras?.[c.key])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </Reveal>
      )}
    </ReportPage>
  );
};

export default DeductionEntryTrial;
