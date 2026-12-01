import type * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Save } from "lucide-react";
import { Card, CardHeader } from "../../../components/operations/ui/Card";
import { Button } from "../../../components/operations/ui/Button";
import { Field, Select } from "../../../components/operations/ui/Fields";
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
} from "../../../components/operations/ReportKit";
import { ErrorBlock } from "../../../components/operations/Widget";
import { useCentreOptions } from "../../../hooks/useCentres";
import { useToast } from "../../../context/ToastContext";
import {
  getSyncMembers,
  updateSyncMembers,
  type SyncMember,
} from "../../../services/administrator/dpuSyncAsync.api";
import { ApiError } from "../../../services/http/errors";

const box = "h-4 w-4 cursor-pointer accent-brand disabled:cursor-not-allowed";

const DpuSyncAsync: React.FC = () => {
  const options = useCentreOptions();
  const toast = useToast();

  const [picked, setPicked] = useState("");
  const vlc = picked || options[0]?.id || "";

  // centre whose farmers are on screen now
  const [applied, setApplied] = useState<string | null>(null);
  const [rows, setRows] = useState<SyncMember[]>([]);
  // true once a tick was changed on screen and not yet sent to the server
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ignore replies of an older request when the centre is changed quickly
  const reqId = useRef(0);

  /** get API: fills the table below for the selected centre */
  const load = useCallback(async (centre: string, keepTicks?: string[]) => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      let list = await getSyncMembers(centre);
      if (id !== reqId.current) return;
      if (keepTicks) {
        const keep = new Set(keepTicks);
        list = list.map((r) => ({ ...r, synced: keep.has(r.id) }));
      }
      setApplied(centre);
      setRows(list);
      setDirty(false);
    } catch (e) {
      if (id !== reqId.current) return;
      setRows([]);
      setApplied(centre);
      setDirty(false);
      setError(
        e instanceof ApiError
          ? e.message
          : "The farmer list could not be loaded.",
      );
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, []);

  // centre selected (or the first centre appears) -> farmers load by themselves, no Submit needed
  useEffect(() => {
    if (!vlc) return;
    setRows([]);
    setDirty(false);
    void load(vlc);
  }, [vlc, load]);

  /** Submit: saves the ticks that were changed on screen (update API), then reloads the list */
  const submit = async () => {
    if (loading || !vlc) return;
    if (!dirty || !applied) {
      toast("No changes to save", "info");
      return;
    }
    const sent = rows.filter((r) => r.synced).map((r) => r.id);
    setLoading(true);
    try {
      await updateSyncMembers(applied, sent);
    } catch (e) {
      setLoading(false);
      toast(
        e instanceof ApiError
          ? e.message
          : "Sync/Async could not be updated. Please try again.",
        "error",
      );
      return; // ticks stay on screen so the user can press Submit again
    }
    toast("Sync/Async updated successfully");
    await load(applied, sent);
  };

  const tick = (ids: string[], on: boolean) => {
    setRows((prev) =>
      prev.map((r) => (ids.includes(r.id) ? { ...r, synced: on } : r)),
    );
    setDirty(true);
  };

  const allOn = rows.length > 0 && rows.every((r) => r.synced);
  const someOn = rows.some((r) => r.synced);

  const columns: Column<SyncMember>[] = useMemo(
    () => [
      {
        key: "id",
        header: "Farmer Id",
        sort: (r) => Number(r.id) || r.id,
        cell: (r) => r.id,
      },
      {
        key: "name",
        header: "Farmer Name",
        sort: (r) => r.name.toLowerCase(),
        cell: (r) => r.name || "—",
      },
      {
        key: "sync",
        align: "center",
        header: (
          <label className="inline-flex cursor-pointer items-center gap-2">
            <span>Sync/Async</span>
            <input
              type="checkbox"
              className={box}
              aria-label="Select all farmers"
              checked={allOn}
              disabled={rows.length === 0 || loading}
              ref={(el) => {
                if (el) el.indeterminate = someOn && !allOn;
              }}
              onChange={(e) =>
                tick(
                  rows.map((r) => r.id),
                  e.target.checked,
                )
              }
            />
          </label>
        ),
        cell: (r) => (
          <input
            type="checkbox"
            className={box}
            aria-label={`Sync farmer ${r.id}`}
            checked={r.synced}
            disabled={loading}
            onChange={(e) => tick([r.id], e.target.checked)}
          />
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, allOn, someOn, loading],
  );

  return (
    <ReportPage
      title="Member Sync Async"
      subtitle="Choose the centre to see its farmers. Tick or untick the farmers, then press Submit to save."
    >
      <Reveal delay={0.05}>
        <Card>
          <CardHeader
            title={<CardTitle icon={RefreshCw}>User Info</CardTitle>}
          />
          <div className="grid gap-4 p-5 sm:p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Field label="Center Name">
              <Select
                value={vlc}
                onChange={(e) => setPicked(e.target.value)}
                disabled={options.length === 0}
              >
                {options.length === 0 && (
                  <option value="">Loading centres…</option>
                )}
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex items-end">
              <Button
                className="w-full"
                icon={<Save size={16} />}
                loading={loading}
                disabled={!vlc || !dirty}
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
            count={applied ? rows.length : 0}
            hideCount={loading}
            disabled
            kinds={[]}
            onExport={() => undefined}
            left={
              dirty ? (
                <span className="text-sm font-semibold text-brand">
                  Ticks changed. Press Submit to save.
                </span>
              ) : undefined
            }
          />
          {loading ? (
            <MilkLoader label="Loading farmers…" />
          ) : error ? (
            <ErrorBlock message={error} onRetry={() => void load(applied ?? vlc)} />
          ) : (
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              pageSize={100}
              minWidth={560}
              empty={
                <p className="px-6 py-10 text-center text-sm text-mute">
                  {applied
                    ? "No farmers found for this centre."
                    : "Choose a centre to see its farmers."}
                </p>
              }
            />
          )}
        </Card>
      </Reveal>
    </ReportPage>
  );
};

export default DpuSyncAsync;