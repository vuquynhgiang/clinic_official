import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { createMedicine, listMedicines, type MedicineRecord } from "../../../lib/medicines-api";
import { DateField, formatDateOnlyDisplay } from "../../../components/inventory/date-field";
import {
  closeReceipt,
  createReceipt,
  generateIdempotencyKey,
  getLocations,
  listReceipts,
  updateReceipt,
  type NestedLocation,
  type ReceiptLineInput,
  type ReceiptRecord,
} from "../../../lib/inventory-documents-api";

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function defaultLotNumber(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}${month}${year.slice(2)}`;
}

function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

function formatVnd(value: number) {
  return `${value.toLocaleString("vi-VN")} đ`;
}

const STATUS_LABEL: Record<string, string> = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CLOSED: "Đã đóng" };

// API danh mục thuốc trả unitBase tiếng Việt ("Hộp"/"Cái"), nhưng nested medicine trong phiếu nhập kho trả enum Prisma gốc ("BOX"/"PIECE") — chuẩn hóa về cùng 1 nhãn hiển thị.
const UNIT_BASE_LABEL: Record<string, string> = { BOX: "Hộp", PIECE: "Cái", "Hộp": "Hộp", "Cái": "Cái" };
function unitBaseLabel(value: string) {
  return UNIT_BASE_LABEL[value] ?? value;
}

type DraftLine = ReceiptLineInput & { key: string; medicineName: string; medicineBarcode: string | null; unitBase: string };

export default function ReceiptsScreen() {
  const { tokens } = useTheme();
  const [items, setItems] = useState<ReceiptRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [formVisible, setFormVisible] = useState(false);
  const [editingReceipt, setEditingReceipt] = useState<ReceiptRecord | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const result = await listReceipts();
      setItems(result.items);
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải danh sách phiếu nhập kho.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  function openCreate() { setEditingReceipt(null); setFormVisible(true); }
  function openEdit(item: ReceiptRecord) { setEditingReceipt(item); setFormVisible(true); }
  function closeForm() { setFormVisible(false); }
  function handleSaved(item: ReceiptRecord) {
    setItems((previous) => {
      const index = previous.findIndex((receipt) => receipt.id === item.id);
      if (index === -1) return [item, ...previous];
      const next = [...previous];
      next[index] = item;
      return next;
    });
  }

  // edges=bottom: màn hình này nằm trong Stack (inventory/_layout.tsx) đã có header riêng
  // xử lý safe-area-top; thêm top ở đây gây khoảng trống kép phía trên.
  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={tokens.primary} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={[styles.badge, { color: tokens.primary, backgroundColor: `${tokens.primary}1A` }]}>{items.length} phiếu</Text>
              <View style={styles.spacer} />
              <Pressable onPress={openCreate} accessibilityRole="button" accessibilityLabel="Thêm phiếu Nhập kho">
                <Ionicons name="add-circle-outline" size={30} color={tokens.primary} />
              </Pressable>
            </View>
            {error ? (
              <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface }]}>
                <Text style={[styles.errorText, { color: tokens.danger }]}>{error}</Text>
                <Pressable onPress={() => void load()}><Text style={[styles.retry, { color: tokens.danger }]}>Thử lại</Text></Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
          : !error ? <Text style={[styles.empty, { color: tokens.muted }]}>Chưa có phiếu nhập kho nào.</Text>
          : null
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => openEdit(item)}
            style={({ pressed }) => [styles.card, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }, pressed && styles.cardPressed]}
          >
            <View style={styles.cardTop}>
              <Text style={[styles.code, { color: tokens.code }]}>{item.receiptCode || "Đang tạo mã..."}</Text>
              <Text style={[styles.status, item.status === "CONFIRMED" ? { color: tokens.success, backgroundColor: tokens.successSurface } : item.status === "CLOSED" ? { color: tokens.danger, backgroundColor: tokens.dangerSurface } : { color: tokens.primary, backgroundColor: `${tokens.primary}1A` }]}>
                {STATUS_LABEL[item.status] ?? item.status}
              </Text>
            </View>
            <Text style={[styles.detail, { color: tokens.muted }]}>{formatDateOnly(item.receiptDate)} · {item.lines.length} dòng</Text>
          </Pressable>
        )}
      />
      <ReceiptFormModal visible={formVisible} initial={editingReceipt} onClose={closeForm} onSaved={handleSaved} />
    </SafeAreaView>
  );
}

function ReceiptFormModal({ visible, initial, onClose, onSaved }: {
  visible: boolean;
  initial: ReceiptRecord | null;
  onClose: () => void;
  onSaved: (item: ReceiptRecord) => void;
}) {
  const { tokens } = useTheme();
  const [receiptDate, setReceiptDate] = useState(todayDateOnly());
  const [locationId, setLocationId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [locations, setLocations] = useState<NestedLocation[]>([]);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const createKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    getLocations().then((result) => setLocations(result.items.filter((loc) => loc.active))).catch(() => {});
    if (initial) {
      setReceiptDate(initial.receiptDate.slice(0, 10));
      setLocationId(initial.locationId);
      setNotes(initial.notes ?? "");
      setLines(initial.lines.map((line) => ({
        key: line.id, medicineId: line.medicineId, lotNumber: line.lotNumber, expiredDate: line.expiredDate.slice(0, 10),
        quantity: line.quantity, purchasePrice: line.purchasePrice, salePrice: line.salePrice,
        medicineName: line.medicine?.name ?? "", medicineBarcode: null, unitBase: line.medicine?.unitBase ?? "",
      })));
    } else {
      setReceiptDate(todayDateOnly()); setLocationId(null); setNotes(""); setLines([]);
      createKeyRef.current = null;
    }
    setError(""); setSaving(false); setPickerVisible(false);
  }, [visible, initial]);

  const isDraft = !initial || initial.status === "DRAFT";
  const canEdit = isDraft;
  const currentLocation = locations.find((loc) => loc.id === locationId);

  function addMedicines(medicines: MedicineRecord[]) {
    setLines((previous) => {
      const existingIds = new Set(previous.map((line) => line.medicineId));
      const additions: DraftLine[] = medicines
        .filter((medicine) => !existingIds.has(medicine.id))
        .map((medicine) => ({
          key: `${medicine.id}-${Date.now()}`, medicineId: medicine.id, medicineName: medicine.name,
          medicineBarcode: medicine.barcode, unitBase: medicine.unitBase,
          lotNumber: defaultLotNumber(receiptDate), expiredDate: "", quantity: 1, purchasePrice: medicine.purchasePrice, salePrice: medicine.price,
        }));
      return [...previous, ...additions];
    });
  }

  function updateLine(index: number, patch: Partial<DraftLine>) {
    setLines((previous) => previous.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  function removeLine(index: number) {
    setLines((previous) => previous.filter((_, i) => i !== index));
  }

  function fillDown(field: "expiredDate" | "lotNumber") {
    setLines((previous) => {
      if (previous.length < 2) return previous;
      const value = previous[0][field];
      return previous.map((line, i) => (i === 0 ? line : { ...line, [field]: value }));
    });
  }

  async function handleSave() {
    setError("");
    if (!locationId) { setError("Chọn vị trí nhận hàng."); return; }
    if (lines.length === 0) { setError("Cần ít nhất một dòng thuốc."); return; }
    for (const line of lines) {
      if (!DATE_ONLY_PATTERN.test(line.expiredDate)) { setError(`Chọn hạn dùng cho "${line.medicineName}".`); return; }
      if (!line.quantity || line.quantity < 1) { setError(`Số lượng của "${line.medicineName}" phải lớn hơn 0.`); return; }
      if (line.salePrice < line.purchasePrice) { setError(`Giá bán của "${line.medicineName}" không được thấp hơn giá mua.`); return; }
    }
    const input = {
      receiptDate, locationId, notes: notes.trim() ? notes.trim() : null,
      lines: lines.map((line) => ({ medicineId: line.medicineId, lotNumber: line.lotNumber, expiredDate: line.expiredDate, quantity: line.quantity, purchasePrice: line.purchasePrice, salePrice: line.salePrice })),
    };
    setSaving(true);
    try {
      if (initial) {
        const result = await updateReceipt(initial.id, input);
        onSaved(result.item);
      } else {
        if (!createKeyRef.current) createKeyRef.current = generateIdempotencyKey();
        const result = await createReceipt(input, createKeyRef.current);
        onSaved(result.item);
        createKeyRef.current = null;
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể lưu phiếu nhập kho.");
    } finally {
      setSaving(false);
    }
  }

  async function handleFinalize(action: "CONFIRM" | "CLOSE") {
    if (!initial) return;
    setSaving(true); setError("");
    try {
      const result = await closeReceipt(initial.id, action);
      onSaved({ ...initial, status: result.status });
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể xử lý phiếu nhập kho.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[formStyles.safe, { backgroundColor: tokens.background }]}>
        <View style={formStyles.header}>
          <Text style={[formStyles.title, { color: tokens.text }]}>{initial ? `Phiếu Nhập kho${initial.receiptCode ? ` · ${initial.receiptCode}` : ""}` : "Tạo phiếu Nhập kho"}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng"><Ionicons name="close" size={24} color={tokens.muted} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={formStyles.body} keyboardShouldPersistTaps="handled">
          {error ? <View style={[formStyles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}
          {initial ? <Text style={[formStyles.status, { color: tokens.muted }]}>Trạng thái: {STATUS_LABEL[initial.status] ?? initial.status}</Text> : null}

          {canEdit ? (
            <>
              <Text style={[formStyles.label, { color: tokens.text }]}>Vị trí nhận hàng <Text style={{ color: tokens.danger }}>*</Text></Text>
              <View style={formStyles.optionRow}>
                {locations.map((loc) => (
                  <Pressable
                    key={loc.id} onPress={() => setLocationId(loc.id)}
                    style={[formStyles.option, { borderColor: tokens.inputBorder }, locationId === loc.id && { backgroundColor: tokens.primary, borderColor: tokens.primary }]}
                  >
                    <Text style={[formStyles.optionText, { color: locationId === loc.id ? tokens.buttonText : tokens.text }]}>{loc.code}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={[formStyles.label, { color: tokens.text }]}>Ghi chú</Text>
              <TextInput
                value={notes} onChangeText={setNotes} maxLength={2000} multiline
                style={[formStyles.input, formStyles.textArea, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
              />
            </>
          ) : (
            <View style={[formStyles.viewSection, { borderColor: tokens.border }]}>
              <View style={formStyles.viewRow}><Text style={[formStyles.viewLabel, { color: tokens.muted }]}>Vị trí nhận hàng</Text><Text style={[formStyles.viewValue, { color: tokens.text }]}>{currentLocation?.code ?? "—"}</Text></View>
              <View style={formStyles.viewRow}><Text style={[formStyles.viewLabel, { color: tokens.muted }]}>Ngày nhập</Text><Text style={[formStyles.viewValue, { color: tokens.text }]}>{formatDateOnly(receiptDate)}</Text></View>
              {notes ? <View style={formStyles.viewRow}><Text style={[formStyles.viewLabel, { color: tokens.muted }]}>Ghi chú</Text><Text style={[formStyles.viewValue, { color: tokens.text, flex: 1, textAlign: "right" }]}>{notes}</Text></View> : null}
            </View>
          )}

          <View style={formStyles.linesHeader}>
            <Text style={[formStyles.label, { color: tokens.text }]}>Chi tiết ({lines.length})</Text>
            {canEdit ? (
              <Pressable onPress={() => setPickerVisible(true)} accessibilityRole="button" accessibilityLabel="Thêm thuốc">
                <Ionicons name="add-circle-outline" size={24} color={tokens.primary} />
              </Pressable>
            ) : null}
          </View>
          {lines.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator style={formStyles.tableScroll}>
              <View>
                <View style={[formStyles.tableRow, formStyles.tableHeaderRow, { borderColor: tokens.border }]}>
                  <Text style={[formStyles.tableHeaderCell, formStyles.cellName, { color: tokens.muted }]}>Thuốc</Text>
                  <Text style={[formStyles.tableHeaderCell, formStyles.cellQty, { color: tokens.muted }]}>SL</Text>
                  <Text style={[formStyles.tableHeaderCell, formStyles.cellUnit, { color: tokens.muted }]}>ĐVT</Text>
                  <View style={formStyles.cellDate}>
                    <Text style={[formStyles.tableHeaderCell, { color: tokens.muted }]}>Hạn dùng</Text>
                    {canEdit && lines.length > 1 ? (
                      <Pressable onPress={() => fillDown("expiredDate")} accessibilityRole="button" accessibilityLabel="Áp dụng hạn dùng dòng đầu cho tất cả">
                        <Ionicons name="arrow-down-circle-outline" size={14} color={tokens.primary} />
                      </Pressable>
                    ) : null}
                  </View>
                  <View style={formStyles.cellLot}>
                    <Text style={[formStyles.tableHeaderCell, { color: tokens.muted }]}>Số lô</Text>
                    {canEdit && lines.length > 1 ? (
                      <Pressable onPress={() => fillDown("lotNumber")} accessibilityRole="button" accessibilityLabel="Áp dụng số lô dòng đầu cho tất cả">
                        <Ionicons name="arrow-down-circle-outline" size={14} color={tokens.primary} />
                      </Pressable>
                    ) : null}
                  </View>
                  <Text style={[formStyles.tableHeaderCell, formStyles.cellPrice, { color: tokens.muted }]}>Giá mua</Text>
                  {canEdit ? <View style={formStyles.cellDelete} /> : null}
                </View>
                {lines.map((line, index) => (
                  <View key={line.key} style={[formStyles.tableRow, { borderColor: tokens.border }]}>
                    <View style={formStyles.cellName}>
                      <Text style={[formStyles.lineTitle, { color: tokens.text }]} numberOfLines={1}>{line.medicineName}</Text>
                      <Text style={[formStyles.cellSubtext, { color: tokens.muted }]} numberOfLines={1}>{line.medicineBarcode ?? "—"}</Text>
                    </View>
                    {canEdit ? (
                      <TextInput
                        value={String(line.quantity)} onChangeText={(value) => updateLine(index, { quantity: Number(value) || 0 })} keyboardType="numeric"
                        style={[formStyles.miniInput, formStyles.cellQty, { borderColor: tokens.inputBorder, color: tokens.text }]}
                      />
                    ) : (
                      <Text style={[formStyles.cellValue, formStyles.cellQty, { color: tokens.text }]}>{line.quantity}</Text>
                    )}
                    <Text style={[formStyles.cellValue, formStyles.cellUnit, { color: tokens.text }]}>{unitBaseLabel(line.unitBase)}</Text>
                    <View style={formStyles.cellDateData}>
                      {canEdit ? (
                        <DateField value={line.expiredDate} onChange={(value) => updateLine(index, { expiredDate: value })} />
                      ) : (
                        <Text style={[formStyles.cellValue, { color: tokens.text }]}>{formatDateOnlyDisplay(line.expiredDate) || "—"}</Text>
                      )}
                    </View>
                    {canEdit ? (
                      <TextInput
                        value={line.lotNumber} onChangeText={(value) => updateLine(index, { lotNumber: value })}
                        style={[formStyles.miniInput, formStyles.cellLot, { borderColor: tokens.inputBorder, color: tokens.text }]}
                      />
                    ) : (
                      <Text style={[formStyles.cellValue, formStyles.cellLot, { color: tokens.text }]}>{line.lotNumber}</Text>
                    )}
                    {canEdit ? (
                      <TextInput
                        value={String(line.purchasePrice)} onChangeText={(value) => updateLine(index, { purchasePrice: Number(value) || 0 })} keyboardType="numeric"
                        style={[formStyles.miniInput, formStyles.cellPrice, { borderColor: tokens.inputBorder, color: tokens.text }]}
                      />
                    ) : (
                      <Text style={[formStyles.cellValue, formStyles.cellPrice, { color: tokens.text }]}>{formatVnd(line.purchasePrice)}</Text>
                    )}
                    {canEdit ? (
                      <Pressable onPress={() => removeLine(index)} accessibilityRole="button" accessibilityLabel="Xóa dòng" style={formStyles.cellDelete}>
                        <Ionicons name="trash-outline" size={16} color={tokens.danger} />
                      </Pressable>
                    ) : null}
                  </View>
                ))}
              </View>
            </ScrollView>
          ) : null}

          {canEdit ? (
            <Pressable
              disabled={saving} onPress={() => void handleSave()}
              style={({ pressed }) => [formStyles.saveButton, { backgroundColor: tokens.primary }, saving && formStyles.disabled, pressed && !saving && formStyles.pressed]}
            >
              {saving ? <ActivityIndicator color={tokens.buttonText} /> : <Text style={[formStyles.saveButtonText, { color: tokens.buttonText }]}>Lưu nháp</Text>}
            </Pressable>
          ) : null}

          {initial && initial.status === "DRAFT" ? (
            <>
              <Pressable
                disabled={saving} onPress={() => void handleFinalize("CONFIRM")}
                style={({ pressed }) => [formStyles.confirmButton, { backgroundColor: tokens.success }, pressed && formStyles.pressed]}
              >
                <Text style={[formStyles.saveButtonText, { color: tokens.buttonText }]}>Xác nhận nhập kho</Text>
              </Pressable>
              <Pressable
                disabled={saving} onPress={() => void handleFinalize("CLOSE")}
                style={({ pressed }) => [formStyles.dangerButton, { borderColor: tokens.danger }, pressed && formStyles.pressed]}
              >
                <Text style={{ color: tokens.danger, fontWeight: "700" }}>Đóng phiếu (không nhập kho)</Text>
              </Pressable>
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
      <MedicinePickerModal visible={pickerVisible} onConfirm={(selected) => { addMedicines(selected); setPickerVisible(false); }} onClose={() => setPickerVisible(false)} />
    </Modal>
  );
}

function MedicinePickerModal({ visible, onConfirm, onClose }: { visible: boolean; onConfirm: (selected: MedicineRecord[]) => void; onClose: () => void }) {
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
      <SafeAreaView style={[formStyles.safe, { backgroundColor: tokens.background }]}>
        <View style={formStyles.header}>
          <Text style={[formStyles.title, { color: tokens.text }]}>Chọn thuốc</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng"><Ionicons name="close" size={24} color={tokens.muted} /></Pressable>
        </View>
        <View style={formStyles.searchRow}>
          <TextInput
            value={search} onChangeText={setSearch} onSubmitEditing={() => void runSearch(search.trim())} placeholder="Tên hoặc mã thuốc" placeholderTextColor={tokens.muted}
            style={[formStyles.input, { flex: 1, backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />
        </View>
        {!quickCreateVisible ? (
          <Pressable onPress={openQuickCreate} style={formStyles.quickCreateToggle} accessibilityRole="button" accessibilityLabel="Tạo thuốc mới">
            <Ionicons name="add-circle-outline" size={18} color={tokens.primary} />
            <Text style={{ color: tokens.primary, fontWeight: "700", fontSize: 13 }}>Chưa có trong danh mục? Tạo thuốc mới</Text>
          </Pressable>
        ) : (
          <View style={[formStyles.quickCreatePanel, { borderColor: tokens.border }]}>
            <View style={formStyles.lineTop}>
              <Text style={[formStyles.lineTitle, { color: tokens.text }]}>Tạo thuốc mới</Text>
              <Pressable onPress={() => setQuickCreateVisible(false)} accessibilityRole="button" accessibilityLabel="Đóng tạo thuốc mới"><Ionicons name="close" size={18} color={tokens.muted} /></Pressable>
            </View>
            {createError ? <Text style={{ color: tokens.danger, fontSize: 12, marginBottom: 6 }}>{createError}</Text> : null}
            <Text style={[formStyles.miniLabel, { color: tokens.muted }]}>Mã vạch</Text>
            <TextInput value={quickBarcode} onChangeText={setQuickBarcode} style={[formStyles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]} />
            <Text style={[formStyles.miniLabel, { color: tokens.muted, marginTop: 8 }]}>Tên thuốc <Text style={{ color: tokens.danger }}>*</Text></Text>
            <TextInput value={quickName} onChangeText={setQuickName} style={[formStyles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]} />
            <View style={formStyles.lineFieldRow}>
              <View style={formStyles.flex1}>
                <Text style={[formStyles.miniLabel, { color: tokens.muted, marginTop: 8 }]}>Giá mua</Text>
                <TextInput value={quickPurchasePrice} onChangeText={setQuickPurchasePrice} keyboardType="numeric" style={[formStyles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]} />
              </View>
              <View style={formStyles.flex1}>
                <Text style={[formStyles.miniLabel, { color: tokens.muted, marginTop: 8 }]}>Giá bán</Text>
                <TextInput value={quickSalePrice} onChangeText={setQuickSalePrice} keyboardType="numeric" style={[formStyles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]} />
              </View>
            </View>
            <Pressable
              disabled={creating} onPress={() => void handleQuickCreate()}
              style={({ pressed }) => [formStyles.confirmButton, { backgroundColor: tokens.primary, marginTop: 10 }, creating && formStyles.disabled, pressed && !creating && formStyles.pressed]}
            >
              {creating ? <ActivityIndicator color={tokens.buttonText} /> : <Text style={[formStyles.saveButtonText, { color: tokens.buttonText, fontSize: 14 }]}>Tạo & thêm vào phiếu</Text>}
            </Pressable>
          </View>
        )}
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={formStyles.pickerList}
          ListEmptyComponent={loading ? <ActivityIndicator color={tokens.primary} style={{ paddingVertical: 24 }} /> : <Text style={{ color: tokens.muted, textAlign: "center", paddingVertical: 24 }}>Không có thuốc phù hợp.</Text>}
          renderItem={({ item }) => {
            const checked = selectedRef.current.has(item.id);
            return (
              <Pressable
                onPress={() => toggle(item)}
                style={[formStyles.pickerRow, { borderColor: tokens.border, flexDirection: "row", alignItems: "center", gap: 10 }, checked && { backgroundColor: `${tokens.primary}0D` }]}
              >
                <Ionicons name={checked ? "checkbox" : "square-outline"} size={22} color={checked ? tokens.primary : tokens.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={[formStyles.lineTitle, { color: tokens.text }]}>{item.name}</Text>
                  <Text style={[formStyles.miniLabel, { color: tokens.muted }]}>{item.barcode || "Chưa có mã thuốc"} · {item.unitBase}</Text>
                </View>
              </Pressable>
            );
          }}
        />
        <View style={[formStyles.pickerFooter, { borderColor: tokens.border }]}>
          <Text style={[formStyles.status, { color: tokens.text }]}>Đã chọn {selectedCount} thuốc</Text>
          <Pressable
            disabled={selectedCount === 0} onPress={confirm}
            style={({ pressed }) => [formStyles.confirmButton, { backgroundColor: tokens.primary, marginTop: 0, paddingHorizontal: 16, paddingVertical: 10 }, selectedCount === 0 && formStyles.disabled, pressed && selectedCount > 0 && formStyles.pressed]}
          >
            <Text style={[formStyles.saveButtonText, { color: tokens.buttonText, fontSize: 14 }]}>OK, thêm {selectedCount} thuốc</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, list: { padding: 16, paddingTop: 20, paddingBottom: 32 }, header: { gap: 6, marginBottom: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  badge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: "700", overflow: "hidden" },
  spacer: { flex: 1 },
  card: { borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 1 },
  cardPressed: { transform: [{ scale: 0.99 }], opacity: 0.85 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  code: { fontSize: 14, fontWeight: "700" },
  tabularNums: { fontVariant: ["tabular-nums"] },
  status: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 11, overflow: "hidden" },
  detail: { fontSize: 12, marginTop: 6 },
  errorBox: { borderRadius: 8, padding: 10, marginTop: 8, gap: 6 }, errorText: {}, retry: { fontWeight: "700" },
  empty: { textAlign: "center", paddingVertical: 40 }, loader: { paddingVertical: 40 },
});

const formStyles = StyleSheet.create({
  safe: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { fontSize: 18, fontWeight: "700", flex: 1 }, body: { paddingHorizontal: 16, paddingBottom: 32, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 }, status: { fontSize: 13, marginBottom: 8 },
  label: { fontSize: 13, fontWeight: "600", marginTop: 12, marginBottom: 6 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  textArea: { minHeight: 60, paddingTop: 10, textAlignVertical: "top" },
  optionRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  option: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 }, optionText: { fontSize: 13, fontWeight: "600" },
  linesHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16 },
  lineTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  lineFieldRow: { flexDirection: "row", gap: 8 },
  flex1: { flex: 1 }, lineTitle: { fontSize: 14, fontWeight: "700" },
  miniLabel: { fontSize: 11, marginBottom: 3 }, miniInput: { minHeight: 38, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, fontSize: 13 },
  viewSection: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 8, gap: 6 },
  viewRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  viewLabel: { fontSize: 12 }, viewValue: { fontSize: 13, fontWeight: "600" },
  tableScroll: { marginTop: 8 },
  tableRow: { flexDirection: "row", alignItems: "center", gap: 6, borderBottomWidth: 1, paddingVertical: 8 },
  tableHeaderRow: { paddingBottom: 6 },
  tableHeaderCell: { fontSize: 11, fontWeight: "700" },
  cellName: { width: 130 },
  cellSubtext: { fontSize: 11, marginTop: 1 },
  cellValue: { fontSize: 13, fontVariant: ["tabular-nums"] },
  cellQty: { width: 52, textAlign: "center" },
  cellUnit: { width: 48, textAlign: "center" },
  cellDate: { width: 108, flexDirection: "row", alignItems: "center", gap: 4 },
  cellDateData: { width: 108 },
  cellLot: { width: 90 },
  cellPrice: { width: 92, textAlign: "right" },
  cellDelete: { width: 28, alignItems: "center" },
  saveButton: { marginTop: 20, borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  confirmButton: { marginTop: 12, borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  saveButtonText: { fontSize: 16, fontWeight: "700" },
  dangerButton: { marginTop: 12, borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  searchRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, marginBottom: 8 },
  quickCreateToggle: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, marginBottom: 8 },
  quickCreatePanel: { borderWidth: 1, borderRadius: 10, padding: 12, marginHorizontal: 16, marginBottom: 8 },
  pickerList: { paddingHorizontal: 16, paddingBottom: 16 },
  pickerRow: { paddingVertical: 10, paddingHorizontal: 8, borderRadius: 10, borderBottomWidth: 1 },
  pickerFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, borderTopWidth: 1 },
});
