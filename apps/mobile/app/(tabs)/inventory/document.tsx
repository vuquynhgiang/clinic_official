import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowLeftRight, ArrowUpFromLine, Check, ChevronDown, ChevronUp, ClipboardCheck, Plus, Trash2, type LucideIcon } from "lucide-react-native";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { todayDateOnly } from "../../../lib/dates";
import { DateField } from "../../../components/inventory/date-field";
import { DetailPickerModal } from "../../../components/inventory/detail-picker-modal";
import { FlatScreen, GroupTitle, useFlatColors } from "../../../components/flat/flat-ui";
import { FlatTabHeader } from "../../../components/flat/flat-tab-header";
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
} from "../../../lib/inventory-documents-api";


function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

const STATUS_LABEL: Record<DocumentStatus, string> = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CANCELLED: "Đã hủy" };

function lineKey(kind: DocumentKind, line: DocumentLine) {
  return kind === "TRANSFER" ? `${line.sourceLocationId}:${line.medicineId}:${line.lotId}` : `${line.locationId}:${line.medicineId}:${line.lotId}`;
}

const KIND_META: Record<DocumentKind, { Icon: LucideIcon; color: (c: ReturnType<typeof useFlatColors>) => string }> = {
  DISPATCH: { Icon: ArrowUpFromLine, color: () => "#DC2626" },
  TRANSFER: { Icon: ArrowLeftRight, color: (c) => c.teal },
  COUNT: { Icon: ClipboardCheck, color: (c) => c.purple },
};

