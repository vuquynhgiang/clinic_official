import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useTheme } from "../../lib/theme";
import { getRevisitReminders, type RevisitReminder } from "../../lib/reminders-api";
import { Badge } from "../ui/badge";

function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

export function NotificationSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { tokens } = useTheme();
  const [overdue, setOverdue] = useState<RevisitReminder[]>([]);
  const [dueToday, setDueToday] = useState<RevisitReminder[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    getRevisitReminders()
      .then((result) => { setOverdue(result.overdue); setDueToday(result.dueToday); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [visible]);

  function goToVisit(item: RevisitReminder) {
    onClose();
    router.push(`/(tabs)/patients/${item.patientId}?visitId=${item.visitId}`);
  }

  function viewAll() {
    onClose();
    router.push("/(tabs)/reminders");
  }

  const items = [...overdue, ...dueToday];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { backgroundColor: tokens.surface }]} onPress={(e) => e.stopPropagation()}>
          <View style={styles.headerRow}>
            <Text style={[styles.title, { color: tokens.text }]}>Thông báo</Text>
            <Pressable onPress={onClose}><Ionicons name="close" size={22} color={tokens.muted} /></Pressable>
          </View>
          {loading ? (
            <Text style={{ color: tokens.muted, paddingVertical: 16 }}>Đang tải...</Text>
          ) : items.length === 0 ? (
            <Text style={{ color: tokens.muted, paddingVertical: 16 }}>Không có thông báo nào.</Text>
          ) : (
            items.slice(0, 8).map((item) => (
              <Pressable key={item.visitId} onPress={() => goToVisit(item)} style={[styles.row, { borderBottomColor: tokens.border }]}>
                <View style={styles.rowBody}>
                  <Text style={[styles.name, { color: tokens.text }]} numberOfLines={1}>{item.patientName}</Text>
                  <Text style={[styles.detail, { color: tokens.muted }]}>Hẹn ngày {formatDateOnly(item.revisitDate)}</Text>
                </View>
                <Badge label={item.group === "OVERDUE" ? `Quá hạn ${item.overdueDays} ngày` : "Còn 2 ngày"} tone={item.group === "OVERDUE" ? "danger" : "primary"} />
              </Pressable>
            ))
          )}
          <Pressable onPress={viewAll} style={styles.viewAll}>
            <Text style={{ color: tokens.primary, fontWeight: "700" }}>Xem tất cả</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-start", alignItems: "flex-end", paddingTop: 70, paddingRight: 12 },
  sheet: { width: 300, borderRadius: 14, padding: 14, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 12, elevation: 6 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  title: { fontSize: 15, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingVertical: 10, borderBottomWidth: 1 },
  rowBody: { flex: 1 },
  name: { fontSize: 13, fontWeight: "600" },
  detail: { fontSize: 11, marginTop: 2 },
  viewAll: { alignItems: "center", paddingTop: 10 },
});
