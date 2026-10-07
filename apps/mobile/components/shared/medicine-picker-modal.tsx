import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ApiRequestError } from "../../lib/api";
import { useTheme } from "../../lib/theme";
import { createMedicine, listMedicines, type MedicineRecord } from "../../lib/medicines-api";

export function MedicinePickerModal({ visible, onConfirm, onClose }: { visible: boolean; onConfirm: (selected: MedicineRecord[]) => void; onClose: () => void }) {
  const { tokens } = useTheme();
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<MedicineRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const selectedRef = useRef<Map<string, MedicineRecord>>(new Map());
  const [, forceUpdate] = useState(0);

  const [quickCreateVisible, setQuickCreateVisible] = useState(false);
  const [quickBarcode, setQuickBarcode] = useState("");
  const [quickName, setQuickName] = useState("");
  const [quickPurchasePrice, setQuickPurchasePrice] = useState("");
  const [quickSalePrice, setQuickSalePrice] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const runSearch = useCallback(async (query: string) => {
    setLoading(true);
    try {
      const result = await listMedicines({ search: query, active: "active", pageSize: 30 });
      setItems(result.items);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    setSearch("");
    selectedRef.current = new Map();
    forceUpdate((v) => v + 1);
    setQuickCreateVisible(false); setQuickBarcode(""); setQuickName(""); setQuickPurchasePrice(""); setQuickSalePrice(""); setCreateError("");
    void runSearch("");
  }, [visible, runSearch]);

  function toggle(item: MedicineRecord) {
    const map = selectedRef.current;
    if (map.has(item.id)) map.delete(item.id); else map.set(item.id, item);
    forceUpdate((v) => v + 1);
  }

  function confirm() {
    onConfirm(Array.from(selectedRef.current.values()));
    onClose();
  }

  function openQuickCreate() {
    setQuickName(search.trim());
    setCreateError("");
    setQuickCreateVisible(true);
  }

  async function handleQuickCreate() {
    setCreateError("");
    if (!quickName.trim()) { setCreateError("Nhập tên thuốc."); return; }
    setCreating(true);
    try {
      const result = await createMedicine({
        barcode: quickBarcode.trim() ? quickBarcode.trim() : null,
        name: quickName.trim(),
        medicineType: "Thuốc uống",
        unitBase: "Hộp",
        description: null,
        price: Number(quickSalePrice) || 0,
        purchasePrice: Number(quickPurchasePrice) || 0,
        conversionUnit: 1,
        reorderThreshold: 0,
      });
      selectedRef.current.set(result.item.id, result.item);
      setItems((previous) => [result.item, ...previous]);
      setQuickBarcode(""); setQuickName(""); setQuickPurchasePrice(""); setQuickSalePrice("");
      setQuickCreateVisible(false);
      forceUpdate((v) => v + 1);
    } catch (cause) {
      setCreateError(cause instanceof ApiRequestError ? cause.message : "Không thể tạo thuốc mới.");
    } finally {
      setCreating(false);
    }
  }

  const selectedCount = selectedRef.current.size;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: tokens.text }]}>Chọn thuốc</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng"><Ionicons name="close" size={24} color={tokens.muted} /></Pressable>
        </View>
        <View style={styles.searchRow}>
          <TextInput
            value={search} onChangeText={setSearch} onSubmitEditing={() => void runSearch(search.trim())} placeholder="Tên hoặc mã thuốc" placeholderTextColor={tokens.muted}
            style={[styles.input, { flex: 1, backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />
        </View>
        {!quickCreateVisible ? (
          <Pressable onPress={openQuickCreate} style={styles.quickCreateToggle} accessibilityRole="button" accessibilityLabel="Tạo thuốc mới">
            <Ionicons name="add-circle-outline" size={18} color={tokens.primary} />
            <Text style={{ color: tokens.primary, fontWeight: "700", fontSize: 13 }}>Chưa có trong danh mục? Tạo thuốc mới</Text>
          </Pressable>
        ) : (
          <View style={[styles.quickCreatePanel, { borderColor: tokens.border }]}>
            <View style={styles.lineTop}>
              <Text style={[styles.lineTitle, { color: tokens.text }]}>Tạo thuốc mới</Text>
              <Pressable onPress={() => setQuickCreateVisible(false)} accessibilityRole="button" accessibilityLabel="Đóng tạo thuốc mới"><Ionicons name="close" size={18} color={tokens.muted} /></Pressable>
            </View>
            {createError ? <Text style={{ color: tokens.danger, fontSize: 12, marginBottom: 6 }}>{createError}</Text> : null}
            <Text style={[styles.miniLabel, { color: tokens.muted }]}>Mã vạch</Text>
            <TextInput value={quickBarcode} onChangeText={setQuickBarcode} style={[styles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]} />
            <Text style={[styles.miniLabel, { color: tokens.muted, marginTop: 8 }]}>Tên thuốc <Text style={{ color: tokens.danger }}>*</Text></Text>
            <TextInput value={quickName} onChangeText={setQuickName} style={[styles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]} />
            <View style={styles.lineFieldRow}>
              <View style={styles.flex1}>
                <Text style={[styles.miniLabel, { color: tokens.muted, marginTop: 8 }]}>Giá mua</Text>
                <TextInput value={quickPurchasePrice} onChangeText={setQuickPurchasePrice} keyboardType="numeric" style={[styles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]} />
              </View>
              <View style={styles.flex1}>
                <Text style={[styles.miniLabel, { color: tokens.muted, marginTop: 8 }]}>Giá bán</Text>
                <TextInput value={quickSalePrice} onChangeText={setQuickSalePrice} keyboardType="numeric" style={[styles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]} />
              </View>
            </View>
            <Pressable
              disabled={creating} onPress={() => void handleQuickCreate()}
              style={({ pressed }) => [styles.confirmButton, { backgroundColor: tokens.primary, marginTop: 10 }, creating && styles.disabled, pressed && !creating && styles.pressed]}
            >
              {creating ? <ActivityIndicator color={tokens.buttonText} /> : <Text style={[styles.saveButtonText, { color: tokens.buttonText, fontSize: 14 }]}>Tạo & thêm vào phiếu</Text>}
            </Pressable>
          </View>
        )}
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.pickerList}
          ListEmptyComponent={loading ? <ActivityIndicator color={tokens.primary} style={{ paddingVertical: 24 }} /> : <Text style={{ color: tokens.muted, textAlign: "center", paddingVertical: 24 }}>Không có thuốc phù hợp.</Text>}
          renderItem={({ item }) => {
            const checked = selectedRef.current.has(item.id);
            return (
              <Pressable
                onPress={() => toggle(item)}
                style={[styles.pickerRow, { borderColor: tokens.border, flexDirection: "row", alignItems: "center", gap: 10 }, checked && { backgroundColor: `${tokens.primary}0D` }]}
              >
                <Ionicons name={checked ? "checkbox" : "square-outline"} size={22} color={checked ? tokens.primary : tokens.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.lineTitle, { color: tokens.text }]}>{item.name}</Text>
                  <Text style={[styles.miniLabel, { color: tokens.muted }]}>{item.barcode || "Chưa có mã thuốc"} · {item.unitBase}</Text>
                </View>
              </Pressable>
            );
          }}
        />
        <View style={[styles.pickerFooter, { borderColor: tokens.border }]}>
          <Text style={[styles.status, { color: tokens.text }]}>Đã chọn {selectedCount} thuốc</Text>
          <Pressable
            disabled={selectedCount === 0} onPress={confirm}
            style={({ pressed }) => [styles.confirmButton, { backgroundColor: tokens.primary, marginTop: 0, paddingHorizontal: 16, paddingVertical: 10 }, selectedCount === 0 && styles.disabled, pressed && selectedCount > 0 && styles.pressed]}
          >
            <Text style={[styles.saveButtonText, { color: tokens.buttonText, fontSize: 14 }]}>OK, thêm {selectedCount} thuốc</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { fontSize: 18, fontWeight: "700", flex: 1 },
  status: { fontSize: 13, marginBottom: 8 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  lineTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  lineFieldRow: { flexDirection: "row", gap: 8 },
  flex1: { flex: 1 },
  lineTitle: { fontSize: 14, fontWeight: "700" },
  miniLabel: { fontSize: 11, marginBottom: 3 },
  miniInput: { minHeight: 38, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, fontSize: 13 },
  confirmButton: { marginTop: 12, borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  saveButtonText: { fontSize: 16, fontWeight: "700" },
  disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  searchRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, marginBottom: 8 },
  quickCreateToggle: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, marginBottom: 8 },
  quickCreatePanel: { borderWidth: 1, borderRadius: 10, padding: 12, marginHorizontal: 16, marginBottom: 8 },
  pickerList: { paddingHorizontal: 16, paddingBottom: 16 },
  pickerRow: { paddingVertical: 10, paddingHorizontal: 8, borderRadius: 10, borderBottomWidth: 1 },
  pickerFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, borderTopWidth: 1 },
});
