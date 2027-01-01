import { useMemo, useRef, useState } from "react";
import { Eye, Save, Upload } from "lucide-react";
import { Card, CardHeader } from "./ui/Card";
import { Button } from "./ui/Button";
import { Field, Select } from "./ui/Fields";
import { DataTable, type Column } from "./ui/DataTable";
import { CardTitle } from "./ReportKit";
import { DropZone } from "../ui/DropZone";
import { useToast } from "../../context/ToastContext";
import { fmtDate } from "../../lib/portal/format";
import {
  DPU_TYPES,
  parseMilkFile,
  type DpuType,
  type MilkImportRow,
} from "../../assets/excel/milkImport";
import { resolveCentreId } from "../../assets/excel/farmerImport";
import {
  getFarmers,
  IMPORT_SOURCE,
  postFarmerMilkList,
} from "../../services/transaction/farmerMilk.api";
import { forgetCachedLists } from "../../services/transaction/manageCollection.api";
import { DPU } from "../../services/http/dpuEndpoints";
import { vlccOption } from "../../services/vlcc/names";
import { ApiError } from "../../services/http/errors";

interface GridRow extends MilkImportRow {
  vlcid: string;
  name: string;
  rateId: string;
  repeated: boolean;
  saved: boolean;
  failed: string;
}

const bare = (s: string) => s.trim().replace(/^0+(?=\d)/, "");
const groupOf = (r: GridRow) => [r.vlcid, r.date, r.shift, r.milk].join("|");
const ready = (r: GridRow) => !r.saved && r.errors.length === 0;
const clrOf = (snf: number, fat: number) =>
  Math.round((snf - 0.21 * fat - 0.36) * 4 * 10) / 10;

const statusOf = (r: GridRow): { text: string; tone: string } => {
  if (r.saved) return { text: "Saved", tone: "text-ok" };
  if (r.errors.length)
    return { text: r.errors.join(", "), tone: "text-danger" };
  if (r.failed) return { text: r.failed, tone: "text-danger" };
  if (r.repeated)
    return { text: "Ready (repeated in file)", tone: "text-mute" };
  return { text: "Ready", tone: "text-mute" };
};

