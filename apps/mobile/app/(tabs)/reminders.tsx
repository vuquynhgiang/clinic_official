import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Calendar, type DateData } from "react-native-calendars";
import { router } from "expo-router";
import { useTheme } from "../../lib/theme";
import { ApiRequestError } from "../../lib/api";
import { getRevisitReminders, type RevisitReminder } from "../../lib/reminders-api";
import { Card } from "../../components/ui/card";
import { Badge } from "../../components/ui/badge";

function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

export default function RemindersScreen() {
  const { tokens, mode } = useTheme();
  const [overdue, setOverdue] = useState<RevisitReminder[]>([]);
  const [dueToday, setDueToday] = useState<RevisitReminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [selectedDate, setSelectedDate] = useState(todayDateOnly());

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const result = await getRevisitReminders();
      setOverdue(result.overdue);
      setDueToday(result.dueToday);
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải danh sách nhắc hẹn.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const all = useMemo(() => [...overdue, ...dueToday], [overdue, dueToday]);

  const remindersByDate = useMemo(() => {
    const map = new Map<string, RevisitReminder[]>();
    for (const item of all) {
      const list = map.get(item.revisitDate) ?? [];
      list.push(item);
      map.set(item.revisitDate, list);
    }
    return map;
  }, [all]);

  const markedDates = useMemo(() => {
    const marks: Record<string, { marked?: boolean; dotColor?: string; selected?: boolean; selectedColor?: string; selectedTextColor?: string }> = {};
    for (const [date, items] of remindersByDate) {
      const hasOverdue = items.some((item) => item.group === "OVERDUE");
      marks[date] = { marked: true, dotColor: hasOverdue ? tokens.danger : tokens.primary };
    }
    marks[selectedDate] = { ...marks[selectedDate], selected: true, selectedColor: tokens.primary, selectedTextColor: tokens.buttonText };
    return marks;
  }, [remindersByDate, selectedDate, tokens]);

  const selectedReminders = remindersByDate.get(selectedDate) ?? [];

  function goToVisit(item: RevisitReminder) {
    router.push(`/(tabs)/patients/${item.patientId}?visitId=${item.visitId}`);
  }

  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={tokens.primary} />}
      >
        {error ? (
          <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface }]}>
            <Text style={{ color: tokens.danger }}>{error}</Text>
            <Pressable onPress={() => void load()}><Text style={{ color: tokens.danger, fontWeight: "700" }}>Thử lại</Text></Pressable>
          </View>
        ) : null}

        <View style={styles.statsRow}>
          <Card style={styles.statCard}>
            <Text style={[styles.statValue, { color: tokens.danger }]}>{overdue.length}</Text>
            <Text style={[styles.statLabel, { color: tokens.muted }]}>Quá hạn</Text>
          </Card>
          <Card style={styles.statCard}>
            <Text style={[styles.statValue, { color: tokens.primary }]}>{dueToday.length}</Text>
            <Text style={[styles.statLabel, { color: tokens.muted }]}>Còn 2 ngày</Text>
          </Card>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
        ) : (
          <>
            <Card style={styles.calendarCard}>
              <Calendar
                current={selectedDate}
                markedDates={markedDates}
                onDayPress={(day: DateData) => setSelectedDate(day.dateString)}
                theme={{
                  calendarBackground: tokens.surface,
                  dayTextColor: tokens.text,
                  monthTextColor: tokens.text,
                  textSectionTitleColor: tokens.muted,
                  todayTextColor: tokens.primary,
                  arrowColor: tokens.primary,
                  textDisabledColor: tokens.muted,
                  selectedDayTextColor: tokens.buttonText,
                }}
                style={{ borderRadius: 14 }}
                key={mode}
              />
            </Card>

            <Text style={[styles.sectionTitle, { color: tokens.text }]}>{formatDateOnly(selectedDate)}</Text>
            {selectedReminders.length === 0 ? (
              <Text style={[styles.empty, { color: tokens.muted }]}>Không có lịch hẹn ngày này.</Text>
            ) : (
              selectedReminders.map((item) => (
                <Pressable key={item.visitId} onPress={() => goToVisit(item)}>
                  <Card style={styles.reminderCard}>
                    <View style={styles.reminderTop}>
                      <Text style={[styles.name, { color: tokens.text }]} numberOfLines={1}>{item.patientName}</Text>
                      <Badge label={item.group === "OVERDUE" ? `Quá hạn ${item.overdueDays} ngày` : "Còn 2 ngày"} tone={item.group === "OVERDUE" ? "danger" : "primary"} />
                    </View>
                    <Text style={[styles.code, { color: tokens.code }]}>{item.patientCode}</Text>
                    <Text style={[styles.detail, { color: tokens.muted }]}>{item.phoneRaw || "Chưa có SĐT"} · Khám gần nhất {formatDateOnly(item.visitDate)}</Text>
                  </Card>
                </Pressable>
              ))
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingTop: 12, paddingBottom: 32 },
  errorBox: { borderRadius: 8, padding: 10, marginBottom: 10, gap: 6 },
  loader: { paddingVertical: 40 },
  statsRow: { flexDirection: "row", gap: 10, marginBottom: 12 },
  statCard: { flex: 1, alignItems: "center", gap: 2 },
  statValue: { fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 11, fontWeight: "600" },
  calendarCard: { padding: 4, marginBottom: 14 },
  sectionTitle: { fontSize: 14, fontWeight: "700", marginBottom: 8 },
  empty: { fontSize: 13, paddingVertical: 8 },
  reminderCard: { marginBottom: 10 },
  reminderTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: "700" },
  code: { fontSize: 12, fontWeight: "600", marginTop: 3 },
  detail: { fontSize: 12, marginTop: 6 },
});
