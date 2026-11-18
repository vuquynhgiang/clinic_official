import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";

export const errorMessage = (error: unknown, fallback = "Đã có lỗi, vui lòng thử lại.") => (error instanceof ApiError ? error.message : fallback);

/** Tải dữ liệu một lần khi mở màn hình và cho làm mới; giữ dữ liệu cũ khi làm mới lỗi. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const run = useRef(load);
  run.current = load;
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try { const next = await run.current(); if (mine === seq.current) { setData(next); setError(null); } }
    catch (caught) { if (mine === seq.current) setError(errorMessage(caught)); }
    finally { if (mine === seq.current) setLoading(false); }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void reload(); }, deps);
  return { data, error, loading, reload };
}
