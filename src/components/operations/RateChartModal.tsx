import type * as React from "react";
import { useCallback, useEffect, useState } from "react";
import { FileSpreadsheet, Grid3x3 } from "lucide-react";
import { Modal } from "./ui/Modal";
import { Button } from "./ui/Button";
import { RateGridTable } from "./RateGridTable";
import { ErrorBlock } from "./Widget";
import { EmptyState } from "./EmptyState";
import { ApiError } from "../../services/http/errors";
import {
  emptyGrid,
  milkLabel,
  showRate,
  toIsoDate,
  type RateGrid,
} from "../../services/master/rate.api.ts";
import { downloadGrid } from "../../assets/excel/rate.excel.ts";

export interface RateChartTarget {
  /** ids to try as ShowRateWeb stationid, best first */
  stationIds: string[];
  stationCode: string;
  villageName: string;
  effectiveDate: string;
  milkType: string;
  rateId: string;
}

interface Props {
  target: RateChartTarget | null;
  onClose: () => void;
}

// Rate Status "eye" popup: loads the chart with the DPU ShowRateWeb API
// (GET /api/Login/ShowRateWeb?stationid&edate&milktype&rateid) and shows it in the
// same themed Fat x SNF table as Rate Master, with an Excel download in the footer.
export const RateChartModal: React.FC<Props> = ({ target, onClose }) => {
  const [grid, setGrid] = useState<RateGrid>(emptyGrid);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!target) return;
    let alive = true;
    setGrid(emptyGrid());
    setError(null);
    setLoading(true);
    (async () => {
      let firstError: unknown = null;
      for (const id of target.stationIds) {
        try {
          const g = await showRate(id, toIsoDate(target.effectiveDate), target.milkType, target.rateId);
          if (g.rows.length) return g;
        } catch (e) {
          firstError ??= e;
        }
      }
      if (firstError) throw firstError;
      return emptyGrid();
    })()
      .then((g) => alive && setGrid(g))
      .catch((e) => {
        if (alive) setError(e instanceof ApiError ? e.message : "The rate chart could not be loaded.");
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [target, tick]);

  const download = useCallback(() => {
    if (!target || !grid.rows.length) return;
    void downloadGrid(
      grid,
      `RateChart_${target.stationCode}_${milkLabel(target.milkType)}_${toIsoDate(target.effectiveDate)}`,
    );
  }, [grid, target]);

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      width="max-w-5xl"
      title={
        <span className="inline-flex items-center gap-2">
          <Grid3x3 size={18} className="text-brand" /> Current Rate
        </span>
      }
      subtitle={
        target
          ? `${target.villageName ? `${target.villageName} · ` : ""}${target.stationCode} · ${milkLabel(target.milkType)} · ${toIsoDate(target.effectiveDate)}`
          : undefined
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button icon={<FileSpreadsheet />} disabled={!grid.rows.length || loading} onClick={download}>
            Excel Download
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="h-56 animate-pulse rounded-2xl bg-soft" aria-label="Loading rate chart" />
      ) : error ? (
        <ErrorBlock compact message={error} onRetry={() => setTick((t) => t + 1)} busy={loading} />
      ) : grid.rows.length ? (
        <RateGridTable grid={grid} />
      ) : (
        <EmptyState title="No rate chart" hint="No rate chart was returned for this centre and date." />
      )}
    </Modal>
  );
};
