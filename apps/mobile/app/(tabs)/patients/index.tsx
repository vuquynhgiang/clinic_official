import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Linking, Modal, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { listPatients, type PatientGender, type PatientRecord } from "../../../lib/patients-api";
import { Phone, Plus, SlidersHorizontal, UserCheck, Users, CirclePause } from "lucide-react-native";
import { PatientFormModal } from "../../../components/patients/patient-form-modal";
import { FlatScreen, FlatSearch, useFlatColors } from "../../../components/flat/flat-ui";
import { FlatTabHeader, type HeaderCounter } from "../../../components/flat/flat-tab-header";
import { HeaderActions } from "../../../components/flat/header-actions";
import { getAvatarColors, getInitials } from "../../../components/flat/avatar-utils";

const GENDERS: PatientGender[] = ["Nam", "Nữ", "Khác", "Chưa xác định"];

function ageOf(patient: PatientRecord): string | null {
  const year = patient.birthDate ? Number(patient.birthDate.slice(0, 4)) : patient.birthYear;
  if (!year) return null;
  return `${new Date().getFullYear() - year} tuổi`;
}

type StatusFilter = "all" | "active" | "inactive";
type PatientFilters = { genders: PatientGender[]; status: StatusFilter };
const NO_FILTERS: PatientFilters = { genders: [], status: "all" };
const STATUS_OPTIONS: { key: StatusFilter; label: string }[] = [{ key: "all", label: "Tất cả" }, { key: "active", label: "Đang theo dõi" }, { key: "inactive", label: "Ngừng theo dõi" }];

