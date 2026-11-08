import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { CalendarCheck, ChevronLeft, ChevronRight, CircleAlert, ClipboardList } from "lucide-react-native";
import { ApiRequestError } from "../../lib/api";
import { addCalendarDays, formatDateOnly, todayDateOnly } from "../../lib/dates";
import { daysUntilLabel, loadRevisitSchedule, type ScheduleItem } from "../../lib/revisit-schedule";
import { FlatScreen, GroupTitle, useFlatColors } from "../../components/flat/flat-ui";
import { FlatTabHeader, type HeaderCounter } from "../../components/flat/flat-tab-header";
import { HeaderActions } from "../../components/flat/header-actions";

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];


/** Thứ Hai của tuần chứa ngày đã cho (ngày lịch YYYY-MM-DD, tính bằng UTC). */
function mondayOf(dateOnly: string): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = CN
  return addCalendarDays(dateOnly, -((weekday + 6) % 7));
}

function weekLabel(monday: string): string {
  const sunday = addCalendarDays(monday, 6);
  const [, m1, d1] = monday.split("-");
  const [y2, m2, d2] = sunday.split("-");
  return m1 === m2 ? `${Number(d1)} – ${Number(d2)} thg ${Number(m2)}, ${y2}` : `${Number(d1)}/${Number(m1)} – ${Number(d2)}/${Number(m2)}, ${y2}`;
}

