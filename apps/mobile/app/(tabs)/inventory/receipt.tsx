import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActivityIndicator, Alert, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowDownToLine, Check, ChevronDown, ChevronUp, Plus } from "lucide-react-native";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { todayDateOnly } from "../../../lib/dates";
import { listMedicines, type MedicineRecord } from "../../../lib/medicines-api";
import { DateField, formatDateOnlyDisplay } from "../../../components/inventory/date-field";
import { MedicinePickerModal } from "../../../components/shared/medicine-picker-modal";
import { FlatScreen, GroupTitle, useFlatColors } from "../../../components/flat/flat-ui";
import { FlatTabHeader } from "../../../components/flat/flat-tab-header";
import {
  closeReceipt,
  createReceipt,
  generateIdempotencyKey,
  getLocations,
  initializeLocations,
  listReceipts,
  updateReceipt,
  type NestedLocation,
  type ReceiptLineInput,
  type ReceiptRecord,
} from "../../../lib/inventory-documents-api";

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;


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
const UNIT_BASE_LABEL: Record<string, string> = { BOX: "Hộp", PIECE: "Cái", TABLET: "Viên", SACHET: "Gói", BOTTLE: "Chai", VIAL: "Lọ", AMPOULE: "Ống", TUBE: "Tuýp", BLISTER: "Vỉ", SYRINGE: "Ống tiêm", BAG: "Túi", STRIP: "Miếng", HERBAL_DOSE: "Thang" };
function unitBaseLabel(value: string) {
  return UNIT_BASE_LABEL[value] ?? value;
}

type DraftLine = ReceiptLineInput & { key: string; medicineName: string; medicineBarcode: string | null; unitBase: string };

type ColumnKey = "code" | "name" | "qty" | "unit" | "date" | "lot" | "price";
const DEFAULT_WIDTHS: Record<ColumnKey, number> = { code: 96, name: 160, qty: 56, unit: 52, date: 108, lot: 90, price: 96 };
const MIN_WIDTH = 44;
const MAX_WIDTH = 360;
const COLUMNS_KEY = "thclinic.mobile.receipt-line-columns";
let barcodeCache: Map<string, string | null> | null = null;

/** Mã thuốc không có trong dữ liệu phiếu nhập — tra từ danh mục thuốc (tải một lần rồi nhớ lại). */
async function loadBarcodes(): Promise<Map<string, string | null>> {
  if (barcodeCache) return barcodeCache;
  const map = new Map<string, string | null>();
  let page = 1; let totalPages = 1;
  do {
    const result = await listMedicines({ active: "all", page, pageSize: 100 });
    for (const medicine of result.items) map.set(medicine.id, medicine.barcode);
    totalPages = result.totalPages; page += 1;
  } while (page <= totalPages);
  barcodeCache = map;
  return map;
}

/** Ô tiêu đề cột có tay nắm ở mép phải: kéo để đổi độ rộng cột. */
function ResizableHeader({ label, width, onResize, onResizeEnd, color, children }: {
  label?: string; width: number; onResize: (width: number) => void; onResizeEnd: () => void; color: string; children?: React.ReactNode;
}) {
  const startWidth = useRef(width);
  const widthRef = useRef(width);
  widthRef.current = width;
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { startWidth.current = widthRef.current; },
    onPanResponderMove: (_, gesture) => onResize(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth.current + gesture.dx))),
    onPanResponderRelease: onResizeEnd,
    onPanResponderTerminate: onResizeEnd,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  return (
    <View style={{ width, flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 8 }}>
      {label ? <Text style={[formStyles.tableHeaderCell, { color }]} numberOfLines={1}>{label}</Text> : null}
      {children}
      <View {...responder.panHandlers} style={formStyles.resizeHandle} accessibilityLabel={`Kéo để đổi độ rộng cột ${label ?? ""}`}>
        <View style={[formStyles.resizeBar, { backgroundColor: color }]} />
      </View>
    </View>
  );
}

