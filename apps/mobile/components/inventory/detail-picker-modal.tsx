import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ApiRequestError } from "../../lib/api";
import { useTheme } from "../../lib/theme";
import { getStockOptions, type StockOption } from "../../lib/inventory-documents-api";

export function DetailPickerModal({ visible, allowZeroQty, onConfirm, onClose }: {
  visible: boolean;
  allowZeroQty: boolean;
  onConfirm: (selected: StockOption[]) => void;
  onClose: () => void;
}) {
  const { tokens } = useTheme();
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<StockOption[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const selectedRef = useRef<Map<string, StockOption>>(new Map());
  const [, forceUpdate] = useState(0);

  useEffect(() => {
    if (!visible) return;
    selectedRef.current = new Map();
    forceUpdate((v) => v + 1);
    setSearch("");
    void load(1, true, "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  async function load(targetPage: number, replace: boolean, query: string) {
    if (replace) setLoading(true); else setLoadingMore(true);
    setError("");
    try {
      const result = await getStockOptions({ search: query, page: targetPage, pageSize: 30 });
      const filtered = allowZeroQty ? result.items : result.items.filter((row) => row.qtyOnHand > 0);
      setItems((previous) => (replace ? filtered : [...previous, ...filtered]));
      setPage(result.page); setTotalPages(result.totalPages);
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải danh sách tồn kho.");
    } finally {
      setLoading(false); setLoadingMore(false);
    }
  }

  function submitSearch() { void load(1, true, search.trim()); }
  function loadMore() { if (!loading && !loadingMore && page < totalPages) void load(page + 1, false, search.trim()); }
  function toggle(item: StockOption) {
    const map = selectedRef.current;
    if (map.has(item.id)) map.delete(item.id); else map.set(item.id, item);
    forceUpdate((v) => v + 1);
  }
  function confirm() {
    onConfirm(Array.from(selectedRef.current.values()));
    onClose();
  }

  const selectedCount = selectedRef.current.size;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: tokens.text }]}>Chọn tồn kho</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng"><Ionicons name="close" size={24} color={tokens.muted} /></Pressable>
        </View>
        <View style={styles.searchRow}>
          <TextInput
            value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} placeholder="Tên thuốc, số lô, mã vị trí" placeholderTextColor={tokens.muted}
            style={[styles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />
          <Pressable onPress={submitSearch} style={({ pressed }) => [styles.searchButton, { backgroundColor: tokens.primary }, pressed && styles.pressed]}>
            <Text style={[styles.searchButtonText, { color: tokens.buttonText }]}>Tìm</Text>
          </Pressable>
        </View>
        {error ? <Text style={[styles.error, { color: tokens.danger }]}>{error}</Text> : null}
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            loading ? <ActivityIndicator color={tokens.primary} style={styles.loader} />
            : <Text style={[styles.empty, { color: tokens.muted }]}>Không có dữ liệu.</Text>
          }
          renderItem={({ item }) => {
            const checked = selectedRef.current.has(item.id);
            return (
              <Pressable
                onPress={() => toggle(item)}
                style={[styles.row, { borderColor: tokens.border }, checked && { backgroundColor: `${tokens.primary}0D` }]}
              >
                <Ionicons name={checked ? "checkbox" : "square-outline"} size={22} color={checked ? tokens.primary : tokens.muted} />
                <View style={styles.rowBody}>
                  <Text style={[styles.rowTitle, { color: tokens.text }]}>{item.medicine.name}</Text>
                  <Text style={[styles.rowDetail, styles.tabularNums, { color: tokens.muted }]}>
                    Lô {item.lot.lotNumber} · {item.location.code} · Tồn {item.qtyOnHand.toLocaleString("vi-VN")} {item.medicine.unitBase}
                  </Text>
                </View>
              </Pressable>
            );
          }}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={tokens.primary} style={styles.loader} /> : null}
        />
        <View style={[styles.footer, { borderColor: tokens.border }]}>
          <Text style={[styles.footerText, { color: tokens.text }]}>Đã chọn {selectedCount} dòng</Text>
          <Pressable
            disabled={selectedCount === 0}
            onPress={confirm}
            style={({ pressed }) => [styles.confirmButton, { backgroundColor: tokens.primary }, selectedCount === 0 && styles.disabled, pressed && selectedCount > 0 && styles.pressed]}
          >
            <Text style={[styles.confirmButtonText, { color: tokens.buttonText }]}>OK, thêm {selectedCount} dòng</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { fontSize: 18, fontWeight: "700" },
  searchRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, marginBottom: 8 },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  searchButton: { minWidth: 58, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  searchButtonText: { fontWeight: "700" },
  error: { paddingHorizontal: 16, marginBottom: 8 },
  list: { paddingHorizontal: 16, paddingBottom: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 10, borderBottomWidth: 1 },
  rowBody: { flex: 1 },
  rowTitle: { fontSize: 14, fontWeight: "700" },
  rowDetail: { fontSize: 12, marginTop: 2 },
  tabularNums: { fontVariant: ["tabular-nums"] },
  loader: { paddingVertical: 24 },
  empty: { textAlign: "center", paddingVertical: 40 },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, borderTopWidth: 1 },
  footerText: { fontSize: 13, fontWeight: "600" },
  confirmButton: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16 },
  confirmButtonText: { fontWeight: "700" },
  disabled: { opacity: 0.5 },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
});
