import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { ArrowDownToLine, CircleCheck, FilePen, Inbox, Plus, SlidersHorizontal } from "lucide-react-native";
import { DateRangePicker, FilterLabel, FilterSheet, MultiSelectDropdown, inDateRange, type DateRange } from "../../../components/flat/filter-controls";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { FlatScreen, useFlatColors } from "../../../components/flat/flat-ui";
import { FlatTabHeader, type HeaderCounter } from "../../../components/flat/flat-tab-header";
import { listAllReceipts, type ReceiptRecord } from "../../../lib/inventory-documents-api";

function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

const STATUS_LABEL: Record<string, string> = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CLOSED: "Đã đóng" };

export default function ReceiptsScreen() {
  const { tokens } = useTheme();
  const [items, setItems] = useState<ReceiptRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      // API phân trang mặc định 10 phiếu/trang: tải đủ để danh sách và các chỉ số không bị cắt.
      setItems(await listAllReceipts());
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải danh sách phiếu nhập kho.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  function openCreate() { router.push("/(tabs)/inventory/receipt"); }
  function openEdit(item: ReceiptRecord) { router.push({ pathname: "/(tabs)/inventory/receipt", params: { receiptId: item.id } }); }
  // Quay lại từ màn tạo/sửa phiếu → tải lại danh sách.
  const firstFocus = useRef(true);
  useFocusEffect(useCallback(() => {
    if (firstFocus.current) { firstFocus.current = false; return; }
    void load(true);
  }, [load]));

  const flat = useFlatColors();
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [range, setRange] = useState<DateRange>({ from: null, to: null });
  const [filterVisible, setFilterVisible] = useState(false);
  const hasFilter = statusFilter.length > 0 || range.from !== null;
  const visibleItems = items.filter((item) => (statusFilter.length === 0 || statusFilter.includes(item.status)) && inDateRange(item.receiptDate, range));
  const counters: HeaderCounter[] = [
    { key: "all", Icon: Inbox, label: "Tất cả", value: items.length, color: flat.accent },
    { key: "draft", Icon: FilePen, label: "Nháp", value: items.filter((item) => item.status === "DRAFT").length, color: flat.label },
    { key: "confirmed", Icon: CircleCheck, label: "Đã xác nhận", value: items.filter((item) => item.status === "CONFIRMED").length, color: "#16A34A" },
  ];

  return (
    <FlatScreen>
      <FlatTabHeader
        title="Phiếu nhập kho" subtitle="Nhập thuốc và vật tư theo lô"
        onBack={() => router.back()}
        actions={[
          { key: "filters", Icon: SlidersHorizontal, label: "Bộ lọc", active: hasFilter, dot: hasFilter, onPress: () => setFilterVisible(true) },
          { key: "add", Icon: Plus, label: "Thêm phiếu nhập kho", onPress: openCreate },
        ]}
        counters={counters}
      />
      {error ? (
        <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface, marginHorizontal: 20 }]}>
          <Text style={[styles.errorText, { color: tokens.danger }]}>{error}</Text>
          <Pressable onPress={() => void load()}><Text style={[styles.retry, { color: tokens.danger }]}>Thử lại</Text></Pressable>
        </View>
      ) : null}
      <FlatList
        data={visibleItems}
        keyExtractor={(item) => item.id}
        style={styles.flex}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={flat.accent} />}
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={flat.accent} style={styles.loader} />
          : !error ? <Text style={[styles.empty, { color: flat.label }]}>{hasFilter ? "Không có phiếu nào khớp bộ lọc." : "Chưa có phiếu nhập kho nào."}</Text>
          : null
        }
        renderItem={({ item }) => {
          const statusColor = item.status === "CONFIRMED" ? "#16A34A" : item.status === "CLOSED" ? "#DC2626" : flat.label;
          return (
            <Pressable onPress={() => openEdit(item)} style={({ pressed }) => [styles.row, { borderBottomColor: flat.line }, pressed && styles.pressed]}>
              <View style={[styles.rowIcon, { backgroundColor: `${flat.accent}22` }]}>
                <ArrowDownToLine size={18} color={flat.accent} />
              </View>
              <View style={styles.rowBody}>
                <View style={styles.rowTop}>
                  <Text style={[styles.code, { color: flat.text }]} numberOfLines={1}>{item.receiptCode || "Đang tạo mã..."}</Text>
                  <Text style={[styles.status, { color: statusColor }]}>{STATUS_LABEL[item.status] ?? item.status}</Text>
                </View>
                <Text style={[styles.detail, { color: flat.label }]}>{formatDateOnly(item.receiptDate)} · {item.lines.length} dòng</Text>
              </View>
            </Pressable>
          );
        }}
      />
      <FilterSheet visible={filterVisible} hasFilter={hasFilter} resultCount={visibleItems.length} onClear={() => { setStatusFilter([]); setRange({ from: null, to: null }); }} onClose={() => setFilterVisible(false)}>
        <FilterLabel>Trạng thái</FilterLabel>
        <MultiSelectDropdown
          placeholder="Tất cả trạng thái" selected={statusFilter}
          options={[{ value: "DRAFT", label: STATUS_LABEL.DRAFT }, { value: "CONFIRMED", label: STATUS_LABEL.CONFIRMED }, { value: "CLOSED", label: STATUS_LABEL.CLOSED }]}
          onToggle={(value) => setStatusFilter((old) => (old.includes(value) ? old.filter((item) => item !== value) : [...old, value]))}
        />
        <FilterLabel>Thời gian (từ ngày – đến ngày)</FilterLabel>
        <DateRangePicker value={range} onChange={setRange} />
      </FilterSheet>
    </FlatScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: 20, paddingBottom: 140 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  rowBody: { flex: 1 },
  rowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  pressed: { opacity: 0.85 },
  code: { flex: 1, fontSize: 14, fontWeight: "700" },
  tabularNums: { fontVariant: ["tabular-nums"] },
  status: { fontSize: 12, fontWeight: "700" },
  detail: { fontSize: 12, marginTop: 2 },
  errorBox: { borderRadius: 8, padding: 10, marginTop: 8, gap: 6 }, errorText: {}, retry: { fontWeight: "700" },
  empty: { textAlign: "center", paddingVertical: 40 }, loader: { paddingVertical: 40 },
});

