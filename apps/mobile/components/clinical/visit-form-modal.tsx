import { useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActivityIndicator, Image, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, requestMediaLibraryPermissionsAsync, UIImagePickerPreferredAssetRepresentationMode, type ImagePickerAsset } from "expo-image-picker";
import { Camera, Check, ChevronDown, ChevronUp, Image as ImageIcon, Plus, Stethoscope, Trash2, X } from "lucide-react-native";
import { ApiRequestError } from "../../lib/api";
import { toUploadPhoto } from "../../lib/photo";
import { useTheme } from "../../lib/theme";
import { addCalendarDays, addCalendarMonths, formatDateOnly, formatVnd, todayDateOnly } from "../../lib/dates";
import { generateIdempotencyKey } from "../../lib/inventory-documents-api";
import { createVisit, updateVisit, type VisitRecord } from "../../lib/visits-api";
import {
  addPrescriptionLine,
  completeVisit,
  deletePrescriptionLine,
  getPrescriptionForVisit,
  previewPrescription,
  updatePrescriptionLine,
  type FefoPreviewLine,
  type FefoPreviewResult,
  type PrescriptionRecord,
} from "../../lib/prescriptions-api";
import { deleteVisitAttachment, getVisitAttachmentPath, listVisitAttachments, uploadVisitAttachment, type VisitAttachmentRecord } from "../../lib/visit-attachments-api";
import type { MedicineRecord } from "../../lib/medicines-api";
import { loadMedicineInfo, type MedicineInfo } from "../../lib/medicine-info";
import { AuthImage } from "../ui/auth-image";
import { DateField } from "../inventory/date-field";
import { MedicinePickerModal } from "../shared/medicine-picker-modal";
import { ImageGalleryModal } from "../shared/image-gallery-modal";
import { FilterChip, GroupTitle, useFlatColors } from "../flat/flat-ui";

type Line = { key: string; medicineId: string; medicineName: string; unitBase: string; quantityBase: number; unitPrice: number; externalPurchase: boolean; lineAmount: number };
type DraftLine = Omit<Line, "lineAmount">;
type Allocation = { stockId: string; quantityBase: number };

const ROUND = (value: number) => Math.round(value);
const fmt = (value: number) => value.toLocaleString("vi-VN");

type ColKey = "name" | "price" | "qty";
const DEFAULT_COLS: Record<ColKey, number> = { name: 120, price: 92, qty: 76 };
const MIN_COL = 56;
const MAX_COL = 260;
const COLS_KEY = "thclinic.mobile.rx-columns";

