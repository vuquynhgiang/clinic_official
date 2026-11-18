import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { AppState } from "react-native";
import { upcomingRevisits, remainingToday, visitsByMonth, type UpcomingRevisit } from "./home";
import type { Candidate } from "./patient-api";
import { loadPlans, loadSettings } from "./reminder-store";
import { fetchAllTimeline } from "./records-fetch";
import { planNotices, type Notice } from "./reminders";
import { useSession } from "./session";
import { deviceStore } from "./storage";
import { errorMessage } from "./use-load";

export type Overview = {
  candidates: Candidate[];
  /** Các lần uống thuốc còn lại hôm nay. */
  today: Notice[];
  anyEnabled: boolean;
  /** Nhắc uống thuốc đang bật trong Hẹn giờ và thông báo ngoài màn hình đang bật. */
  medicationOn: boolean;
  /** Các lần tái khám sắp tới (sớm nhất trước); phần tử đầu là lần gần nhất. */
  revisits: UpcomingRevisit[];
  revisit: UpcomingRevisit | null;
  totalVisits: number;
  totalPrescriptions: number;
  visitsByMonth: Array<{ label: string; count: number }>;
  latest: { id: string; date: string; count: number; clinicName: string | null } | null;
};

/** Số thông báo chưa xem trên chuông: hồ sơ chờ xác nhận, lần uống thuốc còn lại hôm nay, tái khám trong 3 ngày tới. */
export const notificationCount = (overview: Overview | null) => (overview ? overview.candidates.length + overview.today.length + (overview.revisit && overview.revisit.daysLeft <= 3 ? 1 : 0) : 0);

type Value = { data: Overview | null; error: string | null; loading: boolean; refreshing: boolean; reload: (mode?: "first" | "refresh") => Promise<void> };
const OverviewContext = createContext<Value | null>(null);

/** Tổng quan của hồ sơ đang chọn, dùng chung cho trang Home và chuông thông báo; tự làm mới khi đổi hồ sơ hoặc quay lại app. */
export function OverviewProvider({ children }: PropsWithChildren) {
  const { patient, profile } = useSession();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);

  const reload = useCallback(async (mode: "first" | "refresh" = "refresh") => {
    if (!profile) return;
    const mine = ++seq.current;
    if (mode === "refresh") setRefreshing(true); else setLoading(true);
    try {
      const [visitItems, rxItems, candidates, settings] = await Promise.all([fetchAllTimeline(patient, profile.id, "VISIT"), fetchAllTimeline(patient, profile.id, "PRESCRIPTION"), patient.candidates().catch(() => [] as Candidate[]), loadSettings(deviceStore)]);
      const owner = profile.relation === "SELF" ? null : profile.fullName;
      const prescriptions = rxItems.map((item) => ({ id: item.id, profileId: profile.id, profileName: owner, payload: item.payload }));
      const plans = await loadPlans(deviceStore, prescriptions.map((item) => item.id));
      const now = new Date();
      const today = remainingToday(planNotices({ now, prescriptions, plans, visits: [], settings }), now);
      const first = prescriptions[0];
      const revisits = upcomingRevisits(visitItems, now);
      if (mine !== seq.current) return;
      setData({
        candidates, today, anyEnabled: prescriptions.some((item) => plans[item.id]?.enabled), medicationOn: settings.medication.enabled && settings.notifications, revisits, revisit: revisits[0] ?? null,
        totalVisits: visitItems.length, totalPrescriptions: rxItems.length, visitsByMonth: visitsByMonth(visitItems, now),
        latest: first ? { id: first.id, date: first.payload.visitDate, count: first.payload.lines.length, clinicName: first.payload.clinicName } : null,
      });
      setError(null);
    } catch (caught) { if (mine === seq.current) setError(errorMessage(caught)); }
    finally { if (mine === seq.current) { setLoading(false); setRefreshing(false); } }
  }, [patient, profile]);

  useEffect(() => { void reload("first"); }, [reload]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") void reload("refresh"); });
    return () => subscription.remove();
  }, [reload]);

  const value = useMemo(() => ({ data, error, loading, refreshing, reload }), [data, error, loading, refreshing, reload]);
  return <OverviewContext.Provider value={value}>{children}</OverviewContext.Provider>;
}

export function useOverview(): Value {
  const value = useContext(OverviewContext);
  if (!value) throw new Error("useOverview must be used inside OverviewProvider");
  return value;
}
