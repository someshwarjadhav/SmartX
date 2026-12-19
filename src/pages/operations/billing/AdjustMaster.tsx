import type * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Save, Scale } from "lucide-react";
import { Card, CardHeader } from "../../../components/operations/ui/Card";
import { Button } from "../../../components/operations/ui/Button";
import { Badge } from "../../../components/operations/ui/Badge";
import { Field, Select } from "../../../components/operations/ui/Fields";
import { ErrorBlock } from "../../../components/operations/Widget";
import { MilkLoader } from "../../../components/operations/MilkLoader";
import {
  CardTitle,
  ReportPage,
  Reveal,
} from "../../../components/operations/ReportKit";
import { AdjustTransfer } from "../../../components/operations/billing/AdjustTransfer";
import { useToast } from "../../../context/ToastContext";
import { useCentreOptions } from "../../../hooks/useCentres";
import { ApiError } from "../../../services/http/errors";
import {
  listActiveHeads,
  type DeductionHead,
} from "../../../services/master/deductionMaster.api";
import {
  getAdjust,
  saveAdjust,
  type AdjustAccount,
} from "../../../services/billing/adjustMaster.api";

const msg = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;

const idsOf = (rows: AdjustAccount[]) => rows.map((r) => r.id).join(",");

const AdjustMaster: React.FC = () => {
  const toast = useToast();
  const centres = useCentreOptions();

  const [heads, setHeads] = useState<DeductionHead[]>([]);
  const [station, setStation] = useState("");
  const [code, setCode] = useState("");
  const [auto, setAuto] = useState<AdjustAccount[]>([]);
  const [manual, setManual] = useState<AdjustAccount[]>([]);
  const [saved, setSaved] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [headsFailed, setHeadsFailed] = useState(false);
  const [gen, setGen] = useState(0);
  const alive = useRef(true);
  const ticket = useRef(0);

  const stationId = station || centres[0]?.id || "";

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const headsRef = useRef<DeductionHead[]>([]);
  headsRef.current = heads;

  const loadLists = useCallback(async (vlc: string, headCode: string) => {
    const mine = ++ticket.current;
    setLoading(true);
    setError(null);
    try {
      const manual =
        headsRef.current.find((h) => h.code === headCode)?.mode === "Manual";
      const d = await getAdjust(vlc, headCode, manual);
      if (!alive.current || mine !== ticket.current) return;
      setAuto(d.auto);
      setManual(d.manual);
     
      setSaved(d.isDefault ? "default" : idsOf(d.auto));
      setGen((g) => g + 1);
    } catch (e) {
      if (alive.current && mine === ticket.current) {
        setAuto([]);
        setManual([]);
        setSaved("");
        setError(msg(e, "The farmers could not be loaded."));
      }
    } finally {
      if (alive.current && mine === ticket.current) setLoading(false);
    }
  }, []);

  const loadHeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    setHeadsFailed(false);
    try {
      const list = await listActiveHeads();
      if (!alive.current) return;
      setHeads(list);
      setCode((c) => c || list[0]?.code || "");
      if (!list.length) setLoading(false);
    } catch (e) {
      if (alive.current) {
        setHeadsFailed(true);
        setError(msg(e, "The deductions could not be loaded."));
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadHeads();
  }, [loadHeads]);

  useEffect(() => {
    if (!stationId || !code) return;
    void loadLists(stationId, code);
  }, [stationId, code, loadLists]);

  const dirty = useMemo(() => idsOf(auto) !== saved, [auto, saved]);

  const pickHead = (next: string) => {
    if (next === code) return;
    setCode(next);
  };

  const pickStation = (next: string) => {
    if (next === stationId) return;
    setStation(next);
  };

  const submit = async () => {
    if (saving || !code || !stationId) return;
    setSaving(true);
    try {
      const reply = await saveAdjust(stationId, code, auto, manual);
      setSaved(idsOf(auto));
      toast(reply || "Adjust master saved");
    } catch (e) {
      toast(
        e instanceof ApiError && (e.kind === "auth" || e.kind === "config")
          ? e.message
          : "The adjust master could not be saved. Please try again.",
      );
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  return (
    <ReportPage
      title="Adjust Master"
      subtitle="Choose which farmers are cut automatically for a deduction and which are entered manually."
    >
      {error && (
        <ErrorBlock
          message={error}
          onRetry={() =>
            void (headsFailed || !code || !stationId
              ? loadHeads()
              : loadLists(stationId, code))
          }
          busy={loading}
        />
      )}

      {!headsFailed && (
        <>
          <Reveal delay={0.05}>
            <Card>
              <CardHeader
                title={<CardTitle icon={Scale}>Adjust Master</CardTitle>}
                action={
                  dirty ? (
                    <Badge tone="warn" dot>
                      Unsaved changes
                    </Badge>
                  ) : undefined
                }
              />
              <div className="grid gap-4 p-4 sm:p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
                <Field label="Station">
                  <Select
                    value={stationId}
                    disabled={centres.length === 0}
                    onChange={(e) => pickStation(e.target.value)}
                  >
                    {centres.length === 0 && (
                      <option value="">No station found</option>
                    )}
                    {centres.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Deduction Name">
                  <Select
                    value={code}
                    disabled={heads.length === 0}
                    onChange={(e) => pickHead(e.target.value)}
                  >
                    {heads.length === 0 && (
                      <option value="">No deduction found</option>
                    )}
                    {heads.map((h) => (
                      <option key={h.code} value={h.code}>
                        {h.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button
                  className="w-full md:w-auto md:min-w-36"
                  icon={<Save size={16} />}
                  loading={saving}
                  disabled={!code || !stationId || loading || !dirty}
                  onClick={() => void submit()}
                >
                  Submit
                </Button>
              </div>
            </Card>
          </Reveal>

          <Reveal delay={0.1}>
            {loading ? (
              <Card>
                <MilkLoader label="Loading farmers…" />
              </Card>
            ) : (
              <AdjustTransfer
                key={gen}
                auto={auto}
                manual={manual}
                onChange={(a, m) => {
                  setAuto(a);
                  setManual(m);
                }}
              />
            )}
          </Reveal>
        </>
      )}
    </ReportPage>
  );
};

export default AdjustMaster;