import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useTheme } from "../../../lib/theme";
import { logoutMobile } from "../../../lib/api";
import { getDisplayName } from "../../../lib/auth";
import { listPatients } from "../../../lib/patients-api";
import { getRevisitReminders } from "../../../lib/reminders-api";
import { Card } from "../../../components/ui/card";
import { Avatar } from "../../../components/ui/avatar";

type MenuItem = { key: string; label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void };

export default function ProfileScreen() {
  const { tokens } = useTheme();
  const [displayName, setDisplayName] = useState("");
  const [patientTotal, setPatientTotal] = useState<number | null>(null);
  const [reminderTotal, setReminderTotal] = useState<number | null>(null);

  useEffect(() => {
    getDisplayName().then((name) => setDisplayName(name ?? "")).catch(() => {});
    listPatients({ page: 1, pageSize: 1 }).then((result) => setPatientTotal(result.total)).catch(() => {});
    getRevisitReminders().then((result) => setReminderTotal(result.total)).catch(() => {});
  }, []);

  function confirmLogout() {
    Alert.alert("Đăng xuất", "Bạn có chắc muốn đăng xuất khỏi tài khoản này?", [
      { text: "Hủy", style: "cancel" },
      { text: "Đăng xuất", style: "destructive", onPress: () => { void logoutMobile().then(() => router.replace("/login")); } },
    ]);
  }

  const menuItems: MenuItem[] = [
    { key: "security", label: "Bảo mật & Mật khẩu", icon: "shield-checkmark-outline", onPress: () => router.push("/(tabs)/profile/change-password") },
    { key: "activity", label: "Lịch sử hoạt động", icon: "time-outline", onPress: () => router.push("/(tabs)/inventory/activity") },
  ];

  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Avatar name={displayName || "?"} size={72} />
          <Text style={[styles.name, { color: tokens.text }]}>{displayName || "Đang tải..."}</Text>
        </View>

        <View style={styles.statsRow}>
          <Card style={styles.statCard}>
            <Text style={[styles.statValue, { color: tokens.text }]}>{patientTotal === null ? "—" : patientTotal}</Text>
            <Text style={[styles.statLabel, { color: tokens.muted }]}>Bệnh nhân</Text>
          </Card>
          <Card style={styles.statCard}>
            <Text style={[styles.statValue, { color: tokens.text }]}>{reminderTotal === null ? "—" : reminderTotal}</Text>
            <Text style={[styles.statLabel, { color: tokens.muted }]}>Lịch tái khám cần chú ý</Text>
          </Card>
        </View>

        <Card style={styles.menuCard}>
          {menuItems.map((item, index) => (
            <Pressable
              key={item.key}
              onPress={item.onPress}
              style={({ pressed }) => [styles.menuRow, index < menuItems.length - 1 && { borderBottomWidth: 1, borderBottomColor: tokens.border }, pressed && styles.pressed]}
            >
              <View style={[styles.menuIconWrap, { backgroundColor: `${tokens.primary}1A` }]}>
                <Ionicons name={item.icon} size={18} color={tokens.primary} />
              </View>
              <Text style={[styles.menuLabel, { color: tokens.text }]}>{item.label}</Text>
              <Ionicons name="chevron-forward" size={18} color={tokens.muted} />
            </Pressable>
          ))}
        </Card>

        <Pressable
          onPress={confirmLogout}
          style={({ pressed }) => [styles.logoutButton, { backgroundColor: tokens.dangerSurface }, pressed && styles.pressed]}
        >
          <Ionicons name="log-out-outline" size={20} color={tokens.danger} />
          <Text style={[styles.logoutText, { color: tokens.danger }]}>Đăng xuất tài khoản</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
  header: { alignItems: "center", paddingTop: 20, paddingBottom: 4, gap: 10 },
  name: { fontSize: 18, fontWeight: "700" },
  statsRow: { flexDirection: "row", gap: 10 },
  statCard: { flex: 1, alignItems: "center", gap: 2 },
  statValue: { fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 12, fontWeight: "600", textAlign: "center" },
  menuCard: { padding: 0, overflow: "hidden" },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 14 },
  menuIconWrap: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  menuLabel: { flex: 1, fontSize: 14, fontWeight: "600" },
  pressed: { opacity: 0.85 },
  logoutButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 14, paddingVertical: 14 },
  logoutText: { fontSize: 15, fontWeight: "700" },
});
