import { useCallback, useState, useSyncExternalStore } from "react";
import { billRangeOf } from "../lib/billPeriod";
import { todayISO } from "../lib/portal/format";
import { getBillPeriod, subscribePlantSettings } from "../services/settings/plantSettings.api";


export function useBillPeriod() {
  const days = useSyncExternalStore(subscribePlantSettings, getBillPeriod);
  const [anchor, setAnchor] = useState(todayISO);
  const { from, to } = billRangeOf(anchor, days);
  const pickDate = useCallback((iso: string) => {
    if (iso) setAnchor(iso);
  }, []);
  return { from, to, days, pickDate };
}
