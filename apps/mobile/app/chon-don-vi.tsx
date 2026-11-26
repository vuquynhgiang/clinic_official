import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { ChevronLeft, ChevronRight, Building2 } from "lucide-react-native";
import { ApiRequestError } from "../lib/api";
import { enterClinic, listClinics, type Clinic } from "../lib/ecosystem-sso";
import { useTheme } from "../lib/theme";

const STATUS_LABEL: Record<string, string> = { TRIAL: "Dùng thử", ACTIVE: "Đang hoạt động", GRACE_PERIOD: "Sắp hết hạn", SUSPENDED: "Tạm ngưng" };

/** Chọn phòng khám của tài khoản hệ thống. Bấm một phòng khám để vào, không cần gõ lại mật khẩu. */
export default function ChooseClinicScreen() {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [clinics, setClinics] = useState<Clinic[] | null>(null);
  const [error, setError] = useState("");
  const [entering, setEntering] = useState<string | null>(null);

  useEffect(() => {
    listClinics().then(setClinics).catch((err) => {
      if (err instanceof ApiRequestError && err.status === 401) { router.replace("/login"); return; }
      setError(err instanceof Error ? err.message : "Không tải được danh sách phòng khám.");
    });
  }, []);

  async function choose(clinic: Clinic) {
    setEntering(clinic.tenant_id);
    try {
      await enterClinic(clinic);
      router.replace("/(tabs)");
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) { router.replace("/login"); return; }
      Alert.alert("Không vào được phòng khám", err instanceof Error ? err.message : "Vui lòng thử lại.");
    } finally {
      setEntering(null);
    }
  }

  return (
    <View style={[styles.flex, { backgroundColor: tokens.background, paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        {router.canGoBack() ? (
          <TouchableOpacity onPress={() => router.back()} hitSlop={10} accessibilityLabel="Quay lại"><ChevronLeft size={26} color={tokens.text} /></TouchableOpacity>
        ) : null}
        <Text style={[styles.title, { color: tokens.text }]}>Chọn phòng khám</Text>
      </View>
      {error ? <Text style={[styles.note, { color: tokens.muted }]}>{error}</Text> : null}
      {!clinics && !error ? <ActivityIndicator style={{ marginTop: 32 }} color={tokens.primary} /> : null}
      {clinics?.length === 0 ? <Text style={[styles.note, { color: tokens.muted }]}>Tài khoản của bạn chưa thuộc phòng khám nào dùng được trên app.</Text> : null}
      <FlatList
        data={clinics ?? []}
        keyExtractor={(clinic) => clinic.tenant_id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24 }}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => void choose(item)} disabled={!!entering} accessibilityRole="button"
            style={({ pressed }) => [styles.row, { backgroundColor: tokens.surface, borderColor: tokens.border, opacity: pressed ? 0.8 : 1 }]}
          >
            <Building2 size={22} color={tokens.primary} />
            <View style={styles.flex}>
              <Text style={[styles.name, { color: tokens.text }]} numberOfLines={1}>{item.tenant_name}</Text>
              <Text style={[styles.meta, { color: tokens.muted }]} numberOfLines={1}>
                {[item.is_owner ? "Chủ phòng khám" : null, STATUS_LABEL[item.status] ?? item.status].filter(Boolean).join(" · ")}
              </Text>
            </View>
            {entering === item.tenant_id ? <ActivityIndicator color={tokens.primary} /> : <ChevronRight size={20} color={tokens.muted} />}
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, marginBottom: 16 },
  title: { fontSize: 22, fontWeight: "800" },
  note: { fontSize: 14, paddingHorizontal: 20, marginBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: 16, borderWidth: 1, marginBottom: 10 },
  name: { fontSize: 16, fontWeight: "700" },
  meta: { fontSize: 13, marginTop: 2 },
});
