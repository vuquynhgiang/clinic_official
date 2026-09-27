import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { ApiRequestError, mobileFetch } from "../../lib/api";
import { useTheme } from "../../lib/theme";
import { Ionicons } from "@expo/vector-icons";

type Patient = { id: string; patientCode: string; fullName: string; gender: string; birthDate: string | null; birthYear: number | null; phoneRaw: string | null; active: boolean; province: { name: string } | null; ward: { name: string } | null };
type PatientResponse = { items: Patient[]; page: number; total: number; totalPages: number };

function formatBirth(patient: Patient) {
  if (patient.birthDate) { const [year, month, day] = patient.birthDate.slice(0, 10).split("-"); return `${day}/${month}/${year}`; }
  return patient.birthYear ? `Năm ${patient.birthYear}` : "Chưa cập nhật ngày sinh";
}
function genderIcon(gender: string) { return gender === "Nam" ? "male-outline" : gender === "Nữ" ? "female-outline" : "transgender-outline"; }

export default function PatientsScreen() {
  const { tokens } = useTheme();
  const [items, setItems] = useState<Patient[]>([]);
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
      const params = new URLSearchParams({ page: String(targetPage), pageSize: "20" });
      if (query.trim()) params.set("search", query.trim());
      const result = await mobileFetch<PatientResponse>(`/api/clinical/patients?${params}`);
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

  return <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}><FlatList
    data={items} keyExtractor={(item) => item.id} contentContainerStyle={styles.list}
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#1677ff" />}
    ListHeaderComponent={<View style={styles.header}>
      <View style={styles.titleRow}><Text style={[styles.title, { color: tokens.text }]}>Danh sách bệnh nhân</Text><Text style={[styles.badge, { color: tokens.primary, backgroundColor: `${tokens.primary}1A` }]}>{total}</Text></View>
      <View style={styles.searchRow}><TextInput value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} placeholder="Mã hồ sơ, tên hoặc số điện thoại" placeholderTextColor={tokens.muted} returnKeyType="search" style={[styles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]} /><Pressable accessibilityRole="button" accessibilityLabel="Tìm kiếm" onPress={submitSearch} style={[styles.searchButton, { backgroundColor: tokens.primary }]}><Text style={styles.searchButtonText}>Tìm</Text></Pressable></View>
      {error ? <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text><Pressable onPress={() => void load(1, true)}><Text style={styles.retry}>Thử lại</Text></Pressable></View> : null}
    </View>}
    ListEmptyComponent={loading ? <ActivityIndicator size="large" color="#1677ff" style={styles.loader} /> : !error ? <Text style={styles.empty}>Không tìm thấy hồ sơ phù hợp.</Text> : null}
    renderItem={({ item }) => <View style={[styles.card, { backgroundColor: tokens.surface, borderColor: tokens.border }]}><View style={styles.cardTop}><Text style={[styles.name, { color: tokens.text }]}>{item.fullName}</Text><Text style={[styles.status, item.active ? { color: tokens.success, backgroundColor: tokens.successSurface } : { color: tokens.danger, backgroundColor: tokens.dangerSurface }]}>{item.active ? "Đang theo dõi" : "Ngừng theo dõi"}</Text></View><Text style={[styles.code, { color: tokens.code }]}>{item.patientCode}</Text><View style={styles.details}><View accessible accessibilityLabel={`Giới tính: ${item.gender}`}><Ionicons name={genderIcon(item.gender) as "male-outline" | "female-outline" | "transgender-outline"} size={17} color={tokens.muted} /></View><Text style={[styles.detail, { color: tokens.muted }]}>{formatBirth(item)}</Text><Text style={[styles.detail, { color: tokens.muted }]}>{item.phoneRaw || "Chưa có SĐT"}</Text></View>{item.province?.name || item.ward?.name ? <Text style={[styles.address, { color: tokens.muted }]}>{[item.ward?.name, item.province?.name].filter(Boolean).join(", ")}</Text> : null}</View>}
    onEndReached={loadMore} onEndReachedThreshold={0.4} ListFooterComponent={loadingMore ? <ActivityIndicator color="#1677ff" style={styles.footer} /> : null}
  /></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#f7f8fa" }, list: { padding: 16, paddingTop: 28, paddingBottom: 32 }, header: { gap: 6, marginBottom: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 }, title: { color: "#101828", fontSize: 24, fontWeight: "700" }, badge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: "700", overflow: "hidden" }, subtitle: { color: "#667085", fontSize: 14 }, searchRow: { flexDirection: "row", gap: 8, marginTop: 8 },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: "#d0d5dd", borderRadius: 8, paddingHorizontal: 12, backgroundColor: "#fff", color: "#101828" }, searchButton: { minWidth: 58, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#1677ff" }, searchButtonText: { color: "#fff", fontWeight: "700" },
  card: { backgroundColor: "#fff", borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: "#eaecf0" }, cardTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }, name: { flex: 1, color: "#101828", fontSize: 17, fontWeight: "700" }, code: { color: "#175cd3", fontSize: 13, fontWeight: "600", marginTop: 3 },
  status: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 11, overflow: "hidden" }, active: { color: "#027a48", backgroundColor: "#ecfdf3" }, inactive: { color: "#b42318", backgroundColor: "#fef3f2" },
  details: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 12 }, detail: { color: "#475467", fontSize: 13 }, address: { color: "#667085", fontSize: 12, marginTop: 8 },
  errorBox: { backgroundColor: "#fef3f2", borderRadius: 8, padding: 10, marginTop: 8, gap: 6 }, errorText: { color: "#b42318" }, retry: { color: "#b42318", fontWeight: "700" }, empty: { color: "#667085", textAlign: "center", paddingVertical: 40 }, loader: { paddingVertical: 40 }, footer: { paddingVertical: 14 },
});
