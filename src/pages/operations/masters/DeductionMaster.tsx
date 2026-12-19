import type * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Layers,
  Pencil,
  RotateCcw,
  Save,
  Search,
} from "lucide-react";
import { Card, CardHeader } from "../../../components/operations/ui/Card";
import { Button } from "../../../components/operations/ui/Button";
import { Badge } from "../../../components/operations/ui/Badge";
import { Field, Input, Select } from "../../../components/operations/ui/Fields";
import {
  DataTable,
  type Column,
} from "../../../components/operations/ui/DataTable";
import { ErrorBlock } from "../../../components/operations/Widget";
import { MilkLoader } from "../../../components/operations/MilkLoader";
import { EmptyState } from "../../../components/operations/EmptyState";
import {
  CardTitle,
  ReportPage,
  Reveal,
} from "../../../components/operations/ReportKit";
import { useToast } from "../../../context/ToastContext";
import { ApiError } from "../../../services/http/errors";
import {
  getPriorityList,
} from "../../../services/billing/deductionPriority.api";
import {
  DEDUCTION_TYPES,
  NAME_MAX,
  NATURES,
  emptyHead,
  saveHead,
  validateHead,
  type DeductionHead,
  type HeadErrors,
  type HeadInput,
  type Nature,
} from "../../../services/master/deductionMaster.api";

const TYPE_TONE: Record<string, "brand" | "ok" | "warn" | "neutral"> = {
  Standard: "brand",
  Percentage: "ok",
  Variable: "warn",
  Fix: "neutral",
  "On Bill Wise": "brand",
};

const msg = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;

/** The slot is always there (fixed height), so an error message never moves the fields around. */
const Err: React.FC<{ text?: string }> = ({ text }) => (
  <span className="mt-2 block h-4 text-xs font-semibold leading-4 text-danger">
    {text}
  </span>
);

const invalid = (e?: string) =>
  e ? "border-danger focus:border-danger focus:ring-danger/20" : "";

const NatureBadge: React.FC<{ nature: Nature }> = ({ nature }) => (
  <Badge tone={nature === "Addition" ? "ok" : "warn"} dot>
    {nature}
  </Badge>
);

