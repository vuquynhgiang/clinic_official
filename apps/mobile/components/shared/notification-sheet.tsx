import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Bell, CalendarClock, CircleAlert, Inbox, X } from "lucide-react-native";
import { formatDateOnly } from "../../lib/dates";
import { daysUntilLabel, loadRevisitSchedule, notifiable, type ScheduleItem } from "../../lib/revisit-schedule";
import { GroupTitle, useFlatColors } from "../flat/flat-ui";
import { CounterStrip, type HeaderCounter } from "../flat/flat-tab-header";

/** Màn thông báo: nhắc lịch tái khám quá hạn và sắp tới, dạng danh sách phẳng chia nhóm. */
export function NotificationSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const c = useFlatColors();
  const [overdue, setOverdue] = useState<ScheduleItem[]>([]);
  const [upcoming, setUpcoming] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    try {
      const result = notifiable(await loadRevisitSchedule(isRefresh));
      setOverdue(result.overdue); setUpcoming(result.upcoming); setFailed(false);
    } catch { setFailed(true); } // giữ dữ liệu cũ và báo lỗi, không hiện như "không có thông báo"
    finally { setLoading(false); setRefreshing(false); }
  }, []);

  useEffect(() => { if (visible) void load(); }, [visible, load]);

  function open(item: ScheduleItem) {
    onClose();
    // Đợi popup đóng xong rồi mới điều hướng (iOS không chuyển trang khi Modal đang đóng).
    setTimeout(() => router.push(`/(tabs)/patients/${item.patientId}?visitId=${item.visitId}`), 350);
  }

  const counters: HeaderCounter[] = [
    { key: "all", Icon: Inbox, label: "Tất cả", value: overdue.length + upcoming.length, color: c.accent },
    { key: "overdue", Icon: CircleAlert, label: "Quá hạn", value: overdue.length, color: "#DC2626" },
    { key: "upcoming", Icon: CalendarClock, label: "Sắp tới", value: upcoming.length, color: "#D97706" },
  ];

  const renderItem = (item: ScheduleItem, isOverdue: boolean) => {
    const color = isOverdue ? "#DC2626" : "#D97706";
    return (
      <Pressable key={`${item.visitId}-${item.group}`} onPress={() => open(item)} accessibilityRole="button" style={({ pressed }) => [styles.row, { borderBottomColor: c.line }, pressed && styles.pressed]}>
        <View style={[styles.icon, { backgroundColor: `${color}22` }]}>{isOverdue ? <CircleAlert size={20} color={color} /> : <CalendarClock size={20} color={color} />}</View>
        <View style={styles.body}>
          <View style={styles.rowTop}>
            <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>{item.patientName}</Text>
            <Text style={[styles.tag, { color }]}>{isOverdue ? `Quá hạn ${item.overdueDays} ngày` : daysUntilLabel(item.daysUntil)}</Text>
          </View>
          <Text style={[styles.desc, { color: c.label }]} numberOfLines={2}>
            {isOverdue ? "Đã quá hạn tái khám" : "Sắp đến lịch tái khám"} · hẹn ngày {formatDateOnly(item.revisitDate)}
          </Text>
          <Text style={[styles.meta, { color: c.label }]} numberOfLines={1}>{item.patientCode}{item.phoneRaw ? ` · ${item.phoneRaw}` : ""}</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: c.background }]}>
        <View style={styles.header}>
          <View style={[styles.headIcon, { backgroundColor: `${c.accent}22` }]}><Bell size={18} color={c.accent} /></View>
          <Text style={[styles.headTitle, { color: c.text }]}>Thông báo</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Đóng"><X size={22} color={c.label} /></Pressable>
        </View>
        <View style={styles.strip}><CounterStrip counters={counters} /></View>
        <ScrollView style={styles.flex} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={c.accent} />}>
          {loading && overdue.length + upcoming.length === 0 ? <ActivityIndicator color={c.accent} style={styles.loader} />
          : failed && overdue.length + upcoming.length === 0 ? (
            <Pressable onPress={() => void load()} accessibilityRole="button" style={styles.empty}>
              <Text style={[styles.emptyTitle, { color: c.danger }]}>Không tải được thông báo</Text>
              <Text style={[styles.emptyDesc, { color: c.label }]}>Bấm để thử lại.</Text>
            </Pressable>
          )
          : overdue.length + upcoming.length === 0 ? (
            <View style={styles.empty}>
              <Text style={[styles.emptyTitle, { color: c.text }]}>Không có thông báo</Text>
              <Text style={[styles.emptyDesc, { color: c.label }]}>Chưa có lịch tái khám nào cần nhắc.</Text>
            </View>
          ) : (
            <>
              {overdue.length > 0 ? (<><GroupTitle title="Quá hạn tái khám" first />{overdue.map((item) => renderItem(item, true))}</>) : null}
              {upcoming.length > 0 ? (<><GroupTitle title="Sắp đến lịch tái khám" first={overdue.length === 0} />{upcoming.map((item) => renderItem(item, false))}</>) : null}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  headIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  headTitle: { flex: 1, fontSize: 22, fontWeight: "800" },
  strip: { paddingHorizontal: 20, paddingBottom: 4 },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  pressed: { opacity: 0.85 },
  row: { flexDirection: "row", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  body: { flex: 1 },
  rowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: "800" },
  tag: { fontSize: 12, fontWeight: "700" },
  desc: { fontSize: 13, marginTop: 2 },
  meta: { fontSize: 12, marginTop: 2 },
  loader: { paddingVertical: 40 },
  empty: { alignItems: "center", paddingVertical: 64 },
  emptyTitle: { fontSize: 16, fontWeight: "700", marginBottom: 4 },
  emptyDesc: { fontSize: 13 },
});
