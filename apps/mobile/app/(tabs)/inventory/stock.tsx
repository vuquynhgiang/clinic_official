import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiRequestError, mobileFetch } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";

type StockItem = { id: string; medicineId: string; qtyOnHand: number; medicine: { barcode: string | null; name: string; unitBase: string; active: boolean } };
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
  const [detailMedicine, setDetailMedicine] = useState<StockItem | null>(null);

  const load = useCallback(async (targetPage: number, replace: boolean, query = submittedSearch) => {
    if (replace) setLoading(true); else setLoadingMore(true);
    setError("");
    try {
      const params = new URLSearchParams({ view: "product", page: String(targetPage), pageSize: "20" });
      if (query.trim()) params.set("search", query.trim());
      const result = await mobileFetch<StockResponse>(`/api/inventory/stock?${params}`);
      setItems((old) => (replace ? result.items : [...old, ...result.items]));
      setPage(result.page); setTotalPages(result.totalPages); setTotal(result.total);
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải tồn kho.");
    } finally {
      setLoading(false); setLoadingMore(false); setRefreshing(false);
    }
  }, [submittedSearch]);

  useEffect(() => { void load(1, true); }, [load]);
  function submitSearch() { setSubmittedSearch(search.trim()); setPage(1); }
  function loadMore() { if (!loading && !loadingMore && page < totalPages) void load(page + 1, false); }

  // edges=bottom: màn hình này nằm trong Stack (inventory/_layout.tsx) đã có header riêng
  // xử lý safe-area-top; thêm top ở đây gây khoảng trống kép phía trên.
  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(1, true); }} tintColor={tokens.primary} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={[styles.badge, { color: tokens.primary, backgroundColor: `${tokens.primary}1A` }]}>{total} thuốc</Text>
            </View>
            <View style={styles.searchRow}>
              <TextInput
                value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} placeholder="Tìm theo tên thuốc" placeholderTextColor={tokens.muted}
                style={[styles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
              />
              <Pressable onPress={submitSearch} style={({ pressed }) => [styles.button, { backgroundColor: tokens.primary }, pressed && styles.pressed]}><Text style={[styles.buttonText, { color: tokens.buttonText }]}>Tìm</Text></Pressable>
            </View>
            {error.trim() ? (
              <View style={[styles.error, { backgroundColor: tokens.dangerSurface }]}>
                <Text style={[styles.errorText, { color: tokens.danger }]}>{error}</Text>
                <Pressable onPress={() => void load(1, true)}><Text style={[styles.retry, { color: tokens.danger }]}>Thử lại</Text></Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
          : !error.trim() ? <Text style={[styles.empty, { color: tokens.muted }]}>Không có dữ liệu tồn kho.</Text>
          : null
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setDetailMedicine(item)}
            style={({ pressed }) => [styles.card, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }, pressed && styles.cardPressed]}
          >
            <View style={styles.row}>
              <View style={styles.nameWrap}>
                <Text style={[styles.name, { color: tokens.text }]}>{item.medicine.name}</Text>
                <Text style={[styles.code, { color: tokens.muted }]}>{item.medicine.barcode || "Chưa có mã thuốc"}</Text>
              </View>
              <Text style={[styles.qty, styles.tabularNums, { color: tokens.text }]}>{item.qtyOnHand.toLocaleString("vi-VN")}</Text>
            </View>
            <Text style={[styles.unit, { color: tokens.muted }]}>Đơn vị cơ sở: {item.medicine.unitBase}{!item.medicine.active ? " · Thuốc ngừng dùng" : ""}</Text>
          </Pressable>
        )}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={tokens.primary} style={styles.footer} /> : null}
      />
      <StockLocationSheet medicine={detailMedicine} onClose={() => setDetailMedicine(null)} />
    </SafeAreaView>
  );
}