export default function RemindersScreen() {
  const c = useFlatColors();
  const [overdue, setOverdue] = useState<ScheduleItem[]>([]);
  const [upcoming, setUpcoming] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [selectedDate, setSelectedDate] = useState(todayDateOnly());
  const [weekStart, setWeekStart] = useState(mondayOf(todayDateOnly()));

  const load = useCallback(async (isRefresh = false, force = isRefresh) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const result = await loadRevisitSchedule(force);
      setOverdue(result.overdue);
      setUpcoming(result.upcoming);
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải danh sách nhắc hẹn.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  // Tab giữ nguyên khi chuyển qua lại: tải lại mỗi lần quay về để thấy lịch hẹn vừa tạo (bỏ qua cache để không lỡ phiếu vừa hoàn thành).
  useFocusEffect(useCallback(() => { void load(false, true); }, [load]));

  const remindersByDate = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    for (const item of [...overdue, ...upcoming]) {
      const list = map.get(item.revisitDate) ?? [];
      list.push(item);
      map.set(item.revisitDate, list);
    }
    return map;
  }, [overdue, upcoming]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addCalendarDays(weekStart, index)), [weekStart]);
  const selectedReminders = remindersByDate.get(selectedDate) ?? [];
  const today = todayDateOnly();

  const counters: HeaderCounter[] = [
    { key: "overdue", Icon: CircleAlert, label: "Quá hạn", value: overdue.length, color: "#DC2626" },
    { key: "today", Icon: CalendarCheck, label: "Hôm nay", value: remindersByDate.get(today)?.length ?? 0, color: c.accent, onPress: () => { setSelectedDate(today); setWeekStart(mondayOf(today)); } },
    { key: "upcoming", Icon: ClipboardList, label: "Sắp tới", value: upcoming.length, color: "#D97706" },
  ];

  const renderRow = (item: ScheduleItem, showDate: boolean) => (
    <Pressable key={`${showDate ? "up" : "day"}-${item.visitId}`} onPress={() => router.push(`/(tabs)/patients/${item.patientId}?visitId=${item.visitId}`)} style={[styles.row, { borderBottomColor: c.line }]}>
      <View style={styles.rowTop}>
        <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>{item.patientName}</Text>
        <Text style={[styles.status, { color: item.group === "OVERDUE" ? "#DC2626" : "#D97706" }]}>{item.group === "OVERDUE" ? `Quá hạn ${item.overdueDays} ngày` : daysUntilLabel(item.daysUntil)}</Text>
      </View>
      <Text style={[styles.detail, { color: c.label }]}>{item.patientCode} · {item.phoneRaw || "Chưa có SĐT"}</Text>
      <Text style={[styles.detail, { color: c.label }]}>{showDate ? `Hẹn ngày ${formatDateOnly(item.revisitDate)} · ` : ""}Khám gần nhất {formatDateOnly(item.visitDate)}</Text>
    </Pressable>
  );

  function shiftWeek(delta: number) { setWeekStart((current) => addCalendarDays(current, delta * 7)); }

  return (
    <FlatScreen>
      <FlatTabHeader title="Nhắc hẹn" subtitle="Lịch hẹn tái khám của bệnh nhân" trailing={<HeaderActions />} counters={counters} />
      <ScrollView
        style={styles.flex} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={c.accent} />}
      >
        {error ? (
          <View style={[styles.errorBox, { backgroundColor: c.isDark ? "#DC262633" : "#FEE2E2" }]}>
            <Text style={{ color: c.danger }}>{error}</Text>
            <Pressable onPress={() => void load()}><Text style={{ color: c.danger, fontWeight: "700" }}>Thử lại</Text></Pressable>
          </View>
        ) : null}

        <View style={styles.weekHeader}>
          <Pressable onPress={() => shiftWeek(-1)} hitSlop={10} accessibilityLabel="Tuần trước"><ChevronLeft size={20} color={c.label} /></Pressable>
          <Text style={[styles.weekLabel, { color: c.text }]}>{weekLabel(weekStart)}</Text>
          <Pressable onPress={() => shiftWeek(1)} hitSlop={10} accessibilityLabel="Tuần sau"><ChevronRight size={20} color={c.label} /></Pressable>
        </View>
        <View style={styles.week}>
          {days.map((date, index) => {
            const selected = date === selectedDate;
            const items = remindersByDate.get(date);
            const hasOverdue = items?.some((item) => item.group === "OVERDUE");
            return (
              <Pressable key={date} onPress={() => setSelectedDate(date)} accessibilityRole="button" accessibilityLabel={formatDateOnly(date)} style={styles.dayCell}>
                <Text style={[styles.weekday, { color: c.label }]}>{WEEKDAYS[index]}</Text>
                <View style={[styles.dayCircle, selected && { backgroundColor: c.accent }]}>
                  <Text style={[styles.dayNumber, { color: selected ? c.onAccent : date === today ? c.accent : c.text }]}>{Number(date.slice(8, 10))}</Text>
                </View>
                <View style={[styles.dayDot, { backgroundColor: items ? (hasOverdue ? "#DC2626" : c.accent) : "transparent" }]} />
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.divider, { backgroundColor: c.line }]} />

        {loading ? (
          <ActivityIndicator size="large" color={c.accent} style={styles.loader} />
        ) : (
          <>
            {selectedReminders.length === 0 ? <Text style={[styles.empty, { color: c.label }]}>Không có lịch hẹn ngày này.</Text> : selectedReminders.map((item) => renderRow(item, false))}
            {upcoming.length > 0 ? (
              <>
                <GroupTitle title={`Lịch hẹn sắp tới (${upcoming.length})`} />
                {upcoming.map((item) => renderRow(item, true))}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </FlatScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 140 },
  errorBox: { borderRadius: 8, padding: 10, marginBottom: 10, gap: 6 },
  loader: { paddingVertical: 40 },
  weekHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 8, paddingBottom: 6 },
  weekLabel: { fontSize: 14, fontWeight: "700" },
  week: { flexDirection: "row" },
  dayCell: { flex: 1, alignItems: "center", gap: 4, paddingVertical: 6 },
  weekday: { fontSize: 11, fontWeight: "600" },
  dayCircle: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  dayNumber: { fontSize: 15, fontWeight: "700" },
  dayDot: { width: 5, height: 5, borderRadius: 3 },
  divider: { height: 1, marginTop: 4 },
  empty: { textAlign: "center", fontSize: 13, paddingVertical: 32 },
  row: { paddingVertical: 12, borderBottomWidth: 1, gap: 2 },
  rowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: "700" },
  status: { fontSize: 12, fontWeight: "700" },
  detail: { fontSize: 12 },
});
