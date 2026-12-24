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
import { useCentreIds } from "../../../hooks/useCentres";
import { getSession } from "../../../services/session";
import { clearRequestMemo } from "../../../services/http/client";
import { ApiError } from "../../../services/http/errors";
import type {
  CnFarmer,
  CnRow,
} from "../../../services/billing/standardDeduction.api.ts";
import {
  getVlcs,
  saveVlcCommission,
} from "../../../services/billing/vlcStandardDeduction.api.ts";

import { useAutoCategories } from "../../../hooks/useAutoCategories";

const msg = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;

const VlcStandardDeduction: React.FC = () => {
  const toast = useToast();
  const ids = useCentreIds();

  const {
    categories,
    loading: catsLoading,
    error: catsError,
    retry: retryCats,
  } = useAutoCategories();
  const [cat, setCat] = useDraft("cat", "");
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
    flag: string;
    from: string;
    categoryId: string;
  } | null>("applied", null);

  // only the Auto deductions of the Deduction Master are listed here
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
    if (ids.length === 0 || !from || !category || loading) return;
    clearRequestMemo();
    setLoading(true);
    reset();
    const mine = ++ticket.current;
    try {
      const d = await getVlcs(ids, category.flag, from);
      if (mine !== ticket.current) return;
      setLeft(d.farmers);
      setRight(d.saved);
      setApplied({ flag: category.flag, from, categoryId: category.id });
      setLoaded(true);
    } catch (e) {
      if (mine !== ticket.current) return;
      setError(msg(e, "The VLCs could not be loaded."));
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
  };

  const submit = async () => {
    if (saving || !applied) return;
    const bad = right.find((r) => !noNegative(r));
    if (bad)
      return toast(
        `Cow/Buff/Mix cannot be negative (ID ${bad.farmerId})`,
        "warn",
      );
    setSaving(true);
    try {
      const reply = await saveVlcCommission({
        stationId: ids[0] ?? getSession()?.stationId ?? "",
        flag: applied.flag,
        effectiveDate: applied.from,
        code: applied.categoryId,
        rows: right,
      });
      toast(reply || "VLC standard deduction saved");
      reset();
     
      setCat("");
      setFrom(todayISO());
      setGen((g) => g + 1);
    } catch (e) {
      toast(msg(e, "The VLC standard deduction could not be saved."), "warn");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ReportPage title="VLC Standard Deduction">
      <Reveal delay={0.05}>
        <Card>
          <CardHeader
            title={<CardTitle icon={Percent}>VLC Standard Deduction</CardTitle>}
          />
          <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-[14rem_14rem_1fr_1fr]">
            <Field label="Category">
              <Select
                value={category?.id ?? ""}
                disabled={catsLoading || categories.length === 0}
                onChange={(e) => {
                  setCat(e.target.value);
                }}
              >
                {categories.length === 0 && (
                  <option value="">
                    {catsLoading ? "Loading…" : "No auto deduction found"}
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
            <div className="flex items-end sm:col-span-1">
              <Button
                className="w-full bg-ok text-white hover:bg-ok/90"
                icon={<Users size={16} />}
                loading={loading}
                disabled={ids.length === 0 || !from || !category}
                onClick={() => void show()}
              >
                Show Farmers
              </Button>
            </div>
            <div className="flex items-end sm:col-span-1">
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

export default VlcStandardDeduction;