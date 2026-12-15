import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../services/http/errors";
import {
  getAutoCategories,
  type CategoryOption,
} from "../services/billing/standardDeduction.api";

/** Category list of the Standard Deduction forms = the Auto heads of the Deduction Master. */
export function useAutoCategories() {
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    getAutoCategories()
      .then((list) => {
        if (alive) setCategories(list);
      })
      .catch((e) => {
        if (!alive) return;
        setCategories([]);
        setError(
          e instanceof ApiError
            ? e.message
            : "The auto deductions could not be loaded.",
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
  return { categories, loading, error, retry };
}
