import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Check, ChevronDown, ChevronUp, SlidersHorizontal, X } from "lucide-react-native";
import { FilterChip, FlatScreen, FlatSearch, useFlatColors } from "../../../components/flat/flat-ui";
import { FlatTabHeader } from "../../../components/flat/flat-tab-header";
import { ApiRequestError, mobileFetch } from "../../../lib/api";
import { getInventoryAlerts, getLocations, type ExpiryAlert } from "../../../lib/inventory-documents-api";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "../../../lib/theme";

// Khi lọc theo vị trí, API trả từng dòng (vị trí, lô, thuốc) nên có thêm lot/location.
type StockItem = {
  id: string; medicineId: string; qtyOnHand: number;
  medicine: { barcode: string | null; name: string; unitBase: string; active: boolean };
  lot?: { id: string; lotNumber: string; expiredDate: string | null };
  location?: { id: string; code: string; warehouse: string };
};
type StockResponse = { items: StockItem[]; page: number; total: number; totalPages: number };

type LocationStockItem = {
  id: string;
  qtyOnHand: number;
  lot: { id: string; lotNumber: string; expiredDate: string | null };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
};
type LocationStockResponse = { items: LocationStockItem[]; page: number; total: number; totalPages: number };

function formatExpiry(expiredDate: string | null) {
  if (!expiredDate) return "Không có hạn dùng";
  const [year, month, day] = expiredDate.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

type AlertKey = "expiry" | "low";
const ALERT_LABEL: Record<AlertKey, string> = { expiry: "Expired", low: "Low stock" };
const SEVERITY_ORDER = ["EXPIRED", "TODAY", "WITHIN_30", "WITHIN_60", "WITHIN_90"];

/** Mỗi thuốc có thể có nhiều lô cảnh báo — giữ mức nghiêm trọng nhất. */
function worstExpiryPerMedicine(alerts: ExpiryAlert[]): ExpiryAlert[] {
  const byMedicine = new Map<string, ExpiryAlert>();
  for (const alert of alerts) {
    const current = byMedicine.get(alert.medicineId);
    if (!current || SEVERITY_ORDER.indexOf(alert.severity) < SEVERITY_ORDER.indexOf(current.severity)) byMedicine.set(alert.medicineId, alert);
  }
  return [...byMedicine.values()];
}

export default function InventoryScreen() {
  const { tokens } = useTheme();
  const [items, setItems] = useState<StockItem[]>([]);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [alertFilter, setAlertFilter] = useState<AlertKey[]>([]);
  // Dùng ref để load() đọc được bộ cảnh báo mới nhất mà không phải tải lại khi cảnh báo về muộn.
  const expiryByMedicine = useRef(new Map<string, string>());
  const lowStockIds = useRef(new Set<string>());
  const [alertsVersion, setAlertsVersion] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, { items: LocationStockItem[]; total: number; loading: boolean; error: string }>>({});
  const flat = useFlatColors();
  const [locations, setLocations] = useState<{ id: string; label: string; active: boolean }[]>([]);
  const [locationIds, setLocationIds] = useState<string[]>([]);
  const [filterVisible, setFilterVisible] = useState(false);
  const selectedLocations = locations.filter((location) => locationIds.includes(location.id));
  const hasLocationFilter = locationIds.length > 0;

  useEffect(() => {
    getInventoryAlerts()
      .then((result) => {
        expiryByMedicine.current = new Map(worstExpiryPerMedicine(result.expiryAlerts).map((alert) => [alert.medicineId, alert.severity]));
        lowStockIds.current = new Set(result.lowStockAlerts.map((alert) => alert.medicineId));
        setAlertsVersion((value) => value + 1);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    getLocations()
      .then((result) => setLocations(result.items.map((location) => ({ id: location.id, label: `${location.code} · ${location.warehouse}`, active: location.active }))))
      .catch(() => {});
  }, []);

  // Bấm một dòng thuốc: sổ xuống tồn theo vị trí/lô; bấm lại để thu gọn. Kết quả được nhớ lại theo thuốc.
  function toggleExpand(item: StockItem) {
    const next = expandedId === item.id ? null : item.id;
    setExpandedId(next);
    if (!next || details[item.medicineId]) return;
    setDetails((old) => ({ ...old, [item.medicineId]: { items: [], total: 0, loading: true, error: "" } }));
    mobileFetch<LocationStockResponse>(`/api/inventory/stock?view=location&medicineId=${item.medicineId}&page=1&pageSize=50`)
      .then((result) => setDetails((old) => ({ ...old, [item.medicineId]: { items: result.items, total: result.total, loading: false, error: "" } })))
      .catch((cause) => setDetails((old) => ({ ...old, [item.medicineId]: { items: [], total: 0, loading: false, error: cause instanceof ApiRequestError ? cause.message : "Không thể tải tồn theo vị trí." } })));
  }

  const load = useCallback(async (targetPage: number, replace: boolean, query = submittedSearch) => {
    if (replace) setLoading(true); else setLoadingMore(true);
    setError(""); if (replace) setExpandedId(null);
    try {
      const alertMatch = (medicineId: string) =>
        alertFilter.length === 0
        || (alertFilter.includes("expiry") && expiryByMedicine.current.has(medicineId))
        || (alertFilter.includes("low") && lowStockIds.current.has(medicineId));
      if (hasLocationFilter || alertFilter.length > 0) {
        // API chỉ lọc một vị trí và không lọc theo cảnh báo: tải hết các trang (danh mục nhỏ) cho từng vị trí
        // đã chọn rồi gộp/lọc tại máy, tắt phân trang.
        const collected: StockItem[] = [];
        for (const targetLocation of hasLocationFilter ? locationIds : [null]) {
          const base = new URLSearchParams({ view: targetLocation ? "location" : "product" });
          if (targetLocation) base.set("locationId", targetLocation);
          if (query.trim()) base.set("search", query.trim());
          let current = 1; let pages = 1;
          do {
            const params = new URLSearchParams(base); params.set("page", String(current)); params.set("pageSize", "100");
            const result = await mobileFetch<StockResponse>(`/api/inventory/stock?${params}`);
            collected.push(...result.items.filter((item) => alertMatch(item.medicineId)));
            pages = result.totalPages; current += 1;
          } while (current <= pages);
        }
        if (locationIds.length > 1) collected.sort((a, b) => a.medicine.name.localeCompare(b.medicine.name, "vi") || (a.location?.code ?? "").localeCompare(b.location?.code ?? ""));
        setItems(collected); setPage(1); setTotalPages(1); setTotal(collected.length);
      } else {
        const params = new URLSearchParams({ view: "product", page: String(targetPage), pageSize: "20" });
        if (query.trim()) params.set("search", query.trim());
        const result = await mobileFetch<StockResponse>(`/api/inventory/stock?${params}`);
        setItems((old) => (replace ? result.items : [...old, ...result.items]));
        setPage(result.page); setTotalPages(result.totalPages); setTotal(result.total);
      }
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải tồn kho.");
    } finally {
      setLoading(false); setLoadingMore(false); setRefreshing(false);
    }
  }, [submittedSearch, locationIds, hasLocationFilter, alertFilter, alertsVersion]);

  useEffect(() => { void load(1, true); }, [load]);
  function submitSearch() { setSubmittedSearch(search.trim()); setPage(1); }
  function loadMore() { if (!loading && !loadingMore && page < totalPages) void load(page + 1, false); }

  // Tìm kiếm trực tiếp (trễ 350ms), giống các tab danh sách khác.
  useEffect(() => {
    const timer = setTimeout(() => { setSubmittedSearch(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  return (
    <FlatScreen>
      <FlatTabHeader
        title="Danh sách tồn kho"
        subtitle={hasLocationFilter ? `${total} dòng tồn · ${selectedLocations.length === 1 ? selectedLocations[0].label : `${locationIds.length} vị trí`}` : `${total} loại thuốc · tra cứu vị trí, số lượng`}
        onBack={() => router.back()}
        actions={[{ key: "filters", Icon: SlidersHorizontal, label: "Bộ lọc", active: hasLocationFilter || alertFilter.length > 0, dot: hasLocationFilter || alertFilter.length > 0, onPress: () => setFilterVisible(true) }]}
      />
      <View style={styles.searchWrap}>
        <FlatSearch value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} placeholder="Tìm theo tên thuốc..." />
      </View>
      {hasLocationFilter || alertFilter.length > 0 ? (
        <View style={styles.activeFilter}>
          {selectedLocations.map((location) => (
            <Pressable key={location.id} onPress={() => setLocationIds((old) => old.filter((id) => id !== location.id))} accessibilityRole="button" accessibilityLabel={`Bỏ lọc vị trí ${location.label}`} style={[styles.activeChip, { backgroundColor: flat.accent }]}>
              <Text style={[styles.activeChipText, { color: flat.onAccent }]}>{location.label}</Text>
              <X size={14} color={flat.onAccent} />
            </Pressable>
          ))}
          {alertFilter.map((key) => (
            <Pressable key={key} onPress={() => setAlertFilter((old) => old.filter((value) => value !== key))} accessibilityRole="button" accessibilityLabel={`Bỏ lọc ${ALERT_LABEL[key]}`} style={[styles.activeChip, { backgroundColor: flat.accent }]}>
              <Text style={[styles.activeChipText, { color: flat.onAccent }]}>{ALERT_LABEL[key]}</Text>
              <X size={14} color={flat.onAccent} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {error.trim() ? (
        <View style={[styles.error, { backgroundColor: tokens.dangerSurface, marginHorizontal: 20 }]}>
          <Text style={[styles.errorText, { color: tokens.danger }]}>{error}</Text>
          <Pressable onPress={() => void load(1, true)}><Text style={[styles.retry, { color: tokens.danger }]}>Thử lại</Text></Pressable>
        </View>
      ) : null}
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        style={styles.flex}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(1, true); }} tintColor={flat.accent} />}
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={flat.accent} style={styles.loader} />
          : !error.trim() ? <Text style={[styles.empty, { color: flat.label }]}>Không có dữ liệu tồn kho.</Text>
          : null
        }
        renderItem={({ item }) => {
          const expandable = !item.lot;
          const expanded = expandable && expandedId === item.id;
          const detail = details[item.medicineId];
          const expirySeverity = expiryByMedicine.current.get(item.medicineId);
          const expiredNow = expirySeverity === "EXPIRED" || expirySeverity === "TODAY";
          const isLowStock = lowStockIds.current.has(item.medicineId);
          return (
            <View style={[styles.item, { borderBottomColor: flat.line }]}>
              <Pressable disabled={!expandable} onPress={() => toggleExpand(item)} accessibilityRole="button" accessibilityState={{ expanded }} style={({ pressed }) => [styles.itemRow, pressed && styles.cardPressed]}>
                <View style={styles.nameWrap}>
                  <Text style={[styles.name, { color: flat.text }]} numberOfLines={2}>{item.medicine.name}</Text>
                  <View style={styles.codeRow}>
                    <Text style={[styles.code, { color: flat.label }]}>
                      {item.lot ? `Lô ${item.lot.lotNumber} · HSD ${formatExpiry(item.lot.expiredDate)}` : item.medicine.barcode || "Chưa có mã thuốc"}{!item.medicine.active ? " · Ngừng dùng" : ""}
                    </Text>
                    {expirySeverity ? <Text style={[styles.tag, { color: expiredNow ? "#B91C1C" : "#B45309", backgroundColor: expiredNow ? "#FEE2E2" : "#FEF3C7" }]}>Expired</Text> : null}
                    {isLowStock ? <Text style={[styles.tag, { color: "#B91C1C", backgroundColor: "#FEE2E2" }]}>Low stock</Text> : null}
                  </View>
                </View>
                <View style={styles.qtyBox}>
                  <Text style={[styles.qty, styles.tabularNums, { color: flat.text }]}>{item.qtyOnHand.toLocaleString("vi-VN")}</Text>
                  <Text style={[styles.unit, { color: flat.label }]}>{item.medicine.unitBase}</Text>
                </View>
              </Pressable>
              {expanded ? (
                <View style={[styles.detailBox, { borderLeftColor: flat.accent }]}>
                  {!detail || detail.loading ? <ActivityIndicator color={flat.accent} style={styles.detailLoader} /> : null}
                  {detail?.error ? <Text style={{ color: tokens.danger, fontSize: 12 }}>{detail.error}</Text> : null}
                  {detail && !detail.loading && !detail.error && detail.items.length === 0 ? <Text style={[styles.detailText, { color: flat.label }]}>Chưa có tồn tại vị trí nào.</Text> : null}
                  {detail?.items.map((row) => (
                    <View key={row.id} style={styles.detailRow}>
                      <View style={styles.nameWrap}>
                        <Text style={[styles.detailTitle, { color: flat.text }]}>{row.location.code} · {row.location.warehouse}</Text>
                        <Text style={[styles.detailText, { color: flat.label }]}>Lô {row.lot.lotNumber} · HSD {formatExpiry(row.lot.expiredDate)}</Text>
                      </View>
                      <Text style={[styles.detailQty, styles.tabularNums, { color: flat.text }]}>{row.qtyOnHand.toLocaleString("vi-VN")}</Text>
                    </View>
                  ))}
                  {detail && detail.total > detail.items.length ? <Text style={[styles.detailText, { color: flat.label }]}>Và {detail.total - detail.items.length} vị trí khác</Text> : null}
                </View>
              ) : null}
            </View>
          );
        }}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={flat.accent} style={styles.footer} /> : null}
      />
      <LocationFilterSheet
        visible={filterVisible} locations={locations} selectedIds={locationIds} alertFilter={alertFilter} resultCount={total}
        onToggleLocation={(id) => setLocationIds((old) => (old.includes(id) ? old.filter((value) => value !== id) : [...old, id]))} onToggleAlert={(key) => setAlertFilter((old) => (old.includes(key) ? old.filter((value) => value !== key) : [...old, key]))}
        onClear={() => { setLocationIds([]); setAlertFilter([]); }} onClose={() => setFilterVisible(false)}
      />
    </FlatScreen>
  );
}

function LocationFilterSheet({ visible, locations, selectedIds, alertFilter, resultCount, onToggleLocation, onToggleAlert, onClear, onClose }: {
  visible: boolean; locations: { id: string; label: string; active: boolean }[]; selectedIds: string[]; alertFilter: AlertKey[]; resultCount: number;
  onToggleLocation: (id: string) => void; onToggleAlert: (key: AlertKey) => void; onClear: () => void; onClose: () => void;
}) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  const hasFilter = selectedIds.length > 0 || alertFilter.length > 0;
  const summary = selectedIds.length === 0 ? "Tất cả vị trí" : selectedIds.length === 1 ? (locations.find((location) => location.id === selectedIds[0])?.label ?? "1 vị trí") : `${selectedIds.length} vị trí đã chọn`;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={sheetStyles.container}>
        <Pressable style={sheetStyles.backdropFill} onPress={onClose} accessibilityLabel="Đóng bộ lọc" />
        <SafeAreaView edges={["bottom"]} style={[sheetStyles.filterSheet, { backgroundColor: tokens.background }]}>
          <View style={sheetStyles.header}>
            <Text style={[sheetStyles.title, { color: tokens.text, flex: 1 }]}>Bộ lọc</Text>
            {hasFilter ? <Pressable onPress={onClear}><Text style={{ color: tokens.primary, fontWeight: "700" }}>Xóa lọc</Text></Pressable> : null}
          </View>
          <Text style={[sheetStyles.label, { color: tokens.muted }]}>Cảnh báo</Text>
          <View style={sheetStyles.chips}>
            {(["expiry", "low"] as const).map((key) => (
              <FilterChip key={key} label={ALERT_LABEL[key]} selected={alertFilter.includes(key)} onPress={() => onToggleAlert(key)} />
            ))}
          </View>
          <Text style={[sheetStyles.label, { color: tokens.muted }]}>Vị trí kho</Text>
          <Pressable onPress={() => setOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={[sheetStyles.dropdown, { borderColor: open ? tokens.primary : tokens.border, backgroundColor: tokens.surface }]}>
            <Text style={[sheetStyles.dropdownText, { color: selectedIds.length === 0 ? tokens.muted : tokens.text }]} numberOfLines={1}>{summary}</Text>
            {open ? <ChevronUp size={18} color={tokens.muted} /> : <ChevronDown size={18} color={tokens.muted} />}
          </Pressable>
          {open ? (
            <View style={[sheetStyles.options, { borderColor: tokens.border, backgroundColor: tokens.surface }]}>
              <ScrollView style={sheetStyles.optionsScroll} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                {locations.map((location, index) => {
                  const checked = selectedIds.includes(location.id);
                  return (
                    <Pressable
                      key={location.id} onPress={() => onToggleLocation(location.id)} accessibilityRole="checkbox" accessibilityState={{ checked }}
                      style={[sheetStyles.option, index > 0 && { borderTopWidth: 1, borderTopColor: tokens.border }]}
                    >
                      <View style={[sheetStyles.checkbox, { borderColor: checked ? tokens.primary : tokens.inputBorder, backgroundColor: checked ? tokens.primary : "transparent" }]}>
                        {checked ? <Check size={14} color={tokens.buttonText} strokeWidth={3} /> : null}
                      </View>
                      <Text style={[sheetStyles.optionText, { color: tokens.text }]} numberOfLines={1}>{location.label}{location.active ? "" : " (ngừng)"}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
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
  searchWrap: { paddingTop: 4, paddingBottom: 4 },
  list: { paddingHorizontal: 20, paddingBottom: 140 },
  codeRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 2 },
  tag: { fontSize: 10, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
  item: { paddingVertical: 12, borderBottomWidth: 1 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  detailBox: { marginTop: 10, marginLeft: 4, paddingLeft: 12, borderLeftWidth: 3, gap: 10 },
  detailLoader: { paddingVertical: 8, alignSelf: "flex-start" },
  detailRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  detailTitle: { fontSize: 13, fontWeight: "700" },
  detailText: { fontSize: 12, marginTop: 2 },
  detailQty: { fontSize: 15, fontWeight: "800" },
  cardPressed: { opacity: 0.85 },
  nameWrap: { flex: 1 }, name: { fontSize: 14, fontWeight: "700" }, code: { fontSize: 12 },
  qtyBox: { alignItems: "flex-end" },
  qty: { fontSize: 18, fontWeight: "800" }, unit: { fontSize: 11, marginTop: 1 },
  tabularNums: { fontVariant: ["tabular-nums"] },
  error: { borderRadius: 8, padding: 10, marginTop: 8, gap: 6 }, errorText: {}, retry: { fontWeight: "700" },
  activeFilter: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 20, paddingTop: 10 },
  activeChip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  activeChipText: { fontSize: 13, fontWeight: "600" },
  empty: { textAlign: "center", paddingVertical: 40 }, loader: { paddingVertical: 40 }, footer: { paddingVertical: 14 },
});

const sheetStyles = StyleSheet.create({
  container: { flex: 1, justifyContent: "flex-end" },
  backdropFill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.4)" },
  filterSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 14 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  apply: { marginTop: 8, borderRadius: 14, paddingVertical: 15, alignItems: "center" },
  applyText: { fontSize: 15, fontWeight: "700" },
  label: { fontSize: 12, fontWeight: "700" },
  dropdown: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14 },
  dropdownText: { flex: 1, fontSize: 15 },
  options: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  optionsScroll: { maxHeight: 220 },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  optionText: { flex: 1, fontSize: 15 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  title: { fontSize: 18, fontWeight: "800" },
});