const DeductionMaster: React.FC = () => {
  const toast = useToast();

  const [rows, setRows] = useState<DeductionHead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const [editing, setEditing] = useState<DeductionHead | null>(null);
  const [form, setForm] = useState<HeadInput>(emptyHead());
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await getPriorityList();
      if (alive.current) setRows(list);
    } catch (e) {
      if (alive.current)
        setError(msg(e, "The deduction list could not be loaded."));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const errors: HeadErrors = useMemo(
    () => (submitted ? validateHead(form, rows, editing?.code) : {}),
    [submitted, form, rows, editing],
  );

  const set = <K extends keyof HeadInput>(k: K, v: HeadInput[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const openEdit = (h: DeductionHead) => {
    setEditing(h);
    setForm({ name: h.name, type: h.type, nature: h.nature, active: h.active });
    setSubmitted(false);
    window.setTimeout(
      () =>
        formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50,
    );
  };

  const resetForm = useCallback(() => {
    if (saving) return;
    setEditing(null);
    setForm(emptyHead());
    setSubmitted(false);
  }, [saving]);

  const submit = async () => {
    if (saving) return;
    setSubmitted(true);
    if (Object.keys(validateHead(form, rows, editing?.code)).length) return;
    setSaving(true);
    try {
      const saved = await saveHead(form, editing ?? undefined);
      toast(
        editing
          ? `${saved.name} updated`
          : `${saved.name} added`,
      );
      setEditing(null);
      setForm(emptyHead());
      setSubmitted(false);
      await load();
    } catch (e) {
      toast(msg(e, "The deduction could not be saved."), "warn");
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return rows;
    return rows.filter((r) =>
      [r.code, r.name, r.type, r.mode, r.nature, r.active ? "active" : "inactive"].some((x) =>
        x.toLowerCase().includes(t),
      ),
    );
  }, [rows, q]);

  const stop = (e: React.MouseEvent) => e.stopPropagation();

  const columns: Column<DeductionHead>[] = [
    {
      key: "order",
      header: "Order",
      cell: (r) => (
        <span className="tnum grid h-8 w-8 place-items-center rounded-full bg-brand/10 text-xs font-bold text-brand">
          {rows.findIndex((x) => x.code === r.code) + 1}
        </span>
      ),
    },
    {
      key: "code",
      header: "Code",
      cell: (r) => (
        <span className="inline-flex rounded-lg bg-brand/10 px-2.5 py-1 text-xs font-bold text-brand">
          {r.code}
        </span>
      ),
    },
    {
      key: "name",
      header: "Deduction Name",
      cell: (r) => <span className="font-semibold">{r.name}</span>,
    },
    {
      key: "type",
      header: "Deduction Type",
      cell: (r) => <Badge tone={TYPE_TONE[r.type] ?? "neutral"}>{r.type}</Badge>,
    },
    {
      key: "mode",
      header: "Auto / Manual",
      cell: (r) => (
        <Badge tone={r.mode === "Manual" ? "warn" : "ok"} dot>
          {r.mode}
        </Badge>
      ),
    },
    {
      key: "nature",
      header: "Deduction/Addition",
      cell: (r) => <NatureBadge nature={r.nature} />,
    },
    {
      key: "active",
      header: "Is Active",
      cell: (r) => (
        <Badge tone={r.active ? "ok" : "neutral"} dot>
          {r.active ? "Active" : "Inactive"}
        </Badge>
      ),
    },
    {
      key: "edit",
      header: "Edit",
      align: "center",
      cell: (r) => (
        <span onClick={stop}>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Edit ${r.name}`}
            title="Edit"
            icon={<Pencil size={14} />}
            onClick={() => openEdit(r)}
          />
        </span>
      ),
    },
  ];

  return (
    <ReportPage
      title="Deduction Master"
      subtitle="Heads that can be cut from (or added to) a farmer's bill, such as Milk Advance, Cattle Feed or Commission."
    >
      {error ? (
        <ErrorBlock message={error} onRetry={() => void load()} busy={loading} />
      ) : (
        <>
        <Reveal delay={0.05}>
          <div ref={formRef} className="scroll-mt-4">
            <Card>
              <CardHeader
                title={
                  <CardTitle icon={Layers}>
                    {editing ? `Edit Deduction ${editing.code}` : "Deduction Information"}
                  </CardTitle>
                }
                subtitle={
                  editing
                    ? `Code ${editing.code}`
                    : "A new code is given automatically."
                }
                action={
                  editing ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<RotateCcw size={14} />}
                      onClick={resetForm}
                    >
                      Cancel edit
                    </Button>
                  ) : undefined
                }
              />
              <div
                className="space-y-5 px-5 pb-5 pt-3 sm:px-6 sm:pb-6"
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    e.target instanceof HTMLInputElement
                  ) {
                    e.preventDefault();
                    void submit();
                  }
                }}
              >
                <div className="grid items-start gap-4 md:grid-cols-3">
                  <div>
                    <Field label="Deduction Name" required>
                      <Input
                        autoFocus
                        value={form.name}
                        maxLength={NAME_MAX}
                        placeholder="Enter deduction name"
                        autoComplete="off"
                        aria-invalid={!!errors.name}
                        className={invalid(errors.name)}
                        onChange={(e) => set("name", e.target.value)}
                      />
                    </Field>
                    <Err text={errors.name} />
                  </div>
                  <div>
                    <Field label="Deduction Type" required>
                      <Select
                        value={form.type}
                        aria-invalid={!!errors.type}
                        className={invalid(errors.type)}
                        onChange={(e) =>
                          set("type", e.target.value as HeadInput["type"])
                        }
                      >
                        <option value="">Select Deduction Type</option>
                        {DEDUCTION_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Err text={errors.type} />
                  </div>
                  <div>
                    <Field label="Deduction / Addition" required>
                      <Select
                        value={form.nature}
                        aria-invalid={!!errors.nature}
                        className={invalid(errors.nature)}
                        onChange={(e) =>
                          set("nature", e.target.value as HeadInput["nature"])
                        }
                      >
                        <option value="">Select Deduction / Addition</option>
                        {NATURES.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Err text={errors.nature} />
                  </div>
                  <div>
                    <Field label="Is Active">
                      <Select
                        value={form.active ? "1" : "0"}
                        onChange={(e) => set("active", e.target.value === "1")}
                      >
                        <option value="1">Active</option>
                        <option value="0">Inactive</option>
                      </Select>
                    </Field>
                    <Err />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Button
                    size="lg"
                    className="h-11 w-full bg-gradient-to-r from-brand to-glow"
                    icon={<Save size={15} />}
                    loading={saving}
                    onClick={() => void submit()}
                  >
                    {editing ? "Update" : "Save"}
                  </Button>
                  <Button
                    size="lg"
                    className="h-11 w-full"
                    variant="outline"
                    icon={<RotateCcw size={15} />}
                    disabled={saving}
                    onClick={resetForm}
                  >
                    Reset
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </Reveal>

        <Reveal delay={0.1}>
          <Card>
            <CardHeader
              title={<CardTitle icon={Layers}>Deductions</CardTitle>}
              subtitle={loading ? undefined : `${rows.length} in total`}
            />
            <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="w-full sm:max-w-sm">
                <Input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search deduction..."
                  aria-label="Search deduction"
                  icon={<Search size={16} />}
                />
              </div>
            </div>

            {loading ? (
              <MilkLoader label="Loading deductions…" />
            ) : (
              <DataTable
                columns={columns}
                rows={shown}
                rowKey={(r) => r.code}
                empty={
                  <EmptyState
                    title={q ? "No deduction matches your search" : "No deductions yet"}
                    hint={
                      q
                        ? "Try another name, code or type."
                        : "Use the form above to create the first one."
                    }
                  />
                }
              />
            )}

          </Card>
        </Reveal>
        </>
      )}

    </ReportPage>
  );
};

export default DeductionMaster;