import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ApiRequestError } from "../../lib/api";
import { useTheme } from "../../lib/theme";
import {
  cancelDocument,
  confirmDocument,
  createDocument,
  documentKindLabel,
  generateIdempotencyKey,
  getLocations,
  initializeLocations,
  listDocuments,
  normalizeDocument,
  updateDocument,
  type DispatchType,
  type DocumentKind,
  type DocumentLine,
  type DocumentStatus,
  type NestedLocation,
  type NormalizedDocument,
  type StockOption,
} from "../../lib/inventory-documents-api";
import { DetailPickerModal } from "./detail-picker-modal";

function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

const STATUS_LABEL: Record<DocumentStatus, string> = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CANCELLED: "Đã hủy" };

function lineKey(kind: DocumentKind, line: DocumentLine) {
  return kind === "TRANSFER" ? `${line.sourceLocationId}:${line.medicineId}:${line.lotId}` : `${line.locationId}:${line.medicineId}:${line.lotId}`;
}

export function DocumentListScreen({ kind }: { kind: DocumentKind }) {
  const { tokens } = useTheme();
  const label = documentKindLabel(kind);
  const [items, setItems] = useState<NormalizedDocument[]>([]);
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
  const [editingDoc, setEditingDoc] = useState<NormalizedDocument | null>(null);

  const load = useCallback(async (targetPage: number, replace: boolean, query = submittedSearch) => {
    const currentRequest = ++requestId.current;
    if (replace) setLoading(true); else setLoadingMore(true);
    setError("");
    try {
      const result = await listDocuments(kind, { search: query, page: targetPage, pageSize: 20 });
      if (currentRequest !== requestId.current) return;
      const normalized = result.items.map((item) => normalizeDocument(kind, item));
      setItems((previous) => (replace ? normalized : [...previous, ...normalized]));
      setPage(result.page); setTotalPages(result.totalPages); setTotal(result.total);
    } catch (cause) {
      if (currentRequest !== requestId.current) return;
      setError(cause instanceof ApiRequestError ? cause.message : `Không thể tải danh sách ${label.toLowerCase()}.`);
    } finally {
      if (currentRequest === requestId.current) { setLoading(false); setLoadingMore(false); setRefreshing(false); }
    }
  }, [submittedSearch, kind, label]);

  useEffect(() => { void load(1, true); }, [load]);
  function submitSearch() { setSubmittedSearch(search.trim()); setPage(1); }
  function refresh() { setRefreshing(true); void load(1, true); }
  function loadMore() { if (!loading && !loadingMore && page < totalPages) void load(page + 1, false); }
  function openCreate() { setEditingDoc(null); setFormVisible(true); }
  function openEdit(item: NormalizedDocument) { setEditingDoc(item); setFormVisible(true); }
  function closeForm() { setFormVisible(false); }
  function handleSaved(item: NormalizedDocument) {
    setItems((previous) => {
      const index = previous.findIndex((doc) => doc.id === item.id);
      if (index === -1) return [item, ...previous];
      const next = [...previous];
      next[index] = item;
      return next;
    });
  }

  // edges=bottom: component này được render trong Stack (inventory/_layout.tsx) đã có
  // header riêng xử lý safe-area-top; thêm top ở đây gây khoảng trống kép phía trên.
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
              <Text style={[styles.badge, { color: tokens.primary, backgroundColor: `${tokens.primary}1A` }]}>{total} phiếu</Text>
              <View style={styles.spacer} />
              <Pressable onPress={openCreate} accessibilityRole="button" accessibilityLabel={`Thêm phiếu ${label}`}>
                <Ionicons name="add-circle-outline" size={30} color={tokens.primary} />
              </Pressable>
            </View>
            <View style={styles.searchRow}>
              <TextInput
                value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} placeholder="Mã phiếu, lý do, tên thuốc" placeholderTextColor={tokens.muted}
                style={[styles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
              />
              <Pressable onPress={submitSearch} style={({ pressed }) => [styles.searchButton, { backgroundColor: tokens.primary }, pressed && styles.pressed]}>
                <Text style={[styles.searchButtonText, { color: tokens.buttonText }]}>Tìm</Text>
              </Pressable>
            </View>
            {error ? (
              <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface }]}>
                <Text style={[styles.errorText, { color: tokens.danger }]}>{error}</Text>
                <Pressable onPress={() => void load(1, true)}><Text style={[styles.retry, { color: tokens.danger }]}>Thử lại</Text></Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
          : !error ? <Text style={[styles.empty, { color: tokens.muted }]}>Chưa có phiếu {label.toLowerCase()} nào.</Text>
          : null
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => openEdit(item)}
            style={({ pressed }) => [styles.card, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }, pressed && styles.cardPressed]}
          >
            <View style={styles.cardTop}>
              <Text style={[styles.code, styles.tabularNums, { color: tokens.code }]}>{item.code || "Đang tạo mã..."}</Text>
              <Text style={[styles.status, statusStyle(item.status, tokens)]}>{STATUS_LABEL[item.status]}</Text>
            </View>
            <Text style={[styles.reason, { color: tokens.text }]} numberOfLines={2}>{item.reason}</Text>
            <Text style={[styles.detail, { color: tokens.muted }]}>{formatDateOnly(item.date)} · {item.lines.length} dòng</Text>
          </Pressable>
        )}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={tokens.primary} style={styles.footer} /> : null}
      />
      <DocumentFormModal kind={kind} visible={formVisible} initial={editingDoc} onClose={closeForm} onSaved={handleSaved} />
    </SafeAreaView>
  );
}