export function ImportMilkCollection({ centreIds }: { centreIds: string[] }) {
  const toast = useToast();
  const [dpu, setDpu] = useState<DpuType>("DEEP");
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<GridRow[]>([]);
  const [busy, setBusy] = useState<"" | "show" | "save">("");
  const ticket = useRef(0);

  const reset = () => {
    ticket.current++;
    setRows([]);
  };

  const show = async () => {
    if (!file || busy) return;
    const mine = ++ticket.current;
    setBusy("show");
    try {
      const parsed = await parseMilkFile(file, dpu);
      const centres = centreIds.map((id) => ({ id, name: vlccOption(id) }));
      const grid: GridRow[] = parsed.map((r) => {
        const vlcid = centres.length
          ? resolveCentreId(r.station, centres)
          : r.station;
        return {
          ...r,
          errors:
            r.station && !vlcid
              ? [...r.errors, "Station is not in your login"]
              : r.errors,
          vlcid: vlcid ?? r.station,
          name: "",
          rateId: r.farmerId,
          repeated: false,
          saved: false,
          failed: "",
        };
      });

      const stations = [
        ...new Set(grid.filter((r) => !r.errors.length).map((r) => r.vlcid)),
      ];
      for (const id of stations) {
        // if the farmer list cannot be read, the server still checks the entry on save
        const farmers = await getFarmers(id).catch(() => []);
        if (!farmers.length) continue;
        for (const r of grid) {
          if (r.vlcid !== id || r.errors.length) continue;
          const f = farmers.find((x) => bare(x.farmerId) === bare(r.farmerId));
          if (!f) {
            r.errors = ["Farmer is not in Farmer Master"];
            continue;
          }
          r.farmerId = f.farmerId;
          r.name = f.name;
          r.rateId = f.rateId || f.farmerId;
        }
      }

      const count = new Map<string, number>();
      const key = (r: GridRow) => `${groupOf(r)}|${bare(r.farmerId)}`;
      grid.forEach((r) => count.set(key(r), (count.get(key(r)) ?? 0) + 1));
      grid.forEach((r) => (r.repeated = (count.get(key(r)) ?? 0) > 1));

      if (mine !== ticket.current) return;
      setRows(grid);
      if (!grid.length) toast("The file has no rows", "warn");
    } catch (e) {
      if (mine !== ticket.current) return;
      setRows([]);
      toast(
        e instanceof Error ? e.message : "The file could not be read",
        "warn",
      );
    } finally {
      setBusy("");
    }
  };

  /** One request per station + date + shift + milk type, so a delete-and-insert on the server gets the whole set */
  const submit = async () => {
    if (busy) return;
    const groups = new Map<string, GridRow[]>();
    rows.filter(ready).forEach((r) => {
      const g = groups.get(groupOf(r));
      if (g) g.push(r);
      else groups.set(groupOf(r), [r]);
    });
    if (!groups.size) return;

    setBusy("save");
    let saved = 0;
    let failed = 0;
    for (const group of groups.values()) {
      let why = "";
      try {
        await postFarmerMilkList(
          group.map((r) => ({
            vlccid: r.vlcid,
            farmerid: r.farmerId,
            shift: r.shift,
            milktype: r.milk,
            entrydate: r.date,
            rateid: r.rateId,
            qty: String(r.qty),
            fat: String(r.fat),
            snf: String(r.snf),
            clr: String(clrOf(r.snf, r.fat)),
            rate: String(r.rate),
            amount: r.amount.toFixed(2),
            water: String(r.water),
            entrytime: r.time,
            source: IMPORT_SOURCE,
          })),
          DPU.importMilkCollection,
        );
        saved += group.length;
      } catch (e) {
        why = e instanceof ApiError ? e.message : "Not saved";
        failed += group.length;
      }
      const done = new Set(group.map((r) => r.line));
      setRows((all) =>
        all.map((r) =>
          done.has(r.line) ? { ...r, saved: !why, failed: why } : r,
        ),
      );
    }
    forgetCachedLists();
    setBusy("");
    if (saved) {
      toast(`${saved} entries saved`);
    }
    if (failed) toast(`${failed} entries were not saved. See Status.`, "warn");
  };

  const columns: Column<GridRow>[] = useMemo(() => {
    const col = (
      key: string,
      header: string,
      get: (r: GridRow) => string | number,
      align?: "right",
    ): Column<GridRow> => ({ key, header, align, sort: get, cell: get });
    return [
      col("station", "Station", (r) => r.station),
      col("date", "Date", (r) => (r.date ? fmtDate(r.date) : "—")),
      col("shift", "Shift", (r) => r.shift),
      col("fid", "Farmer Code", (r) => r.farmerId, "right"),
      col("name", "Name", (r) => r.name || "—"),
      col("milk", "Animal", (r) => r.milk || "—"),
      col(
        "fat",
        "Fat",
        (r) => (Number.isFinite(r.fat) ? r.fat.toFixed(1) : "—"),
        "right",
      ),
      col(
        "snf",
        "SNF",
        (r) => (Number.isFinite(r.snf) ? r.snf.toFixed(1) : "—"),
        "right",
      ),
      col("time", "Time", (r) => r.time || "—"),
      col("water", "Water", (r) => r.water.toFixed(1), "right"),
      col(
        "qty",
        "Ltr",
        (r) => (Number.isFinite(r.qty) ? r.qty.toFixed(2) : "—"),
        "right",
      ),
      col(
        "rate",
        "Rate",
        (r) => (Number.isFinite(r.rate) ? r.rate.toFixed(2) : "—"),
        "right",
      ),
      col(
        "amount",
        "Amount",
        (r) => (Number.isFinite(r.amount) ? r.amount.toFixed(2) : "—"),
        "right",
      ),
      {
        key: "status",
        header: "Status",
        cell: (r) => {
          const s = statusOf(r);
          return <span className={s.tone}>{s.text}</span>;
        },
      },
    ];
  }, []);

  const pending = rows.filter(ready).length;

  return (
    <Card>
      <CardHeader
        title={<CardTitle icon={Upload}>Import Milk Collection</CardTitle>}
      />
      <div className="grid gap-4 px-5 py-4 sm:px-6 md:grid-cols-2">
        <Field label="DPU Type">
          <Select
            value={dpu}
            disabled={!!busy}
            onChange={(e) => {
              setDpu(e.target.value as DpuType);
              reset();
            }}
          >
            {DPU_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        <DropZone
          label="Milk collection file"
          file={file}
          accept=".csv,.xlsx,.xls"
          onChange={(f) => {
            if (busy === "save") return;
            setFile(f);
            reset();
          }}
        />
        <div className="flex flex-col gap-3 sm:flex-row md:col-span-2">
          <Button
            variant="outline"
            icon={<Eye size={16} />}
            loading={busy === "show"}
            disabled={!file || !!busy}
            onClick={() => void show()}
          >
            Show
          </Button>
          <Button
            icon={<Save size={16} />}
            loading={busy === "save"}
            disabled={!pending || !!busy}
            onClick={() => void submit()}
          >
            Submit{pending ? ` (${pending})` : ""}
          </Button>
        </div>
      </div>
      {rows.length > 0 && (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => String(r.line)}
          minWidth={1180}
        />
      )}
    </Card>
  );
}
