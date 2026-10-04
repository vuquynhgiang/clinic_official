import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { listPatients, type PatientRecord } from "../../../lib/patients-api";
import { Card } from "../../../components/ui/card";

function formatBirth(patient: PatientRecord) {
  if (patient.birthDate) return patient.birthDate.slice(0, 4);
  return patient.birthYear ? String(patient.birthYear) : "Chưa cập nhật ngày sinh";
}
function genderIcon(gender: string) { return gender === "Nam" ? "male-outline" : gender === "Nữ" ? "female-outline" : "transgender-outline"; }
function genderColor(gender: string, fallback: string) { return gender === "Nam" ? "#2563EB" : gender === "Nữ" ? "#EC4899" : fallback; }

export default function PatientsScreen() {
  const { tokens } = useTheme();
  const [items, setItems] = useState<PatientRecord[]>([]);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const load = useCallback(async (targetPage: number, replace: boolean, query = submittedSearch) => {
    const currentRequest = ++requestId.current;
    if (replace) setLoading(true); else setLoadingMore(true);
    setError("");
    try {
      const result = await listPatients({ page: targetPage, pageSize: 20, search: query });
      if (currentRequest !== requestId.current) return;
      setItems((previous) => replace ? result.items : [...previous, ...result.items]);
      setPage(result.page); setTotalPages(result.totalPages); setTotal(result.total);
    } catch (cause) {
      if (currentRequest !== requestId.current) return;
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải danh sách bệnh nhân.");
    } finally {
      if (currentRequest === requestId.current) { setLoading(false); setLoadingMore(false); setRefreshing(false); }
    }
  }, [submittedSearch]);

  useEffect(() => { void load(1, true); }, [load]);
  function submitSearch() { setSubmittedSearch(search.trim()); setPage(1); }
  function refresh() { setRefreshing(true); void load(1, true); }
  function loadMore() { if (!loading && !loadingMore && page < totalPages) void load(page + 1, false); }

  // edges=bottom: màn hình này nằm trong Stack (patients/_layout.tsx) đã có header riêng
  // xử lý safe-area-top; thêm top ở đây gây khoảng trống kép phía trên.
  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={tokens.primary} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={[styles.badge, { color: tokens.primary, backgroundColor: `${tokens.primary}1A` }]}>{total} bệnh nhân</Text>
              <View style={styles.spacer} />
            </View>
            <View style={styles.searchRow}>
              <TextInput
                value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} placeholder="Mã hồ sơ, tên hoặc số điện thoại" placeholderTextColor={tokens.muted} returnKeyType="search"
                style={[styles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
              />
              <Pressable accessibilityRole="button" accessibilityLabel="Tìm kiếm" onPress={submitSearch} style={({ pressed }) => [styles.searchButton, { backgroundColor: tokens.primary }, pressed && styles.pressed]}>
                <Text style={[styles.searchButtonText, { color: tokens.buttonText }]}>Tìm</Text>
              </Pressable>
            </View>
            {error ? (
              <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface }]}>
                <Text style={{ color: tokens.danger }}>{error}</Text>
                <Pressable onPress={() => void load(1, true)}><Text style={{ color: tokens.danger, fontWeight: "700" }}>Thử lại</Text></Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
          : !error ? <Text style={[styles.empty, { color: tokens.muted }]}>Không tìm thấy hồ sơ phù hợp.</Text>
          : null
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/(tabs)/patients/${item.id}`)} style={({ pressed }) => [pressed && styles.pressed]}>
            <Card style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={[styles.name, { color: tokens.text }]}>{item.fullName}</Text>
                <View accessible accessibilityLabel={item.active ? "Đang theo dõi" : "Ngừng theo dõi"} style={[styles.statusDot, { backgroundColor: item.active ? tokens.success : tokens.danger }]} />
              </View>
              <Text style={[styles.code, { color: tokens.code }]}>{item.patientCode}</Text>
              <View style={styles.details}>
                <View accessible accessibilityLabel={`Giới tính: ${item.gender}`}>
                  <Ionicons name={genderIcon(item.gender) as "male-outline" | "female-outline" | "transgender-outline"} size={17} color={genderColor(item.gender, tokens.muted)} />
                </View>
                <Text style={[styles.detail, { color: tokens.muted }]}>{formatBirth(item)}</Text>
                <Text style={[styles.detail, { color: tokens.muted }]}>{item.phoneRaw || "Chưa có SĐT"}</Text>
              </View>
              {item.province?.name || item.ward?.name ? (
                <Text style={[styles.address, { color: tokens.muted }]}>{[item.ward?.name, item.province?.name].filter(Boolean).join(", ")}</Text>
              ) : null}
            </Card>
          </Pressable>
        )}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={tokens.primary} style={styles.footer} /> : null}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  list: { padding: 16, paddingTop: 16, paddingBottom: 32 },
  header: { gap: 8, marginBottom: 10 },
  titleRow: { flexDirection: "row", alignItems: "center" },
  badge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: "700", overflow: "hidden" },
  spacer: { flex: 1 },
  searchRow: { flexDirection: "row", gap: 8 },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  searchButton: { minWidth: 58, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  searchButtonText: { fontWeight: "700" },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  card: { marginBottom: 10 },
  cardTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  statusDot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  name: { flex: 1, fontSize: 17, fontWeight: "700" },
  code: { fontSize: 13, fontWeight: "600", marginTop: 3 },
  details: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, marginTop: 12 },
  detail: { fontSize: 13 },
  address: { fontSize: 12, marginTop: 8 },
  errorBox: { borderRadius: 8, padding: 10, gap: 6 },
  empty: { textAlign: "center", paddingVertical: 40 },
  loader: { paddingVertical: 40 },
  footer: { paddingVertical: 14 },
});