function StockLocationSheet({ medicine, onClose }: { medicine: StockItem | null; onClose: () => void }) {
  const { tokens } = useTheme();
  const [items, setItems] = useState<LocationStockItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!medicine) return;
    let cancelled = false;
    setLoading(true); setError(""); setItems([]);
    mobileFetch<LocationStockResponse>(`/api/inventory/stock?view=location&medicineId=${medicine.medicineId}&page=1&pageSize=50`)
      .then((result) => { if (cancelled) return; setItems(result.items); setTotal(result.total); })
      .catch((cause) => { if (cancelled) return; setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải tồn theo vị trí."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [medicine]);

  return (
    <Modal visible={medicine !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={sheetStyles.backdrop} onPress={onClose} />
      <View style={[sheetStyles.sheet, { backgroundColor: tokens.background }]}>
        <View style={sheetStyles.handle} />
        <View style={sheetStyles.header}>
          <View style={sheetStyles.flex1}>
            <Text style={[sheetStyles.title, { color: tokens.text }]} numberOfLines={1}>{medicine?.medicine.name}</Text>
            <Text style={[sheetStyles.subtitle, { color: tokens.muted }]}>{medicine?.medicine.barcode || "Chưa có mã thuốc"} · Tổng {medicine?.qtyOnHand.toLocaleString("vi-VN")} {medicine?.medicine.unitBase}</Text>
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng"><Text style={[sheetStyles.close, { color: tokens.muted }]}>Đóng</Text></Pressable>
        </View>
        {loading ? <ActivityIndicator color={tokens.primary} style={sheetStyles.loader} /> : null}
        {error ? <Text style={[sheetStyles.error, { color: tokens.danger }]}>{error}</Text> : null}
        {!loading && !error && items.length === 0 ? <Text style={[sheetStyles.empty, { color: tokens.muted }]}>Chưa có tồn tại vị trí nào.</Text> : null}
        <FlatList
          data={items}
          keyExtractor={(row) => row.id}
          style={sheetStyles.list}
          renderItem={({ item }) => (
            <View style={[sheetStyles.row, { borderColor: tokens.border }]}>
              <View style={sheetStyles.flex1}>
                <Text style={[sheetStyles.locationCode, { color: tokens.text }]}>{item.location.code} · {item.location.warehouse}</Text>
                <Text style={[sheetStyles.detail, { color: tokens.muted }]}>Lô {item.lot.lotNumber} · HSD {formatExpiry(item.lot.expiredDate)}</Text>
              </View>
              <Text style={[sheetStyles.qty, styles.tabularNums, { color: tokens.text }]}>{item.qtyOnHand.toLocaleString("vi-VN")}</Text>
            </View>
          )}
          ListFooterComponent={total > items.length ? <Text style={[sheetStyles.detail, { color: tokens.muted, textAlign: "center", marginTop: 8 }]}>Và {total - items.length} vị trí khác</Text> : null}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, list: { padding: 16, paddingTop: 28, paddingBottom: 32 }, header: { gap: 6, marginBottom: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 }, title: { fontSize: 24, fontWeight: "700" },
  badge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: "700", overflow: "hidden" },
  searchRow: { flexDirection: "row", gap: 8, marginTop: 8 },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  button: { minWidth: 58, alignItems: "center", justifyContent: "center", borderRadius: 10 }, buttonText: { fontWeight: "700" },
  card: { borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 1 },
  cardPressed: { transform: [{ scale: 0.99 }], opacity: 0.85 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  nameWrap: { flex: 1 }, name: { fontSize: 16, fontWeight: "700" }, code: { fontSize: 12, marginTop: 3 },
  qty: { fontSize: 18, fontWeight: "700" }, unit: { fontSize: 13, marginTop: 10 },
  tabularNums: { fontVariant: ["tabular-nums"] },
  error: { borderRadius: 8, padding: 10, marginTop: 8, gap: 6 }, errorText: {}, retry: { fontWeight: "700" },
  empty: { textAlign: "center", paddingVertical: 40 }, loader: { paddingVertical: 40 }, footer: { paddingVertical: 14 },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
});

const sheetStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "75%", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16 },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: "#0002", marginBottom: 12 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 12 },
  flex1: { flex: 1 }, title: { fontSize: 17, fontWeight: "700" }, subtitle: { fontSize: 12, marginTop: 3 }, close: { fontWeight: "600" },
  loader: { paddingVertical: 24 }, error: { paddingVertical: 12 }, empty: { paddingVertical: 24, textAlign: "center" },
  list: { flexGrow: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1 },
  locationCode: { fontSize: 14, fontWeight: "700" }, detail: { fontSize: 12, marginTop: 2 }, qty: { fontSize: 16, fontWeight: "700" },
});
