"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;

/** `false` khi render trên server và lần render hydrate đầu, `true` ngay sau đó trên client. Thay cho `useEffect(() => setHydrated(true))` để tránh setState trong effect. */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