export default function ReceiptScreen() {
  const { tokens } = useTheme();
  const flat = useFlatColors();
  const insets = useSafeAreaInsets();
  const { receiptId } = useLocalSearchParams<{ receiptId?: string }>();
  const [initial, setInitial] = useState<ReceiptRecord | null>(null);
  const [initialLoading, setInitialLoading] = useState(Boolean(receiptId));
  const visible = true;
  const onClose = () => router.back();
  const onSaved = (_item: ReceiptRecord) => {};

  useEffect(() => {
    if (!receiptId) return;
    let cancelled = false;
    listReceipts()
      .then((result) => { if (!cancelled) setInitial(result.items.find((item) => item.id === receiptId) ?? null); })
      .catch(() => { if (!cancelled) setError("Không thể tải phiếu nhập kho."); })
      .finally(() => { if (!cancelled) setInitialLoading(false); });
    return () => { cancelled = true; };
  }, [receiptId]);
  const [receiptDate, setReceiptDate] = useState(todayDateOnly());
  const [locationId, setLocationId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [locations, setLocations] = useState<NestedLocation[]>([]);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const createKeyRef = useRef<string | null>(null);
  const [initializingLocations, setInitializingLocations] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [widths, setWidths] = useState<Record<ColumnKey, number>>(DEFAULT_WIDTHS);
  const widthsRef = useRef(widths);
  widthsRef.current = widths;
  const [barcodes, setBarcodes] = useState<Map<string, string | null>>(new Map());

  useEffect(() => {
    AsyncStorage.getItem(COLUMNS_KEY).then((raw) => {
      if (!raw) return;
      try { setWidths({ ...DEFAULT_WIDTHS, ...(JSON.parse(raw) as Partial<Record<ColumnKey, number>>) }); } catch { /* bỏ qua giá trị hỏng */ }
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (visible && initial) loadBarcodes().then(setBarcodes).catch(() => {});
  }, [visible, initial]);
  const resizeColumn = (key: ColumnKey) => (width: number) => setWidths((old) => ({ ...old, [key]: width }));
  const saveWidths = () => { AsyncStorage.setItem(COLUMNS_KEY, JSON.stringify(widthsRef.current)).catch(() => {}); };

  const refreshLocations = useCallback(() => {
    getLocations().then((result) => setLocations(result.items.filter((loc) => loc.active))).catch(() => {});
  }, []);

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
    refreshLocations();
    if (initial) {
      setReceiptDate(initial.receiptDate.slice(0, 10));
      setLocationId(initial.locationId);
      setNotes(initial.notes ?? "");
      setLines(initial.lines.map((line) => ({
        key: line.id, medicineId: line.medicineId, lotNumber: line.lotNumber, expiredDate: line.expiredDate.slice(0, 10),
        quantity: line.quantity, purchasePrice: line.purchasePrice,
        medicineName: line.medicine?.name ?? "", medicineBarcode: null, unitBase: line.medicine?.unitBase ?? "",
      })));
    } else {
      setReceiptDate(todayDateOnly()); setLocationId(null); setNotes(""); setLines([]);
      createKeyRef.current = null;
    }
    setError(""); setSaving(false); setPickerVisible(false);
  }, [visible, initial, refreshLocations]);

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
          lotNumber: defaultLotNumber(receiptDate), expiredDate: "", quantity: 1, purchasePrice: medicine.purchasePrice,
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

  /** Kiểm tra dữ liệu và dựng payload; trả về null (kèm thông báo lỗi) nếu chưa hợp lệ. */
  function buildInput() {
    if (!locationId) { setError("Chọn vị trí nhận hàng."); return null; }
    if (lines.length === 0) { setError("Cần ít nhất một dòng thuốc."); return null; }
    for (const line of lines) {
      if (!DATE_ONLY_PATTERN.test(line.expiredDate)) { setError(`Chọn hạn dùng cho "${line.medicineName}".`); return null; }
      if (!Number.isInteger(line.quantity) || line.quantity < 1) { setError(`Số lượng của "${line.medicineName}" phải là số nguyên lớn hơn 0.`); return null; }
      if (!line.lotNumber.trim()) { setError(`Nhập số lô cho "${line.medicineName}".`); return null; }
    }
    return {
      receiptDate, locationId, notes: notes.trim() ? notes.trim() : null,
      lines: lines.map((line) => ({ medicineId: line.medicineId, lotNumber: line.lotNumber.trim(), expiredDate: line.expiredDate, quantity: line.quantity, purchasePrice: line.purchasePrice })),
    };
  }

  /** Lưu nháp (tạo mới hoặc cập nhật). Trả về true nếu lưu thành công. */
  async function persist(): Promise<boolean> {
    setError("");
    const input = buildInput();
    if (!input) return false;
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
      return true;
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể lưu phiếu nhập kho.");
      return false;
    }
  }

  async function handleSave() {
    setSaving(true);
    try { if (await persist()) onClose(); } finally { setSaving(false); }
  }

  async function runFinalize(action: "CONFIRM" | "CLOSE") {
    if (!initial) return;
    setSaving(true); setError("");
    try {
      // Xác nhận phải dựa trên nội dung đang hiển thị: lưu các chỉnh sửa trước khi ghi sổ kho.
      if (action === "CONFIRM" && canEdit && !(await persist())) return;
      const result = await closeReceipt(initial.id, action);
      onSaved({ ...initial, status: result.status });
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể xử lý phiếu nhập kho.");
    } finally {
      setSaving(false);
    }
  }

  function handleFinalize(action: "CONFIRM" | "CLOSE") {
    const confirm = action === "CONFIRM";
    Alert.alert(
      confirm ? "Xác nhận nhập kho?" : "Đóng phiếu nhập kho?",
      confirm ? "Thao tác này ghi nhận tồn kho và không thể sửa lại." : "Phiếu sẽ chuyển sang đã đóng và không nhập kho.",
      [{ text: "Không", style: "cancel" }, { text: confirm ? "Xác nhận" : "Đóng phiếu", style: confirm ? "default" : "destructive", onPress: () => void runFinalize(action) }],
    );
  }

  if (initialLoading) return <View style={[formStyles.safe, formStyles.center, { backgroundColor: tokens.background }]}><ActivityIndicator size="large" color={flat.accent} /></View>;
  // Có mã phiếu nhưng không tải/tìm thấy: không rơi sang form tạo mới (lưu sẽ tạo phiếu trùng).
  if (receiptId && !initial) {
    return (
      <FlatScreen>
        <FlatTabHeader title="Phiếu nhập kho" onBack={onClose} />
        <View style={[formStyles.center, formStyles.flex, { paddingHorizontal: 32 }]}>
          <Text style={{ color: tokens.text, fontSize: 16, fontWeight: "700", marginBottom: 6 }}>Không tìm thấy phiếu</Text>
          <Text style={{ color: tokens.muted, textAlign: "center" }}>{error || "Phiếu có thể đã bị xóa hoặc không còn truy cập được."}</Text>
        </View>
      </FlatScreen>
    );
  }

  const statusColor = initial?.status === "CONFIRMED" ? "#16A34A" : initial?.status === "CLOSED" ? "#DC2626" : flat.label;
  const isExistingDraft = initial?.status === "DRAFT";

  return (
    <FlatScreen>
      <FlatTabHeader
        title={initial ? (initial.receiptCode || "Đang tạo mã...") : "Tạo phiếu nhập kho"}
        titleIcon={initial ? ArrowDownToLine : undefined}
        subtitle={initial ? undefined : "Nhập thuốc theo lô vào một vị trí kho"}
        trailing={initial ? <Text style={[formStyles.headerStatus, { color: statusColor }]}>{STATUS_LABEL[initial.status] ?? initial.status}</Text> : undefined}
        onBack={onClose}
      />
      <ScrollView style={formStyles.flex} contentContainerStyle={formStyles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {error ? <View style={[formStyles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}

        <GroupTitle title="Thông tin phiếu" first />
        {canEdit ? (
          <>
            <View style={formStyles.twoCol}>
              <View style={formStyles.col}>
                <Text style={[formStyles.label, { color: tokens.muted }]}>Vị trí nhận hàng <Text style={{ color: tokens.danger }}>*</Text></Text>
                {locations.length === 0 ? (
                  <Pressable disabled={initializingLocations} onPress={() => void handleInitLocations()} style={[formStyles.initButton, { borderColor: tokens.primary }]}>
                    {initializingLocations ? <ActivityIndicator color={tokens.primary} /> : <Text style={{ color: tokens.primary, fontWeight: "700", fontSize: 12 }}>Khởi tạo vị trí mặc định</Text>}
                  </Pressable>
                ) : (
                  <Pressable onPress={() => setLocationOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: locationOpen }} style={[formStyles.dropdown, { borderBottomColor: locationOpen ? tokens.primary : tokens.inputBorder }]}>
                    <Text style={[formStyles.dropdownText, { color: currentLocation ? tokens.text : tokens.placeholder }]} numberOfLines={1}>{currentLocation?.code ?? "Chọn vị trí"}</Text>
                    {locationOpen ? <ChevronUp size={18} color={tokens.muted} /> : <ChevronDown size={18} color={tokens.muted} />}
                  </Pressable>
                )}
              </View>
              <View style={formStyles.col}>
                <Text style={[formStyles.label, { color: tokens.muted }]}>Ngày nhập</Text>
                <DateField variant="underline" value={receiptDate} onChange={setReceiptDate} />
              </View>
            </View>
            {locationOpen && locations.length > 0 ? (
              <View style={[formStyles.options, { borderColor: tokens.border, backgroundColor: tokens.surface }]}>
                {locations.map((loc, index) => {
                  const selected = locationId === loc.id;
                  return (
                    <Pressable
                      key={loc.id} onPress={() => { setLocationId(loc.id); setLocationOpen(false); }} accessibilityRole="button" accessibilityState={{ selected }}
                      style={[formStyles.option, index > 0 && { borderTopWidth: 1, borderTopColor: tokens.border }]}
                    >
                      <Text style={[formStyles.optionText, { color: selected ? tokens.primary : tokens.text, fontWeight: selected ? "700" : "500" }]}>{loc.code}</Text>
                      {selected ? <Check size={16} color={tokens.primary} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <Text style={[formStyles.label, { color: tokens.muted }]}>Ghi chú</Text>
            <TextInput
              value={notes} onChangeText={setNotes} maxLength={2000} multiline placeholder="Thêm ghi chú (không bắt buộc)" placeholderTextColor={tokens.placeholder}
              style={[formStyles.input, formStyles.textArea, { borderColor: tokens.inputBorder, color: tokens.text }]}
            />
          </>
        ) : (
          <View style={formStyles.fieldGrid}>
            <View style={formStyles.fieldHalf}><Text style={[formStyles.fieldLabel, { color: tokens.muted }]}>Ngày nhập</Text><Text style={[formStyles.fieldValue, { color: tokens.text }]}>{formatDateOnly(receiptDate)}</Text></View>
            <View style={formStyles.fieldHalf}><Text style={[formStyles.fieldLabel, { color: tokens.muted }]}>Vị trí nhận hàng</Text><Text style={[formStyles.fieldValue, { color: tokens.text }]}>{currentLocation?.code ?? initial?.location?.code ?? "—"}</Text></View>
            {notes ? <View style={formStyles.fieldWide}><Text style={[formStyles.fieldLabel, { color: tokens.muted }]}>Ghi chú</Text><Text style={[formStyles.fieldValue, { color: tokens.text }]}>{notes}</Text></View> : null}
          </View>
        )}

        <GroupTitle
          title={`Chi tiết (${lines.length})`}
          right={canEdit ? (
            <Pressable onPress={() => setPickerVisible(true)} accessibilityRole="button" accessibilityLabel="Thêm thuốc" style={[formStyles.addButton, { backgroundColor: flat.accent }]}>
              <Plus size={20} color={flat.onAccent} />
            </Pressable>
          ) : undefined}
        />
        {lines.length === 0 ? <Text style={[formStyles.emptyLines, { color: tokens.muted }]}>{canEdit ? "Chưa có thuốc. Bấm + để chọn thuốc cần nhập." : "Phiếu không có dòng thuốc."}</Text> : null}
          {lines.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator style={formStyles.tableScroll}>
              <View>
                <View style={[formStyles.tableRow, formStyles.tableHeaderRow, { borderColor: tokens.border }]}>
                  <ResizableHeader label="Mã thuốc" width={widths.code} onResize={resizeColumn("code")} onResizeEnd={saveWidths} color={tokens.muted} />
                  <ResizableHeader label="Tên thuốc" width={widths.name} onResize={resizeColumn("name")} onResizeEnd={saveWidths} color={tokens.muted} />
                  <ResizableHeader label="SL" width={widths.qty} onResize={resizeColumn("qty")} onResizeEnd={saveWidths} color={tokens.muted} />
                  <ResizableHeader label="ĐVT" width={widths.unit} onResize={resizeColumn("unit")} onResizeEnd={saveWidths} color={tokens.muted} />
                  <ResizableHeader label="Hạn dùng" width={widths.date} onResize={resizeColumn("date")} onResizeEnd={saveWidths} color={tokens.muted}>
                    {canEdit && lines.length > 1 ? (
                      <Pressable onPress={() => fillDown("expiredDate")} accessibilityRole="button" accessibilityLabel="Áp dụng hạn dùng dòng đầu cho tất cả">
                        <Ionicons name="arrow-down-circle-outline" size={14} color={tokens.primary} />
                      </Pressable>
                    ) : null}
                  </ResizableHeader>
                  <ResizableHeader label="Số lô" width={widths.lot} onResize={resizeColumn("lot")} onResizeEnd={saveWidths} color={tokens.muted}>
                    {canEdit && lines.length > 1 ? (
                      <Pressable onPress={() => fillDown("lotNumber")} accessibilityRole="button" accessibilityLabel="Áp dụng số lô dòng đầu cho tất cả">
                        <Ionicons name="arrow-down-circle-outline" size={14} color={tokens.primary} />
                      </Pressable>
                    ) : null}
                  </ResizableHeader>
                  <ResizableHeader label="Giá mua" width={widths.price} onResize={resizeColumn("price")} onResizeEnd={saveWidths} color={tokens.muted} />
                  {canEdit ? <View style={formStyles.cellDelete} /> : null}
                </View>
                {lines.map((line, index) => (
                  <View key={line.key} style={[formStyles.tableRow, formStyles.tableBodyRow, { borderColor: tokens.border }]}>
                    <Text style={[formStyles.cellValue, { width: widths.code, color: tokens.muted, paddingRight: 8 }]}>{line.medicineBarcode ?? barcodes.get(line.medicineId) ?? "—"}</Text>
                    <Text style={[formStyles.lineTitle, { width: widths.name, color: tokens.text, paddingRight: 8 }]}>{line.medicineName}</Text>
                    <View style={{ width: widths.qty, paddingRight: 8 }}>
                      {canEdit ? (
                        <TextInput
                          value={String(line.quantity)} onChangeText={(value) => updateLine(index, { quantity: Number(value) || 0 })} keyboardType="numeric"
                          style={[formStyles.miniInput, { textAlign: "center", borderColor: tokens.inputBorder, color: tokens.text }]}
                        />
                      ) : (
                        <Text style={[formStyles.cellValue, { color: tokens.text }]}>{line.quantity}</Text>
                      )}
                    </View>
                    <Text style={[formStyles.cellValue, { width: widths.unit, color: tokens.text, paddingRight: 8 }]}>{unitBaseLabel(line.unitBase)}</Text>
                    <View style={{ width: widths.date, paddingRight: 8 }}>
                      {canEdit ? (
                        <DateField value={line.expiredDate} onChange={(value) => updateLine(index, { expiredDate: value })} />
                      ) : (
                        <Text style={[formStyles.cellValue, { color: tokens.text }]}>{formatDateOnlyDisplay(line.expiredDate) || "—"}</Text>
                      )}
                    </View>
                    <View style={{ width: widths.lot, paddingRight: 8 }}>
                      {canEdit ? (
                        <TextInput
                          value={line.lotNumber} onChangeText={(value) => updateLine(index, { lotNumber: value })}
                          style={[formStyles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]}
                        />
                      ) : (
                        <Text style={[formStyles.cellValue, { color: tokens.text }]}>{line.lotNumber}</Text>
                      )}
                    </View>
                    <View style={{ width: widths.price, paddingRight: 8 }}>
                      {canEdit ? (
                        <TextInput
                          value={String(line.purchasePrice)} onChangeText={(value) => updateLine(index, { purchasePrice: Number(value) || 0 })} keyboardType="numeric"
                          style={[formStyles.miniInput, { textAlign: "right", borderColor: tokens.inputBorder, color: tokens.text }]}
                        />
                      ) : (
                        <Text style={[formStyles.cellValue, { color: tokens.text, textAlign: "right" }]}>{formatVnd(line.purchasePrice)}</Text>
                      )}
                    </View>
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

      </ScrollView>

      {canEdit || isExistingDraft ? (
        <View style={[formStyles.footer, formStyles.footerRow, { borderTopColor: tokens.border, backgroundColor: tokens.background, paddingBottom: insets.bottom + 12 }]}>
          {isExistingDraft ? (
            <Pressable disabled={saving} onPress={() => void handleFinalize("CLOSE")} accessibilityRole="button" style={({ pressed }) => [formStyles.pill, { backgroundColor: tokens.dangerSurface }, saving && formStyles.disabled, pressed && formStyles.pressed]}>
              <Text style={[formStyles.pillText, { color: tokens.danger }]}>Huỷ</Text>
            </Pressable>
          ) : null}
          <Pressable disabled={saving} onPress={() => void handleSave()} accessibilityRole="button" style={({ pressed }) => [formStyles.pill, isExistingDraft ? { backgroundColor: `${flat.accent}22` } : { backgroundColor: flat.accent }, saving && formStyles.disabled, pressed && formStyles.pressed]}>
            {saving && !isExistingDraft ? <ActivityIndicator color={flat.onAccent} /> : <Text style={[formStyles.pillText, { color: isExistingDraft ? flat.accent : flat.onAccent }]}>Lưu</Text>}
          </Pressable>
          {isExistingDraft ? (
            <Pressable disabled={saving} onPress={() => void handleFinalize("CONFIRM")} accessibilityRole="button" style={({ pressed }) => [formStyles.pill, { backgroundColor: flat.accent }, saving && formStyles.disabled, pressed && formStyles.pressed]}>
              {saving ? <ActivityIndicator color={flat.onAccent} /> : <Text style={[formStyles.pillText, { color: flat.onAccent }]}>Xác nhận</Text>}
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <MedicinePickerModal visible={pickerVisible} onConfirm={(selected) => { addMedicines(selected); setPickerVisible(false); }} onClose={() => setPickerVisible(false)} />
    </FlatScreen>
  );
}

const formStyles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  headerStatus: { fontSize: 13, fontWeight: "700", paddingTop: 2 },
  fieldGrid: { flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 16 },
  fieldHalf: { width: "47%", flexGrow: 1, gap: 4 },
  fieldWide: { width: "100%", gap: 4 },
  fieldLabel: { fontSize: 12 },
  fieldValue: { fontSize: 16, fontWeight: "500" },
  addButton: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  emptyLines: { fontSize: 13, paddingVertical: 12 },
  footer: { padding: 12, borderTopWidth: 1 },
  footerRow: { flexDirection: "row", gap: 10 },
  pill: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pillText: { fontSize: 14, fontWeight: "800" },
  footerSecondary: { flex: 1, borderWidth: 1, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingVertical: 13 },
  footerPrimary: { borderRadius: 14, alignItems: "center", justifyContent: "center", paddingVertical: 15 },
  safe: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { fontSize: 18, fontWeight: "700", flex: 1 }, body: { paddingHorizontal: 20, paddingBottom: 24, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 }, status: { fontSize: 13, marginBottom: 8 },
  label: { fontSize: 12, marginTop: 14, marginBottom: 4 },
  input: { minHeight: 40, borderBottomWidth: 1, fontSize: 16, paddingVertical: 6 },
  textArea: { minHeight: 48, textAlignVertical: "top" },
  optionRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  twoCol: { flexDirection: "row", gap: 16 },
  col: { flex: 1 },
  dropdown: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, borderBottomWidth: 1 },
  dropdownText: { flex: 1, fontSize: 16 },
  options: { borderWidth: 1, borderRadius: 14, overflow: "hidden", marginTop: 8 },
  option: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 13 }, optionText: { fontSize: 15 },
  linesHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16 },
  lineTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  lineFieldRow: { flexDirection: "row", gap: 8 },
  flex1: { flex: 1 }, lineTitle: { fontSize: 14, fontWeight: "700" },
  miniLabel: { fontSize: 11, marginBottom: 3 }, miniInput: { minHeight: 38, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, fontSize: 13 },
  viewSection: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 8, gap: 6 },
  viewRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  viewLabel: { fontSize: 12 }, viewValue: { fontSize: 13, fontWeight: "600" },
  tableScroll: { marginTop: 8 },
  tableRow: { flexDirection: "row", alignItems: "center", borderBottomWidth: 1, paddingVertical: 8 },
  tableBodyRow: { alignItems: "flex-start" },
  resizeHandle: { position: "absolute", right: -4, top: -6, bottom: -6, width: 16, alignItems: "center", justifyContent: "center" },
  resizeBar: { width: 2, height: 16, borderRadius: 1, opacity: 0.5 },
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
  initButton: { borderWidth: 1, borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
});
