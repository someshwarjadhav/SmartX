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
import { ApiError } from "../../../services/http/errors";
import {
  listHeads,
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

  const [heads, setHeads] = useState<DeductionHead[]>([]);
  const [code, setCode] = useState("");
  const [auto, setAuto] = useState<AdjustAccount[]>([]);
  const [manual, setManual] = useState<AdjustAccount[]>([]);
  const [saved, setSaved] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gen, setGen] = useState(0);
  const alive = useRef(true);
  const ticket = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  
  const loadLists = useCallback(async (headCode: string) => {
    const mine = ++ticket.current;
    setLoading(true);
    setError(null);
    try {
      const d = await getAdjust(headCode);
      if (!alive.current || mine !== ticket.current) return;
      setAuto(d.auto);
      setManual(d.manual);
      setSaved(idsOf(d.auto));
      setGen((g) => g + 1); 
    } catch (e) {
      if (alive.current && mine === ticket.current)
        setError(msg(e, "The accounts could not be loaded."));
    } finally {
      if (alive.current && mine === ticket.current) setLoading(false);
    }
  }, []);

 
  const loadHeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listHeads();
      if (!alive.current) return;
      setHeads(list);
      if (list.length) {
        setCode(list[0].code);
        await loadLists(list[0].code);
      } else {
        setLoading(false);
      }
    } catch (e) {
      if (alive.current) {
        setError(msg(e, "The deductions could not be loaded."));
        setLoading(false);
      }
    }
  }, [loadLists]);

  useEffect(() => {
    void loadHeads();
  }, [loadHeads]);

  const dirty = useMemo(() => idsOf(auto) !== saved, [auto, saved]);

  const pickHead = (next: string) => {
    if (next === code) return;
    if (dirty && !window.confirm("Unsaved changes will be lost. Continue?"))
      return;
    setCode(next);
    void loadLists(next);
  };

  const submit = async () => {
    if (saving || !code) return;
    setSaving(true);
    try {
      await saveAdjust(
        code,
        auto.map((a) => a.id),
      );
      setSaved(idsOf(auto));
      toast("Adjust master saved");
    } catch (e) {
      toast(msg(e, "The adjust master could not be saved."), "warn");
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  return (
    <ReportPage
      title="Adjust Master"
      subtitle="Choose which accounts are cut automatically for a deduction and which are entered manually."
    >
      {error ? (
        <ErrorBlock
          message={error}
          onRetry={() => void (code ? loadLists(code) : loadHeads())}
          busy={loading}
        />
      ) : (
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
              <div className="grid gap-4 p-4 sm:p-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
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
                  disabled={!code || loading || !dirty}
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
                <MilkLoader label="Loading accounts…" />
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
