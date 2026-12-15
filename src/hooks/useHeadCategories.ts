import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../services/http/errors";
import {
  getHeadCategories,
  type HeadCategory,
} from "../services/billing/standardDeduction.api";

/** All Deduction Master heads (except Variable) with their type, for the Standard Deduction form. */
export function useHeadCategories() {
  const [heads, setHeads] = useState<HeadCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    getHeadCategories()
      .then((list) => {
        if (alive) setHeads(list);
      })
      .catch((e) => {
        if (!alive) return;
        setHeads([]);
        setError(
          e instanceof ApiError ? e.message : "The deductions could not be loaded.",
        );
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  const retry = useCallback(() => setTick((n) => n + 1), []);
  return { heads, loading, error, retry };
}