/** Popup tạo/sửa/xem phiếu khám: một màn cuộn gồm thông tin khám, toa thuốc (có "Mua ngoài") và ảnh đính kèm. */
export function VisitFormModal({ visible, patientId, patientName, initial, onClose, onChanged, onCompleted }: {
  visible: boolean;
  patientId: string;
  patientName: string;
  initial: VisitRecord | null;
  onClose: () => void;
  onChanged: () => void;
  /** Gọi sau khi xác nhận + trừ kho xong và popup đã đóng. */
  onCompleted?: () => void;
}) {
  const { tokens } = useTheme();
  const flat = useFlatColors();
  const [savedVisit, setSavedVisit] = useState<VisitRecord | null>(null);
  const [visitDate, setVisitDate] = useState(todayDateOnly());
  const [reasonForVisit, setReasonForVisit] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [conclusion, setConclusion] = useState("");
  const [serviceFee, setServiceFee] = useState("0");
  const [revisitDate, setRevisitDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const createKeyRef = useRef<string | null>(null);
  const persistingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (closeTimerRef.current) clearTimeout(closeTimerRef.current); }, []);

  const [attachments, setAttachments] = useState<VisitAttachmentRecord[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [stagedPhotos, setStagedPhotos] = useState<{ uri: string; name: string; type: string }[]>([]);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);

  const [prescription, setPrescription] = useState<PrescriptionRecord | null>(null);
  const [prescriptionLoading, setPrescriptionLoading] = useState(false);
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [cols, setCols] = useState(DEFAULT_COLS);
  const colsRef = useRef(cols);
  colsRef.current = cols;
  useEffect(() => {
    AsyncStorage.getItem(COLS_KEY).then((raw) => { if (raw) { try { const saved = JSON.parse(raw) as Partial<Record<ColKey, unknown>>; const next = { ...DEFAULT_COLS }; for (const key of Object.keys(next) as ColKey[]) { const v = saved[key]; if (typeof v === "number" && Number.isFinite(v)) next[key] = Math.min(MAX_COL, Math.max(MIN_COL, v)); } setCols(next); } catch { /* bỏ qua */ } } }).catch(() => {});
  }, []);
  const resizeCol = (key: ColKey) => (width: number) => setCols((old) => ({ ...old, [key]: width }));
  const saveCols = () => { AsyncStorage.setItem(COLS_KEY, JSON.stringify(colsRef.current)).catch(() => {}); };
  const [medicineInfo, setMedicineInfo] = useState<Map<string, MedicineInfo>>(new Map());

  // FEFO: hộp thoại chọn vị trí/lô xuất kho khi xác nhận (giống website).
  const [fefoOpen, setFefoOpen] = useState(false);
  const [preview, setPreview] = useState<FefoPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [allocations, setAllocations] = useState<Record<string, Allocation[]>>({});
  const [dispensing, setDispensing] = useState(false);
  const [fefoError, setFefoError] = useState("");
  const completeKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setSavedVisit(initial);
    if (initial) {
      setVisitDate(initial.visitDate.slice(0, 10)); setReasonForVisit(initial.reasonForVisit); setSymptoms(initial.symptoms);
      setDiagnosis(initial.diagnosis); setConclusion(initial.conclusion); setServiceFee(String(initial.serviceFee)); setRevisitDate(initial.revisitDate ?? "");
    } else {
      setVisitDate(todayDateOnly()); setReasonForVisit(""); setSymptoms(""); setDiagnosis(""); setConclusion(""); setServiceFee("0"); setRevisitDate("");
    }
    setError(""); setSaving(false); setAttachments([]); setStagedPhotos([]); setPrescription(null); setPrescriptionLoading(false); setDraftLines([]); setFefoOpen(false); setPreview(null);
    createKeyRef.current = null; completeKeyRef.current = null;
  }, [visible, initial]);

  useEffect(() => {
    // Phiếu vừa tạo trong persistVisit tự nạp toa và ảnh của nó; bỏ qua để không ghi đè bằng bản rỗng cũ.
    // Không có phiếu để tải: xóa cờ đang tải còn sót từ lần mở trước (bị hủy giữa chừng thì finally không chạy), nếu không vòng quay sẽ kẹt mãi.
    if (!visible || !savedVisit || persistingRef.current) { setPrescriptionLoading(false); return; }
    let cancelled = false; // đổi/đóng phiếu trước khi tải xong thì bỏ kết quả
    listVisitAttachments(savedVisit.id).then((result) => { if (!cancelled) setAttachments(result.items); }).catch(() => {});
    setPrescriptionLoading(true);
    getPrescriptionForVisit(savedVisit.id)
      .then((result) => { if (!cancelled) setPrescription(result.item); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setPrescriptionLoading(false); });
    return () => { cancelled = true; };
  }, [visible, savedVisit?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mã thuốc + tồn hiện tại để hiển thị cạnh từng dòng toa (tải lại mỗi lần mở popup).
  useEffect(() => {
    if (!visible) return;
    loadMedicineInfo().then(setMedicineInfo).catch(() => {});
  }, [visible]);

  const locked = savedVisit !== null && (savedVisit.status !== "DRAFT" || (prescription !== null && prescription.status !== "DRAFT"));
  const lines: Line[] = savedVisit && prescription
    ? prescription.lines.map((l) => ({ key: l.id, medicineId: l.medicineId, medicineName: l.medicine.name, unitBase: l.unitBaseSnapshot, quantityBase: l.quantityBase, unitPrice: l.unitPriceSnapshot, externalPurchase: Boolean(l.externalPurchase), lineAmount: l.lineAmount }))
    : draftLines.map((l) => ({ ...l, lineAmount: l.externalPurchase ? 0 : l.quantityBase * l.unitPrice }));
  const total = lines.reduce((sum, line) => sum + line.lineAmount, 0);

  /**
   * Lưu thông tin khám (tạo mới hoặc cập nhật) + đồng bộ các dòng toa nháp và ảnh chọn trước.
   * Trả về null nếu không lưu được phiếu; `partial` khác rỗng nếu phiếu đã tạo nhưng có dòng thuốc/ảnh chưa lưu được.
   */
  async function persistVisit(): Promise<{ visit: VisitRecord; partial: string } | null> {
    setError("");
    const fee = Number(serviceFee);
    if (!Number.isInteger(fee) || fee < 0) { setError("Phí khám không hợp lệ."); return null; }
    if (fee % 1000 !== 0) { setError("Phí khám phải chia hết cho 1.000 VND."); return null; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) { setError("Chọn ngày khám."); return null; }
    if (revisitDate && revisitDate < visitDate) { setError("Ngày hẹn tái khám không được trước ngày khám."); return null; }
    const body = { patientId, visitDate, reasonForVisit: reasonForVisit.trim(), symptoms: symptoms.trim(), diagnosis: diagnosis.trim(), conclusion: conclusion.trim(), serviceFee: fee, revisitDate: revisitDate || null };
    try {
      if (savedVisit) {
        const result = await updateVisit(savedVisit.id, body);
        setSavedVisit(result.item);
        return { visit: result.item, partial: "" };
      }
      if (!createKeyRef.current) createKeyRef.current = generateIdempotencyKey();
      const result = await createVisit(body, createKeyRef.current);
      persistingRef.current = true; // chặn effect tải toa/ảnh chạy song song với việc thêm dòng
      setSavedVisit(result.item);
      let failed = "";
      for (const line of draftLines) {
        try { await addPrescriptionLine(result.item.id, { medicineId: line.medicineId, quantityBase: line.quantityBase, unitPrice: line.unitPrice, externalPurchase: line.externalPurchase }); }
        catch (cause) { failed = cause instanceof ApiRequestError ? cause.message : `Không thể lưu dòng "${line.medicineName}".`; }
      }
      setDraftLines([]);
      // Ảnh chọn trước khi lưu phiếu: tải lên ngay sau khi phiếu được tạo.
      if (stagedPhotos.length > 0) {
        const uploaded: VisitAttachmentRecord[] = [];
        for (const photo of stagedPhotos) {
          try { uploaded.push((await uploadVisitAttachment(result.item.id, photo)).item); }
          catch (cause) { failed = cause instanceof ApiRequestError ? cause.message : "Không thể tải một ảnh lên."; }
        }
        setAttachments(uploaded); setStagedPhotos([]);
      }
      try { setPrescription((await getPrescriptionForVisit(result.item.id)).item); }
      catch { failed = failed || "Đã tạo phiếu nhưng không tải lại được toa thuốc."; }
      persistingRef.current = false;
      if (failed) setError(failed);
      return { visit: result.item, partial: failed };
    } catch (cause) {
      persistingRef.current = false;
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể lưu phiếu khám.");
      return null;
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      const saved = await persistVisit();
      if (!saved) return;
      onChanged();
      // Có dòng thuốc/ảnh chưa lưu được: giữ popup mở để người dùng thấy lỗi và xử lý (phiếu đã tạo, đang ở chế độ sửa).
      if (!saved.partial) onClose();
    } finally { setSaving(false); }
  }

  // ---- Toa thuốc ----
  async function handleMedicinesPicked(selected: MedicineRecord[]) {
    if (!savedVisit) {
      setDraftLines((previous) => {
        const existing = new Set(previous.map((l) => l.medicineId));
        return [...previous, ...selected.filter((m) => !existing.has(m.id)).map((m) => ({ key: `${m.id}-${Date.now()}`, medicineId: m.id, medicineName: m.name, unitBase: m.unitBase, quantityBase: 1, unitPrice: m.price, externalPurchase: false }))];
      });
      return;
    }
    setError("");
    for (const medicine of selected) {
      try { setPrescription((await addPrescriptionLine(savedVisit.id, { medicineId: medicine.id, quantityBase: 1 })).item); }
      catch (cause) { setError(cause instanceof ApiRequestError ? cause.message : "Không thể thêm thuốc vào toa."); }
    }
  }

  async function patchLine(key: string, patch: { quantityBase?: number; unitPrice?: number; externalPurchase?: boolean }): Promise<boolean> {
    if (!savedVisit) {
      setDraftLines((previous) => previous.map((l) => (l.key === key ? { ...l, ...patch } : l)));
      return true;
    }
    const line = prescription?.lines.find((l) => l.id === key);
    if (!line) return false;
    setError("");
    try {
      const result = await updatePrescriptionLine(savedVisit.id, key, {
        medicineId: line.medicineId, quantityBase: patch.quantityBase ?? line.quantityBase, unitPrice: patch.unitPrice ?? line.unitPriceSnapshot,
        notes: line.notes, externalPurchase: patch.externalPurchase ?? Boolean(line.externalPurchase),
      });
      setPrescription(result.item);
      return true;
    } catch (cause) { setError(cause instanceof ApiRequestError ? cause.message : "Không thể cập nhật dòng thuốc."); return false; }
  }

  async function removeLine(key: string) {
    if (!savedVisit) { setDraftLines((previous) => previous.filter((l) => l.key !== key)); return; }
    setError("");
    try { setPrescription((await deletePrescriptionLine(savedVisit.id, key)).item); }
    catch (cause) { setError(cause instanceof ApiRequestError ? cause.message : "Không thể xóa dòng thuốc."); }
  }

  // ---- Ảnh ----
  function stageAsset(asset: ImagePickerAsset) {
    const photo = toUploadPhoto(asset);
    if (!savedVisit) { setStagedPhotos((previous) => [...previous, photo]); return; }
    setUploadingAttachment(true); setError("");
    uploadVisitAttachment(savedVisit.id, photo)
      .then((result) => { setAttachments((previous) => [...previous, result.item]); onChanged(); })
      .catch((cause) => setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải ảnh lên."))
      .finally(() => setUploadingAttachment(false));
  }
  async function pickFromLibrary() {
    const permission = await requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setError("Cần quyền truy cập thư viện ảnh."); return; }
    const result = await launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7, preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible });
    if (!result.canceled && result.assets[0]) stageAsset(result.assets[0]);
  }
  async function takePhoto() {
    const permission = await requestCameraPermissionsAsync();
    if (!permission.granted) { setError("Cần quyền camera."); return; }
    const result = await launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (!result.canceled && result.assets[0]) stageAsset(result.assets[0]);
  }
  async function removeAttachment(id: string) {
    if (!savedVisit) return;
    try { await deleteVisitAttachment(savedVisit.id, id); setAttachments((previous) => previous.filter((a) => a.id !== id)); onChanged(); }
    catch (cause) { setError(cause instanceof ApiRequestError ? cause.message : "Không thể xóa ảnh."); }
  }

  // ---- Xác nhận (hoàn thành + trừ kho) ----
  async function startConfirm() {
    if (saving || dispensing) return;
    setSaving(true);
    try {
      const persisted = await persistVisit();
      if (!persisted) return;
      if (persisted.partial) { onChanged(); return; } // không xác nhận khi toa còn thiếu dòng chưa lưu
      const saved = persisted.visit;
      const fresh = await getPrescriptionForVisit(saved.id);
      setPrescription(fresh.item);
      const stockLines = fresh.item.lines.filter((line) => !line.externalPurchase);
      completeKeyRef.current = generateIdempotencyKey();
      setFefoError(""); setPreview(null); setAllocations({});
      if (stockLines.length === 0) { setFefoOpen(true); return; } // chỉ chốt phiếu, không trừ kho
      setFefoOpen(true); setPreviewLoading(true);
      try {
        const result = await previewPrescription(saved.id);
        setPreview(result.preview);
        const next: Record<string, Allocation[]> = {};
        for (const line of result.preview.lines) next[line.lineId] = line.allocations.map((a) => ({ stockId: a.stockId, quantityBase: a.quantityBase }));
        setAllocations(next);
      } catch (cause) {
        setFefoError(cause instanceof ApiRequestError ? cause.message : "Không thể kiểm tra tồn kho.");
      } finally { setPreviewLoading(false); }
    } finally { setSaving(false); }
  }

  function allocatedTotal(lineId: string) { return (allocations[lineId] ?? []).reduce((sum, a) => sum + (a.quantityBase || 0), 0); }
  const previewBlocked = Boolean(preview && (!preview.fullyAvailable || preview.lines.some((line) => allocatedTotal(line.lineId) !== line.quantityRequestedBase)));
  const stockLineCount = prescription?.lines.filter((line) => !line.externalPurchase).length ?? 0;
  const confirmDisabled = previewLoading || dispensing || (stockLineCount > 0 && (!preview || previewBlocked));

  function setAllocationQty(lineId: string, stockId: string, quantityBase: number) {
    setAllocations((current) => ({ ...current, [lineId]: (current[lineId] ?? []).map((a) => (a.stockId === stockId ? { ...a, quantityBase } : a)) }));
  }
  function addAllocation(lineId: string, stockId: string) {
    setAllocations((current) => (current[lineId] ?? []).some((a) => a.stockId === stockId) ? current : { ...current, [lineId]: [...(current[lineId] ?? []), { stockId, quantityBase: 0 }] });
  }
  function removeAllocation(lineId: string, stockId: string) {
    setAllocations((current) => ({ ...current, [lineId]: (current[lineId] ?? []).filter((a) => a.stockId !== stockId) }));
  }

  async function confirmComplete() {
    if (!savedVisit || confirmDisabled || !completeKeyRef.current) return;
    setDispensing(true); setFefoError("");
    try {
      const payload = preview ? preview.lines.flatMap((line) => (allocations[line.lineId] ?? []).filter((a) => a.quantityBase > 0).map((a) => ({ lineId: line.lineId, stockId: a.stockId, quantityBase: a.quantityBase }))) : [];
      await completeVisit(savedVisit.id, completeKeyRef.current, payload);
      onChanged();
      // iOS không đóng được hai Modal lồng nhau cùng lúc (để lại tấm trắng): đóng hộp thoại FEFO trước,
      // đợi hiệu ứng đóng xong rồi mới đóng popup phiếu khám.
      setFefoOpen(false);
      closeTimerRef.current = setTimeout(() => { onClose(); onCompleted?.(); }, 450);
    } catch (cause) {
      setFefoError(cause instanceof ApiRequestError ? cause.message : "Không thể hoàn thành phiếu khám.");
    } finally { setDispensing(false); }
  }

  // ---- Giao diện ----
  const field = [styles.input, { borderColor: tokens.inputBorder, color: tokens.text }];
  const area = [...field, styles.textArea];
  const readOnly = (label: string, value: string, half = false) => (
    <View style={half ? styles.fieldHalf : styles.fieldWide}>
      <Text style={[styles.fieldLabel, { color: tokens.muted }]}>{label}</Text>
      <Text style={[styles.fieldValue, { color: value ? tokens.text : tokens.muted }]}>{value || "—"}</Text>
    </View>
  );
  const status = savedVisit?.status;
  const statusColor = status === "CONFIRMED" ? "#16A34A" : status === "CANCELLED" ? "#DC2626" : flat.warning;
  const statusLabel = status === "CONFIRMED" ? "Đã hoàn thành" : status === "CANCELLED" ? "Đã hủy" : "Nháp";
  const pill = (label: string, onPress: () => void, tone: "solid" | "soft", options?: { disabled?: boolean; loading?: boolean }) => (
    <Pressable key={label} disabled={options?.disabled} onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => [styles.pill, { backgroundColor: tone === "solid" ? flat.accent : `${flat.accent}22` }, options?.disabled && styles.disabled, pressed && styles.pressed]}>
      {options?.loading ? <ActivityIndicator color={tone === "solid" ? flat.onAccent : flat.accent} /> : <Text style={[styles.pillText, { color: tone === "solid" ? flat.onAccent : flat.accent }]}>{label}</Text>}
    </Pressable>
  );

  function renderAllocationEditor(line: FefoPreviewLine) {
    const current = allocations[line.lineId] ?? [];
    const sum = allocatedTotal(line.lineId);
    const matched = sum === line.quantityRequestedBase;
    const used = new Set(current.map((a) => a.stockId));
    const addable = line.availableCandidates.filter((c) => !used.has(c.stockId));
    return (
      <View key={line.lineId} style={[styles.fefoLine, { borderBottomColor: flat.line }]}>
        <View style={styles.fefoHead}>
          <Text style={[styles.lineTitle, { color: tokens.text }]}>{line.medicineName}</Text>
          <Text style={{ color: matched ? "#16A34A" : "#DC2626", fontWeight: "800", fontVariant: ["tabular-nums"] }}>{sum}/{line.quantityRequestedBase}</Text>
        </View>
        {!line.fullyAvailable ? <Text style={[styles.shortage, { color: tokens.danger }]}>Thiếu {line.shortageBase} đơn vị trong kho. Nhập thêm kho hoặc tích "Mua ngoài" cho dòng này.</Text> : null}
        {current.length === 0 ? <Text style={[styles.hint, { color: tokens.muted }]}>Chưa có lô nào được chọn</Text> : null}
        {current.map((a) => {
          const candidate = line.availableCandidates.find((c) => c.stockId === a.stockId);
          return (
            <View key={a.stockId} style={styles.allocRow}>
              <View style={styles.flex1}>
                <Text style={[styles.allocLoc, { color: tokens.text }]}>{candidate?.locationCode ?? "—"}</Text>
                <Text style={[styles.hint, { color: tokens.muted }]}>Lô {candidate?.lotNumber ?? "—"} · HSD {candidate?.expiryDate ? formatDateOnly(candidate.expiryDate) : "—"} · Tồn {candidate?.qtyOnHand ?? 0}</Text>
              </View>
              <TextInput
                value={String(a.quantityBase)} keyboardType="numeric"
                onChangeText={(text) => { const n = Math.min(Number(text.replace(/[^\d]/g, "")) || 0, candidate?.qtyOnHand ?? 0); setAllocationQty(line.lineId, a.stockId, n); }}
                style={[styles.allocInput, { borderBottomColor: tokens.inputBorder, color: tokens.text }]} accessibilityLabel="Số lượng lấy"
              />
              <Pressable onPress={() => removeAllocation(line.lineId, a.stockId)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Bỏ lô"><Trash2 size={18} color={tokens.danger} /></Pressable>
            </View>
          );
        })}
        {addable.length > 0 ? (
          <View style={styles.chips}>
            {addable.map((c) => <FilterChip key={c.stockId} label={`+ ${c.locationCode} · Lô ${c.lotNumber} · Tồn ${c.qtyOnHand}`} selected={false} onPress={() => addAllocation(line.lineId, c.stockId)} />)}
          </View>
        ) : null}
      </View>
    );
  }

  const externalCount = prescription?.lines.filter((line) => line.externalPurchase).length ?? 0;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
        <View style={styles.header}>
          <View style={[styles.titleBadge, { backgroundColor: `${flat.accent}22` }]}><Stethoscope size={18} color={flat.accent} /></View>
          <View style={styles.flex1}>
            <Text style={[styles.title, { color: tokens.text }]} numberOfLines={1}>{savedVisit ? savedVisit.visitCode : "Thêm phiếu khám"}</Text>
            <Text style={[styles.subtitle, { color: tokens.muted }]} numberOfLines={1}>{patientName}</Text>
          </View>
          {savedVisit ? <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text> : null}
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" hitSlop={8}><X size={22} color={tokens.muted} /></Pressable>
        </View>

        <ScrollView style={styles.flex1} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {error ? <View style={[styles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}

          <GroupTitle title="Thông tin khám" first />
          {locked ? (
            <View style={styles.fieldGrid}>
              {readOnly("Ngày khám", formatDateOnly(visitDate), true)}{readOnly("Phí khám", formatVnd(Number(serviceFee) || 0), true)}
              {readOnly("Lý do khám", reasonForVisit)}{readOnly("Mô tả bệnh", symptoms)}{readOnly("Chẩn đoán", diagnosis)}{readOnly("Kết luận", conclusion)}
              {readOnly("Ngày hẹn tái khám", revisitDate ? formatDateOnly(revisitDate) : "")}
            </View>
          ) : (
            <>
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={[styles.label, { color: tokens.muted }]}>Ngày khám <Text style={{ color: tokens.danger }}>*</Text></Text>
                  <DateField variant="underline" value={visitDate} onChange={setVisitDate} />
                </View>
                <View style={styles.flex1}>
                  <Text style={[styles.label, { color: tokens.muted }]}>Phí khám (VND)</Text>
                  <TextInput value={serviceFee} onChangeText={setServiceFee} keyboardType="numeric" style={field} />
                </View>
              </View>
              <Text style={[styles.label, { color: tokens.muted }]}>Lý do khám</Text>
              <TextInput value={reasonForVisit} onChangeText={setReasonForVisit} maxLength={5000} multiline placeholder="Lý do bệnh nhân đến khám" placeholderTextColor={tokens.placeholder} style={area} />
              <Text style={[styles.label, { color: tokens.muted }]}>Mô tả bệnh</Text>
              <TextInput value={symptoms} onChangeText={setSymptoms} maxLength={5000} multiline placeholder="Triệu chứng, diễn biến" placeholderTextColor={tokens.placeholder} style={area} />
              <Text style={[styles.label, { color: tokens.muted }]}>Chẩn đoán</Text>
              <TextInput value={diagnosis} onChangeText={setDiagnosis} maxLength={5000} multiline placeholder="Chẩn đoán" placeholderTextColor={tokens.placeholder} style={area} />
              <Text style={[styles.label, { color: tokens.muted }]}>Kết luận</Text>
              <TextInput value={conclusion} onChangeText={setConclusion} maxLength={5000} multiline placeholder="Kết luận" placeholderTextColor={tokens.placeholder} style={area} />
              <View style={styles.labelRow}>
                <Text style={[styles.label, { color: tokens.muted }]}>Ngày hẹn tái khám</Text>
                {revisitDate ? <Pressable onPress={() => setRevisitDate("")} hitSlop={8}><Text style={{ color: tokens.danger, fontSize: 12 }}>Xóa</Text></Pressable> : null}
              </View>
              <DateField variant="underline" value={revisitDate} onChange={setRevisitDate} />
              <View style={styles.chips}>
                <FilterChip label="1 tuần" selected={false} onPress={() => setRevisitDate(addCalendarDays(visitDate || todayDateOnly(), 7))} />
                <FilterChip label="2 tuần" selected={false} onPress={() => setRevisitDate(addCalendarDays(visitDate || todayDateOnly(), 14))} />
                <FilterChip label="1 tháng" selected={false} onPress={() => setRevisitDate(addCalendarMonths(visitDate || todayDateOnly(), 1))} />
              </View>
            </>
          )}

          <GroupTitle
            title="Ảnh & tệp đính kèm"
            right={!locked ? (
              <View style={styles.iconRow}>
                <Pressable disabled={uploadingAttachment} onPress={() => void takePhoto()} accessibilityRole="button" accessibilityLabel="Chụp ảnh" style={[styles.iconPill, { backgroundColor: `${flat.accent}22` }]}><Camera size={18} color={flat.accent} /></Pressable>
                <Pressable disabled={uploadingAttachment} onPress={() => void pickFromLibrary()} accessibilityRole="button" accessibilityLabel="Chọn ảnh" style={[styles.iconPill, { backgroundColor: `${flat.accent}22` }]}>
                  {uploadingAttachment ? <ActivityIndicator color={flat.accent} /> : <ImageIcon size={18} color={flat.accent} />}
                </Pressable>
              </View>
            ) : undefined}
          />
          {attachments.length === 0 && stagedPhotos.length === 0 ? <Text style={[styles.hint, { color: tokens.muted, paddingVertical: 8 }]}>Chưa có ảnh đính kèm.</Text> : null}
          {attachments.length > 0 || stagedPhotos.length > 0 ? (
            <View style={styles.attachmentGrid}>
              {stagedPhotos.map((photo, index) => (
                <View key={`${photo.uri}-${index}`}>
                  <Image source={{ uri: photo.uri }} style={styles.attachmentThumb} />
                  <Pressable onPress={() => setStagedPhotos((previous) => previous.filter((_, i) => i !== index))} style={[styles.attachmentRemove, { backgroundColor: tokens.surface }]} accessibilityRole="button" accessibilityLabel="Bỏ ảnh"><X size={14} color={tokens.danger} /></Pressable>
                </View>
              ))}
              {attachments.map((att, index) => (
                <View key={att.id}>
                  <Pressable onPress={() => setGalleryIndex(index)} accessibilityRole="button" accessibilityLabel="Xem ảnh">
                    <AuthImage path={getVisitAttachmentPath(savedVisit!.id, att.id, true)} style={styles.attachmentThumb} />
                  </Pressable>
                  {!locked ? (
                    <Pressable onPress={() => void removeAttachment(att.id)} style={[styles.attachmentRemove, { backgroundColor: tokens.surface }]} accessibilityRole="button" accessibilityLabel="Xóa ảnh"><X size={14} color={tokens.danger} /></Pressable>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          <GroupTitle
            title="Toa thuốc"
            right={!locked ? (
              <Pressable onPress={() => setPickerVisible(true)} accessibilityRole="button" accessibilityLabel="Thêm thuốc" style={[styles.addButton, { backgroundColor: `${flat.accent}22` }]}>
                <Plus size={20} color={flat.accent} />
              </Pressable>
            ) : undefined}
          />
          {prescriptionLoading ? <ActivityIndicator color={flat.accent} style={styles.loader} />
          : lines.length === 0 ? <Text style={[styles.hint, { color: tokens.muted, paddingVertical: 8 }]}>{locked ? "Phiếu không có thuốc." : "Chưa kê thuốc nào. Bấm + để thêm."}</Text>
          : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} nestedScrollEnabled>
                <View>
                  <View style={[styles.tHeader, { borderBottomColor: flat.line }]}>
                    <View style={styles.colCheck}>{!locked ? <Text style={[styles.tHeadText, { color: tokens.muted }]} numberOfLines={1}>Ngoài</Text> : null}</View>
                    <ColHeader label="Thuốc" width={cols.name} onResize={resizeCol("name")} onEnd={saveCols} color={tokens.muted} />
                    <ColHeader label="Đơn giá" width={cols.price} onResize={resizeCol("price")} onEnd={saveCols} color={tokens.muted} />
                    <ColHeader label="SL" width={cols.qty} onResize={resizeCol("qty")} onEnd={saveCols} color={tokens.muted} />
                    {!locked ? <View style={styles.colAction} /> : null}
                  </View>
                  {lines.map((line) => {
                    const info = medicineInfo.get(line.medicineId);
                    const stock = info?.usableQty;
                    const short = !line.externalPurchase && stock !== undefined && line.quantityBase > stock;
                    return (
                      <View key={line.key} style={[styles.tRow, { borderBottomColor: flat.line }]}>
                        <View style={styles.colCheck}>
                          {!locked ? (
                            <Pressable onPress={() => void patchLine(line.key, { externalPurchase: !line.externalPurchase })} hitSlop={10} accessibilityRole="checkbox" accessibilityLabel={`Mua ngoài: ${line.medicineName}`} accessibilityState={{ checked: line.externalPurchase }}
                              style={[styles.checkbox, { borderColor: line.externalPurchase ? flat.accent : tokens.inputBorder, backgroundColor: line.externalPurchase ? flat.accent : "transparent" }]}>
                              {line.externalPurchase ? <Check size={11} color={flat.onAccent} strokeWidth={3.5} /> : null}
                            </Pressable>
                          ) : null}
                        </View>
                        <View style={{ width: cols.name, paddingRight: 8 }}>
                          <Text style={[styles.lineTitle, { color: tokens.text }]}>{line.medicineName}</Text>
                          <Text style={[styles.tSub, { color: tokens.muted }]}>
                            {info?.barcode || "—"} · <Text style={{ color: short ? tokens.danger : tokens.muted, fontWeight: short ? "700" : "400" }}>Tồn {stock === undefined ? "—" : fmt(stock)}</Text>
                          </Text>
                          {line.externalPurchase ? <Text style={[styles.tSub, { color: flat.accent, fontWeight: "700" }]}>Mua ngoài</Text> : null}
                        </View>
                        <View style={{ width: cols.price, paddingRight: 8 }}>
                          {locked ? <Text style={[styles.tCell, { color: line.externalPurchase ? tokens.muted : tokens.text, textAlign: "right" }]}>{line.externalPurchase ? "—" : fmt(line.unitPrice)}</Text>
                            : <SpinInput value={line.unitPrice} step={100} min={0} onChange={(value) => patchLine(line.key, { unitPrice: value })} />}
                        </View>
                        <View style={{ width: cols.qty, paddingRight: 8 }}>
                          {locked ? <Text style={[styles.tCell, { color: tokens.text, textAlign: "right" }]}>{fmt(line.quantityBase)} {line.unitBase}</Text>
                            : <SpinInput value={line.quantityBase} step={1} min={1} onChange={(value) => patchLine(line.key, { quantityBase: value })} />}
                        </View>
                        {!locked ? (
                          <Pressable onPress={() => void removeLine(line.key)} accessibilityRole="button" accessibilityLabel="Xóa dòng thuốc" hitSlop={8} style={styles.colAction}><Trash2 size={18} color={tokens.danger} /></Pressable>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            </>
          )}

          <View style={[styles.totalBox, { borderTopColor: flat.line }]}>
            <View style={styles.totalRow}>
              <Text style={[styles.hint, { color: tokens.muted }]}>Tiền thuốc{externalCount > 0 ? " (không gồm mua ngoài)" : ""}</Text>
              <Text style={[styles.totalSub, { color: tokens.text }]}>{formatVnd(total)}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={[styles.hint, { color: tokens.muted }]}>Phí khám</Text>
              <Text style={[styles.totalSub, { color: tokens.text }]}>{formatVnd(Number(serviceFee) || 0)}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={[styles.grandLabel, { color: tokens.text }]}>Tổng tiền</Text>
              <Text style={[styles.totalValue, { color: flat.accent }]}>{formatVnd(total + (Number(serviceFee) || 0))}</Text>
            </View>
          </View>
        </ScrollView>

        {!locked ? (
          <View style={[styles.footer, { borderTopColor: flat.line, backgroundColor: tokens.background }]}>
            {pill("Lưu", () => void handleSave(), "soft", { disabled: saving || dispensing, loading: saving && !fefoOpen })}
            {pill("Xác nhận", () => void startConfirm(), "solid", { disabled: saving || dispensing })}
          </View>
        ) : null}
      </SafeAreaView>

      <MedicinePickerModal visible={pickerVisible} onConfirm={(selected) => { setPickerVisible(false); void handleMedicinesPicked(selected); }} onClose={() => setPickerVisible(false)} />
      <ImageGalleryModal
        visible={galleryIndex !== null}
        images={savedVisit ? attachments.map((att) => ({ key: att.id, path: getVisitAttachmentPath(savedVisit.id, att.id, false) })) : []}
        startIndex={galleryIndex ?? 0} onClose={() => setGalleryIndex(null)}
      />

      <Modal visible={fefoOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { if (!dispensing) setFefoOpen(false); }}>
        <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
          <View style={styles.header}>
            <View style={[styles.titleBadge, { backgroundColor: `${flat.accent}22` }]}><Check size={18} color={flat.accent} /></View>
            <View style={styles.flex1}>
              <Text style={[styles.title, { color: tokens.text }]}>Xác nhận xuất kho</Text>
              <Text style={[styles.subtitle, { color: tokens.muted }]} numberOfLines={1}>{[savedVisit?.visitCode, patientName].filter(Boolean).join(" · ")}</Text>
            </View>
            <Pressable disabled={dispensing} onPress={() => setFefoOpen(false)} accessibilityRole="button" accessibilityLabel="Đóng" hitSlop={8}><X size={22} color={tokens.muted} /></Pressable>
          </View>
          <ScrollView style={styles.flex1} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {fefoError ? <View style={[styles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{fefoError}</Text></View> : null}
            {externalCount > 0 ? <Text style={[styles.hint, { color: tokens.muted, marginBottom: 8 }]}>{externalCount} dòng thuốc mua ngoài: giữ trong toa, không trừ kho và không tính tiền.</Text> : null}
            {stockLineCount === 0 ? <Text style={[styles.fieldValue, { color: tokens.text }]}>Toa không có thuốc cần trừ kho. Xác nhận chỉ chốt phiếu khám.</Text>
            : previewLoading ? <ActivityIndicator color={flat.accent} style={styles.loader} />
            : preview ? (
              <>
                <Text style={[styles.hint, { color: tokens.muted, marginBottom: 4 }]}>Đề xuất vị trí xuất kho theo FEFO (hạn dùng gần nhất trước). Bạn có thể đổi lô hoặc số lượng lấy.</Text>
                {preview.lines.map(renderAllocationEditor)}
              </>
            ) : null}
          </ScrollView>
          <View style={[styles.footer, { borderTopColor: flat.line, backgroundColor: tokens.background }]}>
            {pill("Đóng", () => setFefoOpen(false), "soft", { disabled: dispensing })}
            {pill(dispensing ? "" : "Xác nhận & trừ kho", () => void confirmComplete(), "solid", { disabled: confirmDisabled, loading: dispensing })}
          </View>
        </SafeAreaView>
      </Modal>
    </Modal>
  );
}

/** Tiêu đề cột có tay nắm ở mép phải: kéo để đổi độ rộng cột. */
function ColHeader({ label, width, onResize, onEnd, color }: { label: string; width: number; onResize: (width: number) => void; onEnd: () => void; color: string }) {
  const widthRef = useRef(width);
  widthRef.current = width;
  const startRef = useRef(width);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { startRef.current = widthRef.current; },
    onPanResponderMove: (_, gesture) => onResize(Math.min(MAX_COL, Math.max(MIN_COL, startRef.current + gesture.dx))),
    onPanResponderRelease: onEnd,
    onPanResponderTerminate: onEnd,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  return (
    <View style={{ width, justifyContent: "center", paddingRight: 8 }}>
      <Text style={[styles.tHeadText, { color }]} numberOfLines={1}>{label}</Text>
      <View {...responder.panHandlers} style={styles.resizeHandle} accessibilityLabel={`Kéo để đổi độ rộng cột ${label}`}>
        <View style={[styles.resizeBar, { backgroundColor: color }]} />
      </View>
    </View>
  );
}

/** Ô nhập số chỉ gạch chân, có cặp mũi tên lên/xuống (bước step), ngăn cách hàng nghìn; chỉ gửi khi bấm mũi tên hoặc nhập xong. */
function SpinInput({ value, step, min, onChange }: { value: number; step: number; min: number; onChange: (value: number) => void | boolean | Promise<void | boolean> }) {
  const { tokens } = useTheme();
  const flat = useFlatColors();
  const [text, setText] = useState(fmt(value));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setText(fmt(value)); }, [value]);
  // Một yêu cầu cập nhật tại một thời điểm: bấm nhanh không gửi hai lần từ cùng giá trị cũ; lỗi thì trả ô về giá trị đã lưu.
  const commit = async (next: number) => {
    if (busy) return;
    const safe = Math.max(min, ROUND(next));
    setText(fmt(safe));
    if (safe === value) return;
    setBusy(true);
    try { if ((await onChange(safe)) === false) setText(fmt(value)); } catch { setText(fmt(value)); } finally { setBusy(false); }
  };
  const onType = (t: string) => { const digits = t.replace(/[^\d]/g, ""); setText(digits ? fmt(Number(digits)) : ""); };
  return (
    <View style={[styles.spin, { borderBottomColor: tokens.inputBorder }, busy && styles.disabled]}>
      <TextInput
        value={text} onChangeText={onType} keyboardType="numeric" editable={!busy}
        onEndEditing={() => void commit(Number(text.replace(/[^\d]/g, "")) || min)} style={[styles.spinInput, { color: tokens.text }]}
      />
      <View style={styles.spinArrows}>
        <Pressable onPress={() => void commit(value + step)} disabled={busy} hitSlop={{ top: 6, bottom: 0, left: 6, right: 6 }} accessibilityRole="button" accessibilityLabel={`Tăng ${step}`} style={styles.spinArrow}>
          <ChevronUp size={13} color={flat.accent} strokeWidth={3} />
        </Pressable>
        <Pressable onPress={() => void commit(value - step)} disabled={busy || value - step < min} hitSlop={{ top: 0, bottom: 6, left: 6, right: 6 }} accessibilityRole="button" accessibilityLabel={`Giảm ${step}`} style={[styles.spinArrow, value - step < min && styles.disabled]}>
          <ChevronDown size={13} color={flat.accent} strokeWidth={3} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex1: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingVertical: 16 },
  titleBadge: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 18, fontWeight: "800" },
  subtitle: { fontSize: 12, marginTop: 1 },
  statusText: { fontSize: 13, fontWeight: "700" },
  body: { paddingHorizontal: 20, paddingBottom: 24, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 },
  label: { fontSize: 12, marginTop: 14, marginBottom: 4 },
  labelRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  input: { minHeight: 40, borderBottomWidth: 1, fontSize: 16, paddingVertical: 6 },
  textArea: { minHeight: 48, textAlignVertical: "top" },
  twoCol: { flexDirection: "row", gap: 16 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 10 },
  fieldGrid: { flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 16, paddingTop: 4 },
  fieldHalf: { width: "47%", flexGrow: 1, gap: 4 },
  fieldWide: { width: "100%", gap: 4 },
  fieldLabel: { fontSize: 12 },
  fieldValue: { fontSize: 16, fontWeight: "500" },
  hint: { fontSize: 12 },
  loader: { paddingVertical: 12 },
  iconRow: { flexDirection: "row", gap: 8 },
  iconPill: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  addButton: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  tHeader: { flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 6, borderBottomWidth: 1 },
  tHeadText: { fontSize: 11, fontWeight: "700" },
  tRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 10, borderBottomWidth: 1 },
  tSub: { fontSize: 11, marginTop: 1 },
  tCell: { fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] },
  colCheck: { width: 40, alignItems: "flex-start" },
  resizeHandle: { position: "absolute", right: -6, top: -8, bottom: -8, width: 18, alignItems: "center", justifyContent: "center" },
  resizeBar: { width: 2, height: 14, borderRadius: 1, opacity: 0.45 },
  colAction: { width: 24, alignItems: "flex-end" },
  spin: { flexDirection: "row", alignItems: "center", borderBottomWidth: 1, height: 34 },
  spinInput: { flex: 1, minWidth: 0, paddingHorizontal: 2, fontSize: 14, fontVariant: ["tabular-nums"], textAlign: "right" },
  spinArrows: { width: 22, height: "100%", justifyContent: "center" },
  spinArrow: { flex: 1, alignItems: "center", justifyContent: "center" },
  lineRow: { paddingVertical: 12, borderBottomWidth: 1, gap: 8 },
  lineTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  lineTitle: { flex: 1, fontSize: 14, fontWeight: "700" },
  checkbox: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  totalBox: { marginTop: 14, paddingTop: 6, borderTopWidth: 1 },
  totalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 8 },
  totalSub: { fontSize: 14, fontWeight: "600", fontVariant: ["tabular-nums"] },
  grandLabel: { fontSize: 15, fontWeight: "800" },
  totalValue: { fontSize: 18, fontWeight: "800", fontVariant: ["tabular-nums"] },
  attachmentGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingTop: 8 },
  attachmentThumb: { width: 72, height: 72, borderRadius: 12 },
  attachmentRemove: { position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", elevation: 2, shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
  fefoLine: { paddingVertical: 14, borderBottomWidth: 1, gap: 8 },
  fefoHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  shortage: { fontSize: 12, fontWeight: "600" },
  allocRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  allocLoc: { fontSize: 14, fontWeight: "700" },
  allocInput: { width: 64, minHeight: 36, borderBottomWidth: 1, textAlign: "center", fontSize: 16, fontVariant: ["tabular-nums"] },
  footer: { flexDirection: "row", gap: 10, padding: 12, borderTopWidth: 1 },
  pill: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  pillText: { fontSize: 14, fontWeight: "800" },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.9 },
});
