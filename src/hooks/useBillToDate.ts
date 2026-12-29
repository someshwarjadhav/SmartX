import { useEffect, useSyncExternalStore } from 'react';
import { billToDate } from '../lib/billPeriod';
import { getBillDays, subscribePlantSettings } from '../services/settings/plantSettings.api';

/** Used when the plant settings carry no bill period. */
const DEFAULT_BILL_DAYS = 10;

/**
 * Fills To Date from From Date and the bill period. It runs only when From Date (or the period) changes,
 * so a To Date changed by hand stays as it is.
 */
export function useBillToDate(from: string, setTo: (v: string) => void): void {
  const days = useSyncExternalStore(subscribePlantSettings, getBillDays) || DEFAULT_BILL_DAYS;
  useEffect(() => {
    const to = billToDate(from, days);
    if (to) setTo(to);
  }, [from, days, setTo]);
}