// Danh sách API chỉ lọc theo từ khóa; giới tính/trạng thái lọc trên các hồ sơ đã tải.
function applyFilters(items: PatientRecord[], filters: PatientFilters) {
  return items.filter((item) =>
    (filters.genders.length === 0 || filters.genders.includes(item.gender as PatientGender))
    && (filters.status === "all" || (filters.status === "active") === item.active));
}
function filterCount(filters: PatientFilters) { return filters.genders.length + (filters.status === "all" ? 0 : 1); }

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
  const [formVisible, setFormVisible] = useState(false);
  const [filters, setFilters] = useState<PatientFilters>(NO_FILTERS);
  const [filterVisible, setFilterVisible] = useState(false);
  const [phonePatient, setPhonePatient] = useState<PatientRecord | null>(null);
  const flat = useFlatColors();
  const visibleItems = applyFilters(items, filters);
  const activeFilters = filterCount(filters);
  // Số "đang theo dõi / ngừng" đếm trên các hồ sơ đã tải của kết quả hiện tại (API không trả sẵn số đếm theo trạng thái).
  const activeCount = items.filter((item) => item.active).length;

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
  function handleCreated(item: PatientRecord) {
    setItems((previous) => [item, ...previous]);
    setTotal((previous) => previous + 1);
  }

  // Tìm kiếm trực tiếp (trễ 350ms) như tab Members của homecare.
  useEffect(() => {
    const timer = setTimeout(() => { setSubmittedSearch(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  // Mới tải một phần danh sách thì số theo trạng thái chỉ là số tối thiểu: thêm dấu "+" để không lẫn với tổng của server.
  const partial = items.length < total;
  const counters: HeaderCounter[] = [
    { key: "all", Icon: Users, label: "Hồ sơ", value: total, color: flat.accent, onPress: () => setFilters(NO_FILTERS) },
    { key: "active", Icon: UserCheck, label: "Đang theo dõi", value: partial ? `${activeCount}+` : activeCount, color: "#16A34A", onPress: () => setFilters({ ...filters, status: "active" }) },
    { key: "inactive", Icon: CirclePause, label: "Ngừng", value: partial ? `${items.length - activeCount}+` : items.length - activeCount, color: flat.danger, onPress: () => setFilters({ ...filters, status: "inactive" }) },
  ];

  return (
    <FlatScreen>
      <FlatTabHeader
        title="Bệnh nhân"
        trailing={<HeaderActions />}
        counters={counters}
      />
      <View style={styles.searchRow}>
        <View style={styles.flex}>
          <FlatSearch value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} placeholder="Tìm theo tên, mã hồ sơ, số điện thoại..." style={{ marginHorizontal: 0 }} />
        </View>
        <Pressable hitSlop={8} onPress={() => setFilterVisible(true)} accessibilityRole="button" accessibilityLabel={activeFilters ? `Bộ lọc, ${activeFilters} đang bật` : "Bộ lọc"} style={styles.rowAction}>
          <SlidersHorizontal size={22} color={activeFilters > 0 ? flat.accent : flat.text} />
          {activeFilters > 0 ? <View style={[styles.actionDot, { backgroundColor: flat.accent }]} /> : null}
        </Pressable>
        <Pressable onPress={() => setFormVisible(true)} accessibilityRole="button" accessibilityLabel="Thêm bệnh nhân" style={({ pressed }) => [styles.addButton, { backgroundColor: `${flat.accent}22` }, pressed && { opacity: 0.85 }]}>
          <Plus size={22} color={flat.accent} />
        </Pressable>
      </View>
      {error ? (
        <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface, marginHorizontal: 20, marginTop: 8 }]}>
          <Text style={{ color: tokens.danger }}>{error}</Text>
          <Pressable onPress={() => void load(1, true)}><Text style={{ color: tokens.danger, fontWeight: "700" }}>Thử lại</Text></Pressable>
        </View>
      ) : null}
      <FlatList
        data={visibleItems}
        keyExtractor={(item) => item.id}
        style={styles.flex}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={flat.accent} />}
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={flat.accent} style={styles.loader} />
          : !error ? (
            <View style={styles.emptyBox}>
              <Text style={[styles.emptyTitle, { color: flat.text }]}>Không tìm thấy bệnh nhân</Text>
              <Text style={[styles.emptyDesc, { color: flat.label }]}>{search ? "Thử tìm với từ khóa khác" : "Chưa có hồ sơ bệnh nhân nào"}</Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const addressText = [item.address, item.ward?.name, item.province?.name].filter(Boolean).join(", ") || "Chưa có địa chỉ";
          const age = ageOf(item);
          const avatar = getAvatarColors(item.fullName || item.id);
          return (
            <Pressable onPress={() => router.push(`/(tabs)/patients/${item.id}`)} style={({ pressed }) => [styles.item, { borderBottomColor: flat.line }, pressed && styles.pressed]}>
              <View>
                <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
                  <Text style={[styles.avatarText, { color: avatar.text }]}>{getInitials(item.fullName)}</Text>
                </View>
                <View style={[styles.statusDot, { backgroundColor: item.active ? "#16A34A" : flat.label, borderColor: flat.surface }]} />
              </View>
              <View style={styles.itemBody}>
                <Text style={[styles.name, { color: flat.text }]} numberOfLines={1}>{item.fullName}</Text>
                <Text style={[styles.detail, { color: flat.label }]} numberOfLines={1}>{item.patientCode}{age ? ` · ${age}` : ""}</Text>
                <Text style={[styles.detail, { color: flat.label }]} numberOfLines={1}>{addressText}</Text>
              </View>
              <View style={styles.statusCol}>
                <Text style={[styles.status, { color: item.active ? "#16A34A" : flat.label }]}>{item.active ? "Đang theo dõi" : "Ngừng theo dõi"}</Text>
                {item.phoneRaw ? (
                  <Pressable onPress={() => setPhonePatient(item)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Gọi ${item.fullName}`} style={[styles.phoneButton, { backgroundColor: `${flat.accent}22` }]}>
                    <Phone size={15} color={flat.accent} />
                  </Pressable>
                ) : null}
              </View>
            </Pressable>
          );
        }}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={flat.accent} style={styles.footer} /> : null}
      />
      <PatientFilterSheet visible={filterVisible} filters={filters} resultCount={visibleItems.length} onChange={setFilters} onClose={() => setFilterVisible(false)} />
      <PatientFormModal visible={formVisible} initial={null} onClose={() => setFormVisible(false)} onSaved={handleCreated} />
      <PhoneCallModal patient={phonePatient} onClose={() => setPhonePatient(null)} />
    </FlatScreen>
  );
}

/** Popup số điện thoại: hiện số và nút Gọi để mở trình quay số của máy. */
function PhoneCallModal({ patient, onClose }: { patient: PatientRecord | null; onClose: () => void }) {
  const { tokens } = useTheme();
  const flat = useFlatColors();
  return (
    <Modal visible={patient !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={phoneStyles.backdrop} onPress={onClose} accessibilityLabel="Đóng">
        <Pressable style={[phoneStyles.card, { backgroundColor: tokens.surface }]} onPress={(event) => event.stopPropagation()}>
          <View style={[phoneStyles.iconWrap, { backgroundColor: `${flat.accent}22` }]}><Phone size={24} color={flat.accent} /></View>
          <Text style={[phoneStyles.name, { color: tokens.text }]} numberOfLines={2}>{patient?.fullName}</Text>
          <Text style={[phoneStyles.number, { color: tokens.text }]} selectable>{patient?.phoneRaw}</Text>
          <View style={phoneStyles.actions}>
            <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [phoneStyles.pill, { backgroundColor: `${tokens.muted}22` }, pressed && { opacity: 0.85 }]}>
              <Text style={[phoneStyles.pillText, { color: tokens.text }]}>Đóng</Text>
            </Pressable>
            <Pressable
              onPress={() => { const phone = patient?.phoneRaw?.replace(/[^\d+]/g, ""); onClose(); if (phone) Linking.openURL(`tel:${phone}`).catch(() => {}); }}
              accessibilityRole="button" accessibilityLabel="Gọi"
              style={({ pressed }) => [phoneStyles.pill, { backgroundColor: flat.accent }, pressed && { opacity: 0.9 }]}
            >
              <Phone size={16} color={flat.onAccent} />
              <Text style={[phoneStyles.pillText, { color: flat.onAccent }]}>Gọi</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function PatientFilterSheet({ visible, filters, resultCount, onChange, onClose }: {
  visible: boolean; filters: PatientFilters; resultCount: number; onChange: (next: PatientFilters) => void; onClose: () => void;
}) {
  const { tokens } = useTheme();
  const toggleGender = (gender: PatientGender) => onChange({ ...filters, genders: filters.genders.includes(gender) ? filters.genders.filter((g) => g !== gender) : [...filters.genders, gender] });
  const chip = (selected: boolean) => [sheetStyles.chip, { borderColor: selected ? tokens.primary : tokens.inputBorder, backgroundColor: selected ? `${tokens.primary}1A` : "transparent" }];
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={sheetStyles.container}>
        <Pressable style={sheetStyles.backdrop} onPress={onClose} accessibilityLabel="Đóng bộ lọc" />
        <SafeAreaView edges={["bottom"]} style={[sheetStyles.sheet, { backgroundColor: tokens.background }]}>
          <View style={sheetStyles.header}>
            <Text style={[sheetStyles.title, { color: tokens.text }]}>Bộ lọc</Text>
            {filterCount(filters) ? <Pressable onPress={() => onChange(NO_FILTERS)}><Text style={{ color: tokens.primary, fontWeight: "700" }}>Xóa lọc</Text></Pressable> : null}
          </View>
          <Text style={[sheetStyles.label, { color: tokens.muted }]}>Giới tính</Text>
          <View style={sheetStyles.chips}>
            {GENDERS.map((gender) => (
              <Pressable key={gender} onPress={() => toggleGender(gender)} style={chip(filters.genders.includes(gender))}>
                <Text style={[sheetStyles.chipText, { color: filters.genders.includes(gender) ? tokens.primary : tokens.text }]}>{gender}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={[sheetStyles.label, { color: tokens.muted }]}>Trạng thái</Text>
          <View style={sheetStyles.chips}>
            {STATUS_OPTIONS.map((option) => (
              <Pressable key={option.key} onPress={() => onChange({ ...filters, status: option.key })} style={chip(filters.status === option.key)}>
                <Text style={[sheetStyles.chipText, { color: filters.status === option.key ? tokens.primary : tokens.text }]}>{option.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={onClose} style={({ pressed }) => [sheetStyles.apply, { backgroundColor: tokens.primary }, pressed && { opacity: 0.9 }]}>
            <Text style={[sheetStyles.applyText, { color: tokens.buttonText }]}>Hiện {resultCount} kết quả</Text>
          </Pressable>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 4 },
  rowAction: { paddingVertical: 8 },
  addButton: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  actionDot: { position: "absolute", top: 4, right: -2, width: 8, height: 8, borderRadius: 4 },
  list: { paddingHorizontal: 20, paddingBottom: 140 },
  pressed: { opacity: 0.85 },
  item: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 14, fontWeight: "700" },
  statusDot: { position: "absolute", right: -2, bottom: -2, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  itemBody: { flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: "700" },
  status: { fontSize: 12, fontWeight: "700" },
  statusCol: { alignItems: "flex-end", gap: 6 },
  phoneButton: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  detail: { fontSize: 12, marginTop: 2 },
  errorBox: { borderRadius: 8, padding: 10, gap: 6 },
  emptyBox: { alignItems: "center", paddingVertical: 64, paddingHorizontal: 16 },
  emptyTitle: { fontSize: 16, fontWeight: "700", textAlign: "center", marginBottom: 4 },
  emptyDesc: { fontSize: 13, textAlign: "center" },
  loader: { paddingVertical: 40 },
  footer: { paddingVertical: 14 },
});

const sheetStyles = StyleSheet.create({
  container: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill as object, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 10 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 20, fontWeight: "800" },
  label: { fontSize: 12, fontWeight: "700", marginTop: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  chipText: { fontSize: 13, fontWeight: "600" },
  apply: { marginTop: 16, borderRadius: 14, paddingVertical: 15, alignItems: "center" },
  applyText: { fontSize: 15, fontWeight: "700" },
});

const phoneStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 340, borderRadius: 24, padding: 24, alignItems: "center", gap: 8 },
  iconWrap: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  name: { fontSize: 16, fontWeight: "700", textAlign: "center" },
  number: { fontSize: 26, fontWeight: "800", letterSpacing: 0.5, marginBottom: 12, fontVariant: ["tabular-nums"] },
  actions: { flexDirection: "row", gap: 10, alignSelf: "stretch" },
  pill: { flex: 1, height: 44, borderRadius: 22, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" },
  pillText: { fontSize: 15, fontWeight: "800" },
});
