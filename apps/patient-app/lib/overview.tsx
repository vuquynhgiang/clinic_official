import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { AppState } from "react-native";
import { loadTaken, setTaken } from "./dose-actions";
import { markNotified, markVisitSeen, reconcileVisits, type NewVisit } from "./new-visits";
import { announceNewVisits } from "./notifications";
import { upcomingRevisits, visitsByMonth, type UpcomingRevisit } from "./home";
import type { Candidate } from "./patient-api";
import { loadPlans, loadSettings } from "./reminder-store";
import { fetchAllTimeline } from "./records-fetch";
import { dosesOnDay, todayLocal, trackingPlan, type Notice } from "./reminders";
import { loadStopped } from "./rx-status";
import { useSession } from "./session";
import { deviceStore } from "./storage";
import { errorMessage } from "./use-load";

/** Khoảng hỏi lại tổng quan khi app đang mở, để thấy phiếu khám mới sớm. */
const POLL_MS = 30_000;

export type Overview = {
  candidates: Candidate[];
  /** Các buổi uống thuốc hôm nay (cả buổi đã qua), gộp mọi toa còn dùng. */
  today: Notice[];
  /** Id các buổi hôm nay đã uống (tick trên Home hoặc nút "Đã uống" của thông báo). */
  taken: ReadonlySet<string>;
  /** Các lần khám phòng khám vừa hoàn thành mà bệnh nhân chưa mở xem (mới nhất trước). */
  newVisits: NewVisit[];
  /** Các lần tái khám sắp tới (sớm nhất trước); phần tử đầu là lần gần nhất. */
  revisits: UpcomingRevisit[];
  revisit: UpcomingRevisit | null;
  totalVisits: number;
  totalPrescriptions: number;
  visitsByMonth: Array<{ label: string; count: number }>;
  latest: { id: string; date: string; count: number; clinicName: string | null } | null;
};

/** Số thông báo chưa xem trên chuông: hồ sơ chờ xác nhận, phiếu khám mới, các buổi uống thuốc hôm nay chưa uống, tái khám trong 3 ngày tới. */
export const notificationCount = (overview: Overview | null) => (overview ? overview.candidates.length + overview.newVisits.length + overview.today.filter((dose) => !overview.taken.has(dose.id)).length + (overview.revisit && overview.revisit.daysLeft <= 3 ? 1 : 0) : 0);

type Value = { data: Overview | null; error: string | null; loading: boolean; refreshing: boolean; reload: (mode?: "first" | "refresh" | "quiet") => Promise<void>; markDose: (id: string, taken: boolean) => void; markVisitSeen: (id: string) => void };
const OverviewContext = createContext<Value | null>(null);