function statusStyle(status: DocumentStatus, tokens: { success: string; successSurface: string; danger: string; dangerSurface: string; primary: string }) {
  if (status === "CONFIRMED") return { color: tokens.success, backgroundColor: tokens.successSurface };
  if (status === "CANCELLED") return { color: tokens.danger, backgroundColor: tokens.dangerSurface };
  return { color: tokens.primary, backgroundColor: `${tokens.primary}1A` };
}

function DocumentFormModal({ kind, visible, initial, onClose, onSaved }: {
  kind: DocumentKind;
  visible: boolean;
  initial: NormalizedDocument | null;
  onClose: () => void;
  onSaved: (item: NormalizedDocument) => void;
}) {
  const { tokens } = useTheme();
  const label = documentKindLabel(kind);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(todayDateOnly());
  const [lines, setLines] = useState<DocumentLine[]>([]);
  const [dispatchType, setDispatchType] = useState<DispatchType>("HUY");
  const [supplierName, setSupplierName] = useState("");
  const [destinationLocationId, setDestinationLocationId] = useState<string | null>(null);
  const [locations, setLocations] = useState<NestedLocation[]>([]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const createKeyRef = useRef<string | null>(null);
  const confirmKeyRef = useRef<string | null>(null);
  const [initializingLocations, setInitializingLocations] = useState(false);

  const refreshLocations = useCallback(() => {
    if (kind !== "TRANSFER") return;
    getLocations().then((result) => setLocations(result.items.filter((loc) => loc.active))).catch(() => {});
  }, [kind]);

  async function handleInitLocations() {
    setInitializingLocations(true); setError("");
    try {
      await initializeLocations();
      refreshLocations();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể khởi tạo vị trí kho.");
    } finally {
      setInitializingLocations(false);
    }
  }

  useEffect(() => {
    if (!visible) return;
    if (initial) {
      setReason(initial.reason);
      setDate(initial.date || todayDateOnly());
      setLines(initial.lines);
      if (initial.dispatchType) setDispatchType(initial.dispatchType);
      setSupplierName(initial.supplierName ?? "");
      setDestinationLocationId(initial.lines[0]?.destinationLocationId ?? null);
    } else {
      setReason(""); setDate(todayDateOnly()); setLines([]); setDispatchType("HUY"); setSupplierName(""); setDestinationLocationId(null);
      createKeyRef.current = null;
    }
    confirmKeyRef.current = null;
    setError(""); setPickerVisible(false); setSaving(false);
  }, [visible, initial]);

  useEffect(() => {
    if (!visible) return;
    refreshLocations();
  }, [visible, refreshLocations]);

  const isDraft = !initial || initial.status === "DRAFT";
  const canEdit = isDraft;

  function handlePicked(selected: StockOption[]) {
    setLines((previous) => {
      const existingKeys = new Set(previous.map((line) => lineKey(kind, line)));
      const additions: DocumentLine[] = [];
      for (const option of selected) {
        const base = { medicineId: option.medicineId, lotId: option.lotId, medicine: option.medicine, lot: option.lot };
        const newLine: DocumentLine = kind === "COUNT"
          ? { ...base, locationId: option.locationId, location: option.location, actualQty: option.qtyOnHand }
          : kind === "TRANSFER"
            ? { ...base, sourceLocationId: option.locationId, sourceLocation: option.location, quantity: 1 }
            : { ...base, locationId: option.locationId, location: option.location, quantity: 1 };
        const key = lineKey(kind, newLine);
        if (!existingKeys.has(key)) { additions.push(newLine); existingKeys.add(key); }
      }
      return [...previous, ...additions];
    });
  }

  function removeLine(index: number) {
    setLines((previous) => previous.filter((_, i) => i !== index));
  }

  function updateLineQty(index: number, value: string) {
    const parsed = Number(value);
    const safe = Number.isFinite(parsed) ? parsed : 0;
    setLines((previous) => previous.map((line, i) => (i === index
      ? { ...line, actualQty: kind === "COUNT" ? safe : line.actualQty, quantity: kind !== "COUNT" ? safe : line.quantity }
      : line)));
  }

  function buildBody(): Record<string, unknown> {
    const dateField = kind === "COUNT" ? "countDate" : kind === "TRANSFER" ? "transferDate" : "dispatchDate";
    const linePayload = lines.map((line) => {
      if (kind === "COUNT") return { locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, actualQty: line.actualQty ?? 0 };
      if (kind === "TRANSFER") return { sourceLocationId: line.sourceLocationId, destinationLocationId, medicineId: line.medicineId, lotId: line.lotId, quantity: line.quantity ?? 1 };
      return { locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, quantity: line.quantity ?? 1 };
    });
    const body: Record<string, unknown> = { [dateField]: date, reason: reason.trim(), lines: linePayload };
    if (kind === "DISPATCH") { body.dispatchType = dispatchType; body.supplierName = dispatchType === "TRA_NHA_CUNG_CAP" ? supplierName.trim() : null; }
    return body;
  }

  async function handleSave() {
    setError("");
    if (!reason.trim()) { setError("Nhập lý do."); return; }
    if (lines.length === 0) { setError("Cần ít nhất một dòng chi tiết."); return; }
    if (kind === "TRANSFER") {
      if (!destinationLocationId) { setError("Chọn vị trí đích."); return; }
      if (lines.some((line) => line.sourceLocationId === destinationLocationId)) { setError("Vị trí nguồn và đích phải khác nhau."); return; }
    }
    if (kind === "DISPATCH" && dispatchType === "TRA_NHA_CUNG_CAP" && !supplierName.trim()) { setError("Nhập tên nhà cung cấp."); return; }

    setSaving(true);
    try {
      const body = buildBody();
      if (initial) {
        const result = await updateDocument(kind, initial.id, body);
        onSaved(normalizeDocument(kind, result.item));
      } else {
        if (!createKeyRef.current) createKeyRef.current = generateIdempotencyKey();
        const result = await createDocument(kind, body, createKeyRef.current);
        onSaved(normalizeDocument(kind, result.item));
        createKeyRef.current = null;
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : `Không thể lưu phiếu ${label.toLowerCase()}.`);
    } finally {
      setSaving(false);
    }
  }

  function confirmSave() {
    if (!initial) return;
    Alert.alert(`Xác nhận phiếu ${label}?`, "Thao tác này sẽ ghi nhận biến động tồn kho và không thể sửa lại.", [
      { text: "Hủy", style: "cancel" },
      { text: "Xác nhận", onPress: () => void doConfirm() },
    ]);
  }

  async function doConfirm() {
    if (!initial) return;
    setSaving(true); setError("");
    try {
      if (!confirmKeyRef.current) confirmKeyRef.current = generateIdempotencyKey();
      const result = await confirmDocument(kind, initial.id, confirmKeyRef.current);
      onSaved(normalizeDocument(kind, result.document));
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể xác nhận phiếu.");
    } finally {
      setSaving(false);
    }
  }

  function confirmCancelDoc() {
    if (!initial) return;
    Alert.alert(`Hủy phiếu ${label}?`, "Phiếu nháp sẽ chuyển sang trạng thái đã hủy.", [
      { text: "Không", style: "cancel" },
      { text: "Hủy phiếu", style: "destructive", onPress: () => void doCancel() },
    ]);
  }

  async function doCancel() {
    if (!initial) return;
    setSaving(true); setError("");
    try {
      const result = await cancelDocument(kind, initial.id);
      onSaved(normalizeDocument(kind, result.item));
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể hủy phiếu.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[formStyles.safe, { backgroundColor: tokens.background }]}>
        <View style={formStyles.header}>
          <Text style={[formStyles.title, { color: tokens.text }]}>{initial ? `Phiếu ${label}${initial.code ? ` · ${initial.code}` : ""}` : `Tạo phiếu ${label}`}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng"><Ionicons name="close" size={24} color={tokens.muted} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={formStyles.body} keyboardShouldPersistTaps="handled">
          {error ? <View style={[formStyles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}
          {initial ? <Text style={[formStyles.status, { color: tokens.muted }]}>Trạng thái: {STATUS_LABEL[initial.status]}</Text> : null}

          {canEdit ? (
            <>
              <Text style={[formStyles.label, { color: tokens.text }]}>Lý do <Text style={{ color: tokens.danger }}>*</Text></Text>
              <TextInput
                value={reason} onChangeText={setReason} maxLength={2000} multiline
                style={[formStyles.input, formStyles.textArea, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
              />

              {kind === "DISPATCH" ? (
                <>
                  <Text style={[formStyles.label, { color: tokens.text }]}>Loại xuất</Text>
                  <View style={formStyles.optionRow}>
                    {(["HUY", "TRA_NHA_CUNG_CAP"] as DispatchType[]).map((option) => (
                      <Pressable
                        key={option} onPress={() => setDispatchType(option)}
                        style={[formStyles.option, { borderColor: tokens.inputBorder }, dispatchType === option && { backgroundColor: tokens.primary, borderColor: tokens.primary }]}
                      >
                        <Text style={[formStyles.optionText, { color: dispatchType === option ? tokens.buttonText : tokens.text }]}>
                          {option === "HUY" ? "Hủy thuốc" : "Trả nhà cung cấp"}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {dispatchType === "TRA_NHA_CUNG_CAP" ? (
                    <>
                      <Text style={[formStyles.label, { color: tokens.text }]}>Tên nhà cung cấp <Text style={{ color: tokens.danger }}>*</Text></Text>
                      <TextInput
                        value={supplierName} onChangeText={setSupplierName} maxLength={200}
                        style={[formStyles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
                      />
                    </>
                  ) : null}
                </>
              ) : null}

              {kind === "TRANSFER" ? (
                <>
                  <Text style={[formStyles.label, { color: tokens.text }]}>Vị trí đích <Text style={{ color: tokens.danger }}>*</Text></Text>
                  {locations.length === 0 ? (
                    <Pressable
                      disabled={initializingLocations} onPress={() => void handleInitLocations()}
                      style={[formStyles.initButton, { borderColor: tokens.primary }]}
                    >
                      {initializingLocations ? <ActivityIndicator color={tokens.primary} /> : <Text style={{ color: tokens.primary, fontWeight: "700" }}>Khởi tạo vị trí kho mặc định</Text>}
                    </Pressable>
                  ) : (
                    <View style={formStyles.optionRow}>
                      {locations.map((loc) => (
                        <Pressable
                          key={loc.id} onPress={() => setDestinationLocationId(loc.id)}
                          style={[formStyles.option, { borderColor: tokens.inputBorder }, destinationLocationId === loc.id && { backgroundColor: tokens.primary, borderColor: tokens.primary }]}
                        >
                          <Text style={[formStyles.optionText, { color: destinationLocationId === loc.id ? tokens.buttonText : tokens.text }]}>{loc.code}</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </>
              ) : null}
            </>
          ) : (
            <View style={[formStyles.viewSection, { borderColor: tokens.border }]}>
              <View style={formStyles.viewRow}><Text style={[formStyles.viewLabel, { color: tokens.muted }]}>Lý do</Text><Text style={[formStyles.viewValue, { color: tokens.text, flex: 1, textAlign: "right" }]}>{reason}</Text></View>
              {kind === "DISPATCH" ? (
                <>
                  <View style={formStyles.viewRow}><Text style={[formStyles.viewLabel, { color: tokens.muted }]}>Loại xuất</Text><Text style={[formStyles.viewValue, { color: tokens.text }]}>{dispatchType === "HUY" ? "Hủy thuốc" : "Trả nhà cung cấp"}</Text></View>
                  {dispatchType === "TRA_NHA_CUNG_CAP" ? <View style={formStyles.viewRow}><Text style={[formStyles.viewLabel, { color: tokens.muted }]}>Nhà cung cấp</Text><Text style={[formStyles.viewValue, { color: tokens.text }]}>{supplierName}</Text></View> : null}
                </>
              ) : null}
              {kind === "TRANSFER" ? (
                <View style={formStyles.viewRow}><Text style={[formStyles.viewLabel, { color: tokens.muted }]}>Vị trí đích</Text><Text style={[formStyles.viewValue, { color: tokens.text }]}>{locations.find((loc) => loc.id === destinationLocationId)?.code ?? "—"}</Text></View>
              ) : null}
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
          {lines.map((line, index) => (
            <View key={`${lineKey(kind, line)}-${index}`} style={[formStyles.lineRow, { borderColor: tokens.border }]}>
              <View style={formStyles.flex1}>
                <Text style={[formStyles.lineTitle, { color: tokens.text }]}>{line.medicine?.name}</Text>
                <Text style={[formStyles.lineDetail, { color: tokens.muted }]}>
                  Lô {line.lot?.lotNumber} · {kind === "TRANSFER" ? line.sourceLocation?.code : line.location?.code}
                </Text>
              </View>
              {canEdit ? (
                <TextInput
                  value={String(kind === "COUNT" ? line.actualQty ?? 0 : line.quantity ?? 0)}
                  onChangeText={(value) => updateLineQty(index, value)}
                  keyboardType="numeric"
                  style={[formStyles.qtyInput, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
                />
              ) : (
                <Text style={[formStyles.viewValue, styles.tabularNums, { color: tokens.text }]}>{kind === "COUNT" ? line.actualQty ?? 0 : line.quantity ?? 0}</Text>
              )}
              {canEdit ? (
                <Pressable onPress={() => removeLine(index)} accessibilityRole="button" accessibilityLabel="Xóa dòng">
                  <Ionicons name="trash-outline" size={20} color={tokens.danger} />
                </Pressable>
              ) : null}
            </View>
          ))}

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
                disabled={saving} onPress={confirmSave}
                style={({ pressed }) => [formStyles.confirmButton, { backgroundColor: tokens.success }, pressed && formStyles.pressed]}
              >
                <Text style={[formStyles.saveButtonText, { color: tokens.buttonText }]}>Xác nhận</Text>
              </Pressable>
              <Pressable
                disabled={saving} onPress={confirmCancelDoc}
                style={({ pressed }) => [formStyles.dangerButton, { borderColor: tokens.danger }, pressed && formStyles.pressed]}
              >
                <Text style={{ color: tokens.danger, fontWeight: "700" }}>Hủy phiếu</Text>
              </Pressable>
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
      <DetailPickerModal
        visible={pickerVisible}
        allowZeroQty={kind === "COUNT"}
        onConfirm={handlePicked}
        onClose={() => setPickerVisible(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, list: { padding: 16, paddingTop: 20, paddingBottom: 32 }, header: { gap: 6, marginBottom: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  badge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: "700", overflow: "hidden" },
  spacer: { flex: 1 }, searchRow: { flexDirection: "row", gap: 8, marginTop: 8 },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  searchButton: { minWidth: 58, alignItems: "center", justifyContent: "center", borderRadius: 10 }, searchButtonText: { fontWeight: "700" },
  card: { borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 1 },
  cardPressed: { transform: [{ scale: 0.99 }], opacity: 0.85 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  code: { fontSize: 14, fontWeight: "700" },
  tabularNums: { fontVariant: ["tabular-nums"] },
  status: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 11, overflow: "hidden" },
  reason: { fontSize: 14, marginTop: 6 }, detail: { fontSize: 12, marginTop: 6 },
  errorBox: { borderRadius: 8, padding: 10, marginTop: 8, gap: 6 }, errorText: {}, retry: { fontWeight: "700" },
  empty: { textAlign: "center", paddingVertical: 40 }, loader: { paddingVertical: 40 }, footer: { paddingVertical: 14 },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
});

const formStyles = StyleSheet.create({
  safe: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { fontSize: 18, fontWeight: "700", flex: 1 }, body: { paddingHorizontal: 16, paddingBottom: 32, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 }, status: { fontSize: 13, marginBottom: 8 },
  viewSection: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 4, marginBottom: 8, gap: 6 },
  viewRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  viewLabel: { fontSize: 12 }, viewValue: { fontSize: 13, fontWeight: "600" },
  label: { fontSize: 13, fontWeight: "600", marginTop: 12, marginBottom: 6 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12 },
  textArea: { minHeight: 60, paddingTop: 10, textAlignVertical: "top" },
  optionRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  initButton: { borderWidth: 1, borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  option: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 }, optionText: { fontSize: 13, fontWeight: "600" },
  linesHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16 },
  lineRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: 1 },
  flex1: { flex: 1 }, lineTitle: { fontSize: 14, fontWeight: "700" }, lineDetail: { fontSize: 12, marginTop: 2 },
  qtyInput: { width: 70, minHeight: 38, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, textAlign: "center", fontVariant: ["tabular-nums"] },
  saveButton: { marginTop: 20, borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  confirmButton: { marginTop: 12, borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  saveButtonText: { fontSize: 16, fontWeight: "700" },
  dangerButton: { marginTop: 12, borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
});
