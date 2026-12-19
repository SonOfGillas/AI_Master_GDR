import { useCallback, useEffect, useState } from "react";

/** Loads with `loader`, exposes [data, reload]. */
export function useLoad(loader, fail) {
  const [data, setData] = useState(null);
  const reload = useCallback(async () => {
    try {
      setData(await loader());
    } catch (err) {
      fail(err);
    }
  }, [loader, fail]);
  useEffect(() => {
    reload();
  }, [reload]);
  return [data, reload];
}

/** Wraps an action: errors go to `fail`, then `after` runs (usually a reload). */
export const act = (fail, fn, after) => async (...args) => {
  try {
    await fn(...args);
    if (after) await after();
  } catch (err) {
    fail(err);
  }
};