/** Tổng quan của hồ sơ đang chọn, dùng chung cho trang Home và chuông thông báo; tự làm mới khi đổi hồ sơ hoặc quay lại app. */
export function OverviewProvider({ children }: PropsWithChildren) {
  const { patient, profile } = useSession();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);
  /** Phiếu khám đã mở xem trong phiên này: không đưa lại vào chuông nếu một lần tải đã bắt đầu trước đó trả về chậm. */
  const seenHere = useRef(new Set<string>());
  /** Id phiếu khám mới nhất ở lần tải đầy đủ gần nhất, để lần hỏi định kỳ chỉ cần xem phiếu mới nhất có đổi không. */
  const newestVisit = useRef<string | null>(null);

  const reload = useCallback(async (mode: "first" | "refresh" | "quiet" = "refresh") => {
    if (!profile) return;
    const mine = ++seq.current;
    // "quiet" (quay lại tab, mở lại app) không bật cờ kéo-để-làm-mới, nếu không iOS dời nội dung xuống chừa chỗ cho biểu tượng xoay.
    if (mode === "refresh") setRefreshing(true); else if (mode === "first") setLoading(true);
    try {
      const [visitItems, rxItems, candidates, settings, takenLog] = await Promise.all([fetchAllTimeline(patient, profile.id, "VISIT"), fetchAllTimeline(patient, profile.id, "PRESCRIPTION"), patient.candidates().catch(() => [] as Candidate[]), loadSettings(deviceStore), loadTaken(deviceStore)]);
      const owner = profile.relation === "SELF" ? null : profile.fullName;
      const prescriptions = rxItems.map((item) => ({ id: item.id, profileId: profile.id, profileName: owner, payload: item.payload }));
      const plans = await loadPlans(deviceStore, prescriptions.map((item) => item.id));
      const stopped = await loadStopped(deviceStore, prescriptions.map((item) => item.id));
      const now = new Date();
      const today = dosesOnDay(prescriptions.map((item) => ({ input: item, plan: trackingPlan(item, plans[item.id], stopped.has(item.id), now) })), settings, todayLocal(now));
      const first = prescriptions[0];
      const revisits = upcomingRevisits(visitItems, now);
      if (mine !== seq.current) return;
      // Phiếu khám mới hoàn thành: hiện trên chuông và báo bằng thông báo cục bộ (một lần cho mỗi phiếu).
      const { fresh, toNotify } = await reconcileVisits(deviceStore, profile.id, visitItems);
      if (mine !== seq.current) return;
      if (toNotify.length > 0) {
        // Tắt thông báo là cố ý không báo (đánh dấu đã báo); còn lại chỉ đánh dấu những phiếu thật sự đã gửi, phiếu nào chưa gửi được (chưa cấp quyền, lỗi) sẽ thử lại ở lần sau.
        const announced = settings.notifications ? await announceNewVisits(toNotify, owner, profile.id) : toNotify.map((visit) => visit.id);
        if (announced.length > 0) await markNotified(deviceStore, profile.id, announced);
      }
      newestVisit.current = visitItems[0]?.id ?? null;
      const unseen = fresh.filter((visit) => !seenHere.current.has(visit.id));
      setData({
        candidates, today, newVisits: unseen, taken: new Set(takenLog.map((entry) => entry.id)), revisits, revisit: revisits[0] ?? null,
        totalVisits: visitItems.length, totalPrescriptions: rxItems.length, visitsByMonth: visitsByMonth(visitItems, now),
        latest: first ? { id: first.id, date: first.payload.visitDate, count: first.payload.lines.length, clinicName: first.payload.clinicName } : null,
      });
      setError(null);
    } catch (caught) { if (mine === seq.current) setError(errorMessage(caught)); }
    finally { if (mine === seq.current) { setLoading(false); setRefreshing(false); } }
  }, [patient, profile]);

  useEffect(() => { void reload("first"); }, [reload]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") void reload("quiet"); });
    return () => subscription.remove();
  }, [reload]);

  /** Tick/bỏ tick một buổi: cập nhật ngay trên màn hình rồi ghi vào máy (cùng kho với nút "Đã uống" của thông báo). */
  const markDose = useCallback((id: string, taken: boolean) => {
    setData((current) => { if (!current) return current; const next = new Set(current.taken); if (taken) next.add(id); else next.delete(id); return { ...current, taken: next }; });
    void setTaken(deviceStore, id, taken, new Date());
  }, []);

  const markSeen = useCallback((id: string) => {
    seenHere.current.add(id);
    setData((current) => (current && current.newVisits.some((visit) => visit.id === id) ? { ...current, newVisits: current.newVisits.filter((visit) => visit.id !== id) } : current));
    if (profile) void markVisitSeen(deviceStore, profile.id, id);
  }, [profile]);

  // Phòng khám hoàn thành phiếu khám thì thông tin tới app qua đồng bộ; khi app đang mở, hỏi nhẹ (chỉ phiếu khám mới nhất) định kỳ và chỉ tải lại đầy đủ khi có phiếu mới, để thông báo hiện gần như tức thì mà không tốn dữ liệu.
  useEffect(() => {
    if (!profile) return;
    const timer = setInterval(() => {
      if (AppState.currentState !== "active") return;
      void patient.timeline(profile.id, { type: "VISIT", limit: 1 }).then((page) => { if ((page.items[0]?.id ?? null) !== newestVisit.current) return reload("quiet"); }).catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [reload, profile, patient]);

  const value = useMemo(() => ({ data, error, loading, refreshing, reload, markDose, markVisitSeen: markSeen }), [data, error, loading, refreshing, reload, markDose, markSeen]);
  return <OverviewContext.Provider value={value}>{children}</OverviewContext.Provider>;
}

export function useOverview(): Value {
  const value = useContext(OverviewContext);
  if (!value) throw new Error("useOverview must be used inside OverviewProvider");
  return value;
}