export default function DocumentScreen() {
  const { tokens } = useTheme();
  const flat = useFlatColors();
  const insets = useSafeAreaInsets();
  const { kind: kindParam, docId } = useLocalSearchParams<{ kind: DocumentKind; docId?: string }>();
  const validKind = kindParam === "COUNT" || kindParam === "TRANSFER" || kindParam === "DISPATCH";
  const kind: DocumentKind = validKind ? kindParam : "DISPATCH";
  const [initial, setInitial] = useState<NormalizedDocument | null>(null);
  const [initialLoading, setInitialLoading] = useState(Boolean(docId));
  const visible = true;
  const onClose = () => router.back();
  const onSaved = (_item: NormalizedDocument) => {};
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);

  useEffect(() => {
    if (!docId) return;
    let cancelled = false;
    // API không có GET theo id: lấy danh sách theo mã rồi tìm đúng phiếu.
    (async () => {
      try {
        let page = 1; let totalPages = 1; let found: NormalizedDocument | null = null;
        do {
          const result = await listDocuments(kind, { page, pageSize: 100 });
          const match = result.items.find((item) => item.id === docId);
          if (match) { found = normalizeDocument(kind, match); break; }
          totalPages = result.totalPages; page += 1;
        } while (page <= totalPages);
        if (!cancelled) setInitial(found);
      } catch {
        if (!cancelled) setError("Không thể tải phiếu.");
      } finally {
        if (!cancelled) setInitialLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [docId, kind]);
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
      setDate((initial.date || todayDateOnly()).slice(0, 10));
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
    if (kind === "DISPATCH") {
      body.dispatchType = dispatchType;
      // API chỉ nhận supplierName là chuỗi hoặc vắng mặt (null bị từ chối là "Dữ liệu phiếu kho không hợp lệ").
      if (dispatchType === "TRA_NHA_CUNG_CAP") body.supplierName = supplierName.trim();
    }
    return body;
  }

  /** Kiểm tra và lưu nháp (tạo mới hoặc cập nhật). Trả về true nếu lưu thành công. */
  async function persist(): Promise<boolean> {
    setError("");
    if (!reason.trim()) { setError("Nhập lý do."); return false; }
    if (lines.length === 0) { setError("Cần ít nhất một dòng chi tiết."); return false; }
    if (kind !== "COUNT" && lines.some((line) => !Number.isInteger(line.quantity) || (line.quantity ?? 0) < 1)) { setError("Số lượng mỗi dòng phải là số nguyên lớn hơn 0."); return false; }
    if (kind === "COUNT" && lines.some((line) => !Number.isInteger(line.actualQty) || (line.actualQty ?? 0) < 0)) { setError("Số đếm thực tế phải là số nguyên không âm."); return false; }
    if (kind === "TRANSFER") {
      if (!destinationLocationId) { setError("Chọn vị trí đích."); return false; }
      if (lines.some((line) => line.sourceLocationId === destinationLocationId)) { setError("Vị trí nguồn và đích phải khác nhau."); return false; }
    }
    if (kind === "DISPATCH" && dispatchType === "TRA_NHA_CUNG_CAP" && !supplierName.trim()) { setError("Nhập tên nhà cung cấp."); return false; }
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
      return true;
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : `Không thể lưu phiếu ${label.toLowerCase()}.`);
      return false;
    }
  }

  async function handleSave() {
    setSaving(true);
    try { if (await persist()) onClose(); } finally { setSaving(false); }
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
      // Xác nhận phải dựa trên nội dung đang hiển thị: lưu các chỉnh sửa trước khi ghi sổ kho.
      if (canEdit && !(await persist())) return;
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

  if (initialLoading) return <View style={[styles.flex, styles.center, { backgroundColor: tokens.background }]}><ActivityIndicator size="large" color={flat.accent} /></View>;
  // Tham số sai hoặc không tìm thấy phiếu: không rơi sang form tạo mới (lưu sẽ tạo nhầm loại hoặc tạo trùng).
  if (!validKind || (docId && !initial)) {
    return (
      <FlatScreen>
        <FlatTabHeader title="Phiếu kho" onBack={onClose} />
        <View style={[styles.center, styles.flex, { paddingHorizontal: 32 }]}>
          <Text style={{ color: tokens.text, fontSize: 16, fontWeight: "700", marginBottom: 6 }}>{validKind ? "Không tìm thấy phiếu" : "Loại phiếu không hợp lệ"}</Text>
          <Text style={{ color: tokens.muted, textAlign: "center" }}>{error || "Phiếu có thể đã bị xóa hoặc không còn truy cập được."}</Text>
        </View>
      </FlatScreen>
    );
  }

  const meta = KIND_META[kind];
  const statusColor = initial?.status === "CONFIRMED" ? "#16A34A" : initial?.status === "CANCELLED" ? "#DC2626" : flat.label;
  const isExistingDraft = initial?.status === "DRAFT";
  const destination = locations.find((loc) => loc.id === destinationLocationId);
  const dispatchLabel = dispatchType === "HUY" ? "Hủy thuốc" : "Trả nhà cung cấp";

  return (
    <FlatScreen>
      <FlatTabHeader
        title={initial ? (initial.code || "Đang tạo mã...") : `Tạo phiếu ${label.toLowerCase()}`}
        titleIcon={initial ? meta.Icon : undefined}
        subtitle={initial ? undefined : kind === "DISPATCH" ? "Hủy thuốc hoặc trả nhà cung cấp" : kind === "TRANSFER" ? "Chuyển thuốc giữa các vị trí kho" : "Đối chiếu tồn thực tế"}
        trailing={initial ? <Text style={[styles.headerStatus, { color: statusColor }]}>{STATUS_LABEL[initial.status]}</Text> : undefined}
        onBack={onClose}
      />
      <ScrollView style={styles.flex} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {error ? <View style={[styles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}

        <GroupTitle title="Thông tin phiếu" first />
        {canEdit ? (
          <>
            <View style={styles.twoCol}>
              {kind === "DISPATCH" ? (
                <View style={styles.col}>
                  <Text style={[styles.label, { color: tokens.muted }]}>Loại xuất</Text>
                  <Pressable onPress={() => setTypeOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: typeOpen }} style={[styles.dropdown, { borderBottomColor: typeOpen ? tokens.primary : tokens.inputBorder }]}>
                    <Text style={[styles.dropdownText, { color: tokens.text }]} numberOfLines={1}>{dispatchLabel}</Text>
                    {typeOpen ? <ChevronUp size={18} color={tokens.muted} /> : <ChevronDown size={18} color={tokens.muted} />}
                  </Pressable>
                </View>
              ) : null}
              {kind === "TRANSFER" ? (
                <View style={styles.col}>
                  <Text style={[styles.label, { color: tokens.muted }]}>Vị trí đích <Text style={{ color: tokens.danger }}>*</Text></Text>
                  {locations.length === 0 ? (
                    <Pressable disabled={initializingLocations} onPress={() => void handleInitLocations()} style={[styles.initButton, { borderColor: tokens.primary }]}>
                      {initializingLocations ? <ActivityIndicator color={tokens.primary} /> : <Text style={{ color: tokens.primary, fontWeight: "700", fontSize: 12 }}>Khởi tạo vị trí mặc định</Text>}
                    </Pressable>
                  ) : (
                    <Pressable onPress={() => setDropdownOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: dropdownOpen }} style={[styles.dropdown, { borderBottomColor: dropdownOpen ? tokens.primary : tokens.inputBorder }]}>
                      <Text style={[styles.dropdownText, { color: destination ? tokens.text : tokens.placeholder }]} numberOfLines={1}>{destination?.code ?? "Chọn vị trí"}</Text>
                      {dropdownOpen ? <ChevronUp size={18} color={tokens.muted} /> : <ChevronDown size={18} color={tokens.muted} />}
                    </Pressable>
                  )}
                </View>
              ) : null}
              <View style={styles.col}>
                <Text style={[styles.label, { color: tokens.muted }]}>{kind === "COUNT" ? "Ngày kiểm kê" : kind === "TRANSFER" ? "Ngày chuyển" : "Ngày xuất"}</Text>
                <DateField variant="underline" value={date} onChange={setDate} />
              </View>
            </View>
            {typeOpen && kind === "DISPATCH" ? (
              <View style={[styles.options, { borderColor: tokens.border, backgroundColor: tokens.surface }]}>
                {(["HUY", "TRA_NHA_CUNG_CAP"] as DispatchType[]).map((option, index) => {
                  const selected = dispatchType === option;
                  return (
                    <Pressable key={option} onPress={() => { setDispatchType(option); setTypeOpen(false); }} accessibilityRole="button" accessibilityState={{ selected }} style={[styles.option, index > 0 && { borderTopWidth: 1, borderTopColor: tokens.border }]}>
                      <Text style={[styles.optionText, { color: selected ? tokens.primary : tokens.text, fontWeight: selected ? "700" : "500" }]}>{option === "HUY" ? "Hủy thuốc" : "Trả nhà cung cấp"}</Text>
                      {selected ? <Check size={16} color={tokens.primary} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {dropdownOpen && kind === "TRANSFER" && locations.length > 0 ? (
              <View style={[styles.options, { borderColor: tokens.border, backgroundColor: tokens.surface }]}>
                {locations.map((loc, index) => {
                  const selected = destinationLocationId === loc.id;
                  return (
                    <Pressable key={loc.id} onPress={() => { setDestinationLocationId(loc.id); setDropdownOpen(false); }} accessibilityRole="button" accessibilityState={{ selected }} style={[styles.option, index > 0 && { borderTopWidth: 1, borderTopColor: tokens.border }]}>
                      <Text style={[styles.optionText, { color: selected ? tokens.primary : tokens.text, fontWeight: selected ? "700" : "500" }]}>{loc.code}</Text>
                      {selected ? <Check size={16} color={tokens.primary} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {kind === "DISPATCH" && dispatchType === "TRA_NHA_CUNG_CAP" ? (
              <>
                <Text style={[styles.label, { color: tokens.muted }]}>Tên nhà cung cấp <Text style={{ color: tokens.danger }}>*</Text></Text>
                <TextInput value={supplierName} onChangeText={setSupplierName} maxLength={200} placeholder="Nhập tên nhà cung cấp" placeholderTextColor={tokens.placeholder} style={[styles.input, { borderColor: tokens.inputBorder, color: tokens.text }]} />
              </>
            ) : null}

            <Text style={[styles.label, { color: tokens.muted }]}>Lý do <Text style={{ color: tokens.danger }}>*</Text></Text>
            <TextInput
              value={reason} onChangeText={setReason} maxLength={2000} multiline placeholder="Nhập lý do" placeholderTextColor={tokens.placeholder}
              style={[styles.input, styles.textArea, { borderColor: tokens.inputBorder, color: tokens.text }]}
            />
          </>
        ) : (
          <View style={styles.fieldGrid}>
            <View style={styles.fieldHalf}><Text style={[styles.fieldLabel, { color: tokens.muted }]}>Ngày</Text><Text style={[styles.fieldValue, { color: tokens.text }]}>{formatDateOnly(date)}</Text></View>
            {kind === "DISPATCH" ? <View style={styles.fieldHalf}><Text style={[styles.fieldLabel, { color: tokens.muted }]}>Loại xuất</Text><Text style={[styles.fieldValue, { color: tokens.text }]}>{dispatchLabel}</Text></View> : null}
            {kind === "TRANSFER" ? <View style={styles.fieldHalf}><Text style={[styles.fieldLabel, { color: tokens.muted }]}>Vị trí đích</Text><Text style={[styles.fieldValue, { color: tokens.text }]}>{destination?.code ?? initial?.lines[0]?.destinationLocation?.code ?? "—"}</Text></View> : null}
            {kind === "DISPATCH" && dispatchType === "TRA_NHA_CUNG_CAP" ? <View style={styles.fieldWide}><Text style={[styles.fieldLabel, { color: tokens.muted }]}>Nhà cung cấp</Text><Text style={[styles.fieldValue, { color: tokens.text }]}>{supplierName}</Text></View> : null}
            <View style={styles.fieldWide}><Text style={[styles.fieldLabel, { color: tokens.muted }]}>Lý do</Text><Text style={[styles.fieldValue, { color: tokens.text }]}>{reason}</Text></View>
          </View>
        )}

        <GroupTitle
          title={`Chi tiết (${lines.length})`}
          right={canEdit ? (
            <Pressable onPress={() => setPickerVisible(true)} accessibilityRole="button" accessibilityLabel="Thêm thuốc" style={[styles.addButton, { backgroundColor: flat.accent }]}>
              <Plus size={20} color={flat.onAccent} />
            </Pressable>
          ) : undefined}
        />
        {lines.length === 0 ? <Text style={[styles.emptyLines, { color: tokens.muted }]}>{canEdit ? "Chưa có dòng nào. Bấm + để chọn thuốc theo lô và vị trí." : "Phiếu không có dòng chi tiết."}</Text> : null}
        {lines.map((line, index) => (
          <View key={`${lineKey(kind, line)}-${index}`} style={[styles.lineRow, { borderBottomColor: tokens.border }]}>
            <View style={styles.flex1}>
              <Text style={[styles.lineTitle, { color: tokens.text }]}>{line.medicine?.name}</Text>
              <Text style={[styles.lineDetail, { color: tokens.muted }]}>
                Lô {line.lot?.lotNumber} · {kind === "TRANSFER" ? line.sourceLocation?.code : line.location?.code}
              </Text>
            </View>
            {canEdit ? (
              <TextInput
                value={String(kind === "COUNT" ? line.actualQty ?? 0 : line.quantity ?? 0)}
                onChangeText={(value) => updateLineQty(index, value)} keyboardType="numeric"
                style={[styles.qtyInput, { borderBottomColor: tokens.inputBorder, color: tokens.text }]}
              />
            ) : (
              <Text style={[styles.qtyText, { color: tokens.text }]}>{kind === "COUNT" ? line.actualQty ?? 0 : line.quantity ?? 0}</Text>
            )}
            {canEdit ? (
              <Pressable onPress={() => removeLine(index)} accessibilityRole="button" accessibilityLabel="Xóa dòng">
                <Trash2 size={18} color={tokens.danger} />
              </Pressable>
            ) : null}
          </View>
        ))}
      </ScrollView>

      {canEdit ? (
        <View style={[styles.footer, { borderTopColor: tokens.border, backgroundColor: tokens.background, paddingBottom: insets.bottom + 12 }]}>
          {isExistingDraft ? (
            <Pressable disabled={saving} onPress={confirmCancelDoc} accessibilityRole="button" style={({ pressed }) => [styles.pill, { backgroundColor: tokens.dangerSurface }, saving && styles.disabled, pressed && styles.pressed]}>
              <Text style={[styles.pillText, { color: tokens.danger }]}>Huỷ</Text>
            </Pressable>
          ) : null}
          <Pressable disabled={saving} onPress={() => void handleSave()} accessibilityRole="button" style={({ pressed }) => [styles.pill, isExistingDraft ? { backgroundColor: `${flat.accent}22` } : { backgroundColor: flat.accent }, saving && styles.disabled, pressed && styles.pressed]}>
            {saving && !isExistingDraft ? <ActivityIndicator color={flat.onAccent} /> : <Text style={[styles.pillText, { color: isExistingDraft ? flat.accent : flat.onAccent }]}>Lưu</Text>}
          </Pressable>
          {isExistingDraft ? (
            <Pressable disabled={saving} onPress={confirmSave} accessibilityRole="button" style={({ pressed }) => [styles.pill, { backgroundColor: flat.accent }, saving && styles.disabled, pressed && styles.pressed]}>
              {saving ? <ActivityIndicator color={flat.onAccent} /> : <Text style={[styles.pillText, { color: flat.onAccent }]}>Xác nhận</Text>}
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <DetailPickerModal visible={pickerVisible} allowZeroQty={kind === "COUNT"} onConfirm={handlePicked} onClose={() => setPickerVisible(false)} />
    </FlatScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 }, flex1: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: 20, paddingBottom: 24, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 },
  headerStatus: { fontSize: 13, fontWeight: "700", paddingTop: 2 },
  label: { fontSize: 12, marginTop: 14, marginBottom: 4 },
  input: { minHeight: 40, borderBottomWidth: 1, fontSize: 16, paddingVertical: 6 },
  textArea: { minHeight: 48, textAlignVertical: "top" },
  twoCol: { flexDirection: "row", gap: 16 },
  col: { flex: 1 },
  dropdown: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, borderBottomWidth: 1 },
  dropdownText: { flex: 1, fontSize: 16 },
  options: { borderWidth: 1, borderRadius: 14, overflow: "hidden", marginTop: 8 },
  option: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 13 },
  optionText: { fontSize: 15 },
  initButton: { borderWidth: 1, borderRadius: 10, paddingVertical: 10, alignItems: "center" },
  fieldGrid: { flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 16 },
  fieldHalf: { width: "47%", flexGrow: 1, gap: 4 },
  fieldWide: { width: "100%", gap: 4 },
  fieldLabel: { fontSize: 12 },
  fieldValue: { fontSize: 16, fontWeight: "500" },
  addButton: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  emptyLines: { fontSize: 13, paddingVertical: 12 },
  lineRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  lineTitle: { fontSize: 14, fontWeight: "700" }, lineDetail: { fontSize: 12, marginTop: 2 },
  qtyInput: { width: 64, minHeight: 36, borderBottomWidth: 1, textAlign: "center", fontSize: 16, fontVariant: ["tabular-nums"] },
  qtyText: { fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
  footer: { flexDirection: "row", gap: 10, padding: 12, borderTopWidth: 1 },
  pill: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pillText: { fontSize: 14, fontWeight: "800" },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.9 },
});
