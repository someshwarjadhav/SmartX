import { useDraft } from "../../../hooks/useDraft";
import type * as React from "react";
import { useMemo, useRef, useState } from "react";
import { Percent, Save, Users } from "lucide-react";
import { Card, CardHeader } from "../../../components/operations/ui/Card";
import { Button } from "../../../components/operations/ui/Button";
import { Field, Input, Select } from "../../../components/operations/ui/Fields";
import {
  CardTitle,
  ReportPage,
  Reveal,
} from "../../../components/operations/ReportKit";
import { ErrorBlock } from "../../../components/operations/Widget";
import { MilkLoader } from "../../../components/operations/MilkLoader";
import { useSmoothLoading } from "../../../hooks/useSmoothLoading";
import {
  RateTransfer,
  noNegative,
} from "../../../components/operations/billing/RateTransfer";
import { useToast } from "../../../context/ToastContext";
import { todayISO } from "../../../lib/portal/format";
import { useCentreOptions } from "../../../hooks/useCentres";
import { useHeadCategories } from "../../../hooks/useHeadCategories";
import { clearRequestMemo } from "../../../services/http/client";
import { ApiError } from "../../../services/http/errors";
import { plantId } from "../../../services/http/sealedPost";
import {
  STANDARD_FORM_TYPES,
  getFarmers,
  saveCommission,
  type CnFarmer,
  type CnRow,
} from "../../../services/billing/standardDeduction.api.ts";

const msg = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;

const StandardDeduction: React.FC = () => {
  const toast = useToast();
  const centres = useCentreOptions();

  const [vlc, setVlc] = useDraft("vlc", "");
  const {
    heads,
    loading: catsLoading,
    error: catsError,
    retry: retryCats,
  } = useHeadCategories();

  const [dedType, setDedType] = useDraft<string>("dedType", STANDARD_FORM_TYPES[0] ?? "");
  const [cat, setCat] = useDraft("cat", "");
  // the Deduction list follows the picked Deduction Type
  const categories = useMemo(
    () => (dedType ? heads.filter((h) => h.type === dedType) : []),
    [heads, dedType],
  );
  const [from, setFrom] = useDraft("from", todayISO());

  const [left, setLeft] = useDraft<CnFarmer[]>("left", []);
  const [right, setRight] = useDraft<CnRow[]>("right", []);
  const [loading, setLoading] = useState(false);
  const showLoader = useSmoothLoading(loading);
  const ticket = useRef(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useDraft("loaded", false);
  const [gen, setGen] = useState(0);

  const [applied, setApplied] = useDraft<{
    vlcId: string;
    from: string;
    categoryId: string;
  } | null>("applied", null);

  const vlcId = vlc || centres[0]?.id || "";

  const category = useMemo(
    () => categories.find((c) => c.id === cat) ?? categories[0],
    [categories, cat],
  );

  const reset = () => {
    setLeft([]);
    setRight([]);
    setLoaded(false);
    setApplied(null);
    setError(null);
  };

  const show = async () => {
    if (!vlcId || !from || !category || loading) return;
    clearRequestMemo();
    setLoading(true);
    reset();
    const mine = ++ticket.current;
    try {
      const d = await getFarmers(vlcId, from, category.id);
      if (mine !== ticket.current) return;
      setLeft(d.farmers);
      setRight(d.saved);
      setApplied({ vlcId, from, categoryId: category.id });
      setLoaded(true);
    } catch (e) {
      if (mine !== ticket.current) return;
      setError(msg(e, "The farmers could not be loaded."));
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
  };

  const submit = async () => {
    if (saving || !applied) return;
    const bad = right.find((r) => !noNegative(r));
    if (bad)
      return toast(
        `Cow/Buff/Mix cannot be negative (Farmer ${bad.farmerId})`,
        "warn",
      );
    setSaving(true);
    try {
      const reply = await saveCommission({
        vlcid: applied.vlcId,
        effectiveDate: applied.from,
        code: applied.categoryId,
        orderNo: String(plantId()),
        rows: right,
      });
      toast(reply || "Standard deduction saved");
      reset();

      setVlc("");
      setDedType(STANDARD_FORM_TYPES[0] ?? "");
      setCat("");
      setFrom(todayISO());
      setGen((g) => g + 1);
    } catch (e) {
      if (import.meta.env.DEV)
        console.error("[standard-deduction] Submit failed. Real error:", e);
      toast(msg(e, "The standard deduction could not be saved."), "warn");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ReportPage title="Standard Deduction">
      <Reveal delay={0.05}>
        <Card>
          <CardHeader
            title={<CardTitle icon={Percent}>Standard Deduction</CardTitle>}
          />
          <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
            <Field label="VLC Name" className="sm:col-span-2 lg:col-span-1">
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
            <Field label="Deduction Type">
              <Select
                value={dedType}
                onChange={(e) => {
                  setDedType(e.target.value);
                  setCat("");
                }}
              >
                {STANDARD_FORM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Deduction">
              <Select
                value={category?.id ?? ""}
                disabled={catsLoading || categories.length === 0}
                onChange={(e) => {
                  setCat(e.target.value);
                }}
              >
                {categories.length === 0 && (
                  <option value="">
                    {catsLoading ? "Loading…" : "No deduction found"}
                  </option>
                )}
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="From Date">
              <Input
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                }}
              />
            </Field>
            <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2 sm:gap-4 lg:col-span-4">
              <Button
                className="w-full bg-ok text-white hover:bg-ok/90"
                icon={<Users size={16} />}
                loading={loading}
                disabled={!vlcId || !from || !category}
                onClick={() => void show()}
              >
                Show Farmers
              </Button>
              <Button
                className="w-full"
                icon={<Save size={16} />}
                loading={saving}
                disabled={!loaded}
                onClick={() => void submit()}
              >
                Submit
              </Button>
            </div>
          </div>
        </Card>
      </Reveal>

      {catsError && (
        <ErrorBlock
          message={catsError}
          onRetry={retryCats}
          busy={catsLoading}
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

      <Reveal delay={0.1}>
        {showLoader ? (
          <Card>
            <MilkLoader label="Loading list…" />
          </Card>
        ) : (
          <RateTransfer
            key={gen}
            left={left}
            right={right}
            loaded={loaded}
            onChange={(l, r) => {
              setLeft(l);
              setRight(r);
            }}
            onWarn={(m) => toast(m, "warn")}
          />
        )}
      </Reveal>
    </ReportPage>
  );
};

export default StandardDeduction;
