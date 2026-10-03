import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useTheme } from "../../lib/theme";
import { logoutMobile } from "../../lib/api";
import { getDisplayName } from "../../lib/auth";
import { listPatients } from "../../lib/patients-api";
import { Card } from "../../components/ui/card";
import { Avatar } from "../../components/ui/avatar";

export default function ProfileScreen() {
  const { tokens } = useTheme();
  const [displayName, setDisplayName] = useState("");
  const [patientTotal, setPatientTotal] = useState<number | null>(null);

  useEffect(() => {
    getDisplayName().then((name) => setDisplayName(name ?? "")).catch(() => {});
    listPatients({ page: 1, pageSize: 1 }).then((result) => setPatientTotal(result.total)).catch(() => {});
  }, []);

  function confirmLogout() {
    Alert.alert("Đăng xuất", "Bạn có chắc muốn đăng xuất khỏi tài khoản này?", [
      { text: "Hủy", style: "cancel" },
      { text: "Đăng xuất", style: "destructive", onPress: () => { void logoutMobile().then(() => router.replace("/login")); } },
    ]);
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
      <View style={styles.header}>
        <Avatar name={displayName || "?"} size={72} />
        <Text style={[styles.name, { color: tokens.text }]}>{displayName || "Đang tải..."}</Text>
      </View>

      <View style={styles.content}>
        <Card style={styles.statCard}>
          <Text style={[styles.statValue, { color: tokens.text }]}>{patientTotal === null ? "—" : patientTotal}</Text>
          <Text style={[styles.statLabel, { color: tokens.muted }]}>Bệnh nhân</Text>
        </Card>

        <Pressable
          onPress={confirmLogout}
          style={({ pressed }) => [styles.logoutButton, { backgroundColor: tokens.dangerSurface }, pressed && styles.pressed]}
        >
          <Ionicons name="log-out-outline" size={20} color={tokens.danger} />
          <Text style={[styles.logoutText, { color: tokens.danger }]}>Đăng xuất tài khoản</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { alignItems: "center", paddingTop: 36, paddingBottom: 24, gap: 10 },
  name: { fontSize: 18, fontWeight: "700" },
  content: { padding: 16, gap: 16 },
  statCard: { alignItems: "center", gap: 2 },
  statValue: { fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 12, fontWeight: "600" },
  logoutButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 14, paddingVertical: 14 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.9 },
  logoutText: { fontSize: 15, fontWeight: "700" },
});
