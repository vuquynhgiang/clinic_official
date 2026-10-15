import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, requestMediaLibraryPermissionsAsync, type ImagePickerAsset } from "expo-image-picker";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { generateIdempotencyKey } from "../../../lib/inventory-documents-api";
import { getPatient, type PatientRecord } from "../../../lib/patients-api";
import { createVisit, updateVisit, listVisitsForPatient, type VisitRecord } from "../../../lib/visits-api";
import {
  addPrescriptionLine,
  deletePrescriptionLine,
  completeVisit,
  getPrescriptionForVisit,
  previewPrescription,
  updatePrescriptionLine,
  type FefoPreviewResult,
  type PrescriptionRecord,
} from "../../../lib/prescriptions-api";
import {
  deleteVisitAttachment,
  getVisitAttachmentPath,
  listVisitAttachments,
  uploadVisitAttachment,
  type VisitAttachmentRecord,
} from "../../../lib/visit-attachments-api";
import { Card } from "../../../components/ui/card";
import { Badge } from "../../../components/ui/badge";
import { AuthImage } from "../../../components/ui/auth-image";
import { DateField } from "../../../components/inventory/date-field";
import { MedicinePickerModal } from "../../../components/shared/medicine-picker-modal";
import type { MedicineRecord } from "../../../lib/medicines-api";

function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
function addCalendarDays(dateOnly: string, days: number): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  const result = new Date(Date.UTC(y, m - 1, d + days));
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, "0")}-${String(result.getUTCDate()).padStart(2, "0")}`;
}
function addCalendarMonths(dateOnly: string, months: number): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  const result = new Date(Date.UTC(y, m - 1 + months, d));
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, "0")}-${String(result.getUTCDate()).padStart(2, "0")}`;
}

function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}
function formatBirth(patient: PatientRecord) {
  if (patient.birthDate) return formatDateOnly(patient.birthDate);
  return patient.birthYear ? `Năm ${patient.birthYear}` : "Chưa cập nhật ngày sinh";
}
function formatVnd(value: number) {
  return `${value.toLocaleString("vi-VN")} đ`;
}

export default function PatientDetailScreen() {
  const { id, visitId: deepLinkVisitId } = useLocalSearchParams<{ id: string; visitId?: string }>();
  const deepLinkHandledRef = useRef(false);
  const { tokens } = useTheme();

  const [patient, setPatient] = useState<PatientRecord | null>(null);
  const [patientLoading, setPatientLoading] = useState(true);
  const [patientError, setPatientError] = useState("");

  const [visits, setVisits] = useState<VisitRecord[] | null>(null);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [visitsError, setVisitsError] = useState("");
  const [expandedVisitId, setExpandedVisitId] = useState<string | null>(null);
  const [attachmentsByVisit, setAttachmentsByVisit] = useState<Map<string, VisitAttachmentRecord[]>>(new Map());
  const [previewAttachment, setPreviewAttachment] = useState<{ visitId: string; attachmentId: string } | null>(null);

  function toggleExpandVisit(visitId: string) {
    const next = expandedVisitId === visitId ? null : visitId;
    setExpandedVisitId(next);
    if (next && !attachmentsByVisit.has(next)) {
      listVisitAttachments(next)
        .then((result) => setAttachmentsByVisit((previous) => new Map(previous).set(next, result.items)))
        .catch(() => {});
    }
  }

  const [visitFormVisible, setVisitFormVisible] = useState(false);
  const [editingVisit, setEditingVisit] = useState<VisitRecord | null>(null);
  function openCreateVisit() { setEditingVisit(null); setVisitFormVisible(true); }
  function openEditVisit(visit: VisitRecord) { setEditingVisit(visit); setVisitFormVisible(true); }
  function handleVisitSaved(visit: VisitRecord) {
    setVisits((previous) => {
      if (!previous) return [visit];
      const index = previous.findIndex((v) => v.id === visit.id);
      if (index === -1) return [visit, ...previous];
      const next = [...previous];
      next[index] = visit;
      return next;
    });
  }

  useEffect(() => {
    let cancelled = false;
    setPatientLoading(true); setPatientError("");
    getPatient(id)
      .then((result) => { if (!cancelled) setPatient(result.item); })
      .catch((cause) => { if (!cancelled) setPatientError(cause instanceof ApiRequestError ? cause.message : "Không thể tải thông tin bệnh nhân."); })
      .finally(() => { if (!cancelled) setPatientLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  const ensureVisitsLoaded = useCallback(async () => {
    if (visits !== null || visitsLoading || !patient) return;
    setVisitsLoading(true); setVisitsError("");
    try {
      const result = await listVisitsForPatient(patient.id);
      setVisits(result);
    } catch (cause) {
      setVisitsError(cause instanceof ApiRequestError ? cause.message : "Không thể tải hồ sơ bệnh.");
    } finally {
      setVisitsLoading(false);
    }
  }, [patient, visits, visitsLoading]);

  // Không còn tách tab nữa — tải Hồ sơ bệnh ngay khi có patient, hiện liền bên dưới
  // group Thông tin chung trong cùng 1 màn cuộn.
  useEffect(() => {
    if (!patient) return;
    void ensureVisitsLoaded();
  }, [patient, ensureVisitsLoaded]);

  // Điều hướng từ tab Nhắc hẹn (calendar) kèm ?visitId= — tự mở đúng phiếu khám đó
  // ở chế độ sửa ngay khi danh sách lượt khám tải xong.
  useEffect(() => {
    if (!deepLinkVisitId || deepLinkHandledRef.current || !visits) return;
    const match = visits.find((v) => v.id === deepLinkVisitId);
    if (match) {
      deepLinkHandledRef.current = true;
      openEditVisit(match);
    }
  }, [deepLinkVisitId, visits]);

  // edges=bottom: màn hình này nằm trong Stack (patients/_layout.tsx) đã có header riêng
  // xử lý safe-area-top; thêm top ở đây gây khoảng trống kép phía trên.
  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={[styles.sectionLabel, { color: tokens.text }]}>Thông tin chung</Text>
        {patientLoading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
        : patientError ? <Text style={{ color: tokens.danger }}>{patientError}</Text>
        : patient ? (
          <Card>
            <View style={styles.infoHeaderRow}>
              <Text style={[styles.patientName, { color: tokens.text }]}>{patient.fullName}</Text>
              <Badge label={patient.active ? "Đang theo dõi" : "Ngừng theo dõi"} tone={patient.active ? "success" : "danger"} />
            </View>
            <InfoRow label="Mã hồ sơ" value={patient.patientCode} tokens={tokens} />
            <InfoRow label="Giới tính" value={patient.gender} tokens={tokens} />
            <InfoRow label="Ngày sinh" value={formatBirth(patient)} tokens={tokens} />
            <InfoRow label="Số điện thoại" value={patient.phoneRaw || "Chưa có SĐT"} tokens={tokens} />
            <InfoRow label="Địa chỉ" value={[patient.address, patient.ward?.name, patient.province?.name].filter(Boolean).join(", ") || "Chưa có địa chỉ"} tokens={tokens} />
            {patient.notes ? <InfoRow label="Ghi chú" value={patient.notes} tokens={tokens} /> : null}
          </Card>
        ) : null}

        <View style={[styles.sectionHeader, { marginTop: 20 }]}>
          <Text style={[styles.sectionLabel, { color: tokens.text }]}>Hồ sơ bệnh</Text>
          <Pressable disabled={!patient} onPress={openCreateVisit} accessibilityRole="button" accessibilityLabel="Thêm lượt khám">
            <Ionicons name="add-circle-outline" size={24} color={tokens.primary} />
          </Pressable>
        </View>
        {visitsLoading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
        : visitsError ? <Text style={{ color: tokens.danger }}>{visitsError}</Text>
        : !visits || visits.length === 0 ? <Text style={[styles.empty, { color: tokens.muted }]}>Chưa có lượt khám nào.</Text>
        : visits.map((visit, index) => {
            const visitNumber = visits.length - index;
            const expanded = expandedVisitId === visit.id;
            const attachments = attachmentsByVisit.get(visit.id) ?? [];
            return (
              <Pressable key={visit.id} onPress={() => toggleExpandVisit(visit.id)}>
                <Card style={styles.visitCard}>
                  <View style={styles.infoHeaderRow}>
                    <View style={styles.flex1}>
                      <View style={styles.visitTitleRow}>
                        <Text style={[styles.visitDate, { color: tokens.text }]}>{formatDateOnly(visit.visitDate)}</Text>
                        <Badge label={`Lần ${visitNumber}`} tone="primary" />
                      </View>
                      <Text style={[styles.visitCode, { color: tokens.code }]}>{visit.visitCode}</Text>
                    </View>
                    <Pressable onPress={() => openEditVisit(visit)} accessibilityRole="button" accessibilityLabel="Sửa phiếu khám" hitSlop={8}>
                      <Ionicons name="pencil-outline" size={18} color={tokens.primary} />
                    </Pressable>
                  </View>
                  <Text style={[styles.visitReason, { color: tokens.muted }]}>{visit.conclusion || "Chưa có kết luận"}</Text>
                  {expanded ? (
                    <View style={styles.visitDetail}>
                      {visit.symptoms ? <InfoRow label="Triệu chứng" value={visit.symptoms} tokens={tokens} /> : null}
                      {visit.examFindings ? <InfoRow label="Khám lâm sàng" value={visit.examFindings} tokens={tokens} /> : null}
                      {visit.diagnosis ? <InfoRow label="Chẩn đoán" value={visit.diagnosis} tokens={tokens} /> : null}
                      {visit.conclusion ? <InfoRow label="Kết luận" value={visit.conclusion} tokens={tokens} /> : null}
                      {visit.recommendation ? <InfoRow label="Hướng dẫn" value={visit.recommendation} tokens={tokens} /> : null}
                      <InfoRow label="Phí khám" value={formatVnd(visit.serviceFee)} tokens={tokens} />
                      {attachments.length > 0 ? (
                        <View style={styles.attachmentRow}>
                          {attachments.map((att) => (
                            <Pressable key={att.id} onPress={() => setPreviewAttachment({ visitId: visit.id, attachmentId: att.id })}>
                              <AuthImage path={getVisitAttachmentPath(visit.id, att.id, true)} style={styles.attachmentThumb} />
                            </Pressable>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </Card>
              </Pressable>
            );
          })}
      </ScrollView>
      <VisitFormModal visible={visitFormVisible} patientId={patient?.id ?? ""} initial={editingVisit} onClose={() => setVisitFormVisible(false)} onSaved={handleVisitSaved} />
      <Modal visible={previewAttachment !== null} transparent animationType="fade" onRequestClose={() => setPreviewAttachment(null)}>
        <Pressable style={imagePreviewStyles.backdrop} onPress={() => setPreviewAttachment(null)}>
          {previewAttachment ? (
            <AuthImage
              path={getVisitAttachmentPath(previewAttachment.visitId, previewAttachment.attachmentId, false)}
              style={imagePreviewStyles.image}
              resizeMode="contain"
            />
          ) : null}
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function InfoRow({ label, value, tokens }: { label: string; value: string; tokens: ReturnType<typeof useTheme>["tokens"] }) {
  return (
    <View style={styles.infoRow}>
      <Text style={[styles.infoLabel, { color: tokens.muted }]}>{label}</Text>
      <Text style={[styles.infoValue, { color: tokens.text }]}>{value}</Text>
    </View>
  );
}

function VisitFormModal({ visible, patientId, initial, onClose, onSaved }: {
  visible: boolean;
  patientId: string;
  initial: VisitRecord | null;
  onClose: () => void;
  onSaved: (visit: VisitRecord) => void;
}) {
  const { tokens } = useTheme();
  const [savedVisit, setSavedVisit] = useState<VisitRecord | null>(initial);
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

  const [attachments, setAttachments] = useState<VisitAttachmentRecord[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<VisitAttachmentRecord | null>(null);

  const [prescription, setPrescription] = useState<PrescriptionRecord | null>(null);
  const [prescriptionLoading, setPrescriptionLoading] = useState(false);
  const [medicinePickerVisible, setMedicinePickerVisible] = useState(false);
  const [preview, setPreview] = useState<FefoPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [dispensing, setDispensing] = useState(false);
  const [prescriptionError, setPrescriptionError] = useState("");
  // Khi chưa lưu phiếu khám (savedVisit null), toa thuốc chưa có prescriptionId để gọi API —
  // giữ tạm ở đây, chỉ đồng bộ lên server (từng dòng) ngay sau khi tạo phiếu thành công,
  // đúng theo cách website làm (kê thuốc ngay trong lúc tạo phiếu nháp).
  const [draftLines, setDraftLines] = useState<{ key: string; medicineId: string; medicineName: string; unitBase: string; quantityBase: number; unitPrice: number }[]>([]);

  useEffect(() => {
    if (!visible) return;
    setSavedVisit(initial);
    if (initial) {
      setVisitDate(initial.visitDate.slice(0, 10));
      setReasonForVisit(initial.reasonForVisit);
      setSymptoms(initial.symptoms);
      setDiagnosis(initial.diagnosis);
      setConclusion(initial.conclusion);
      setServiceFee(String(initial.serviceFee));
      setRevisitDate(initial.revisitDate ?? "");
    } else {
      setVisitDate(todayDateOnly()); setReasonForVisit(""); setSymptoms(""); setDiagnosis(""); setConclusion("");
      setServiceFee("0"); setRevisitDate("");
    }
    setError(""); setSaving(false); setPrescriptionError("");
    setAttachments([]); setPreview(null); setPrescription(null); setDraftLines([]);
    createKeyRef.current = null;
  }, [visible, initial]);

  useEffect(() => {
    if (!savedVisit) return;
    listVisitAttachments(savedVisit.id).then((result) => setAttachments(result.items)).catch(() => {});
    setPrescriptionLoading(true);
    getPrescriptionForVisit(savedVisit.id)
      .then((result) => setPrescription(result.item))
      .catch(() => {})
      .finally(() => setPrescriptionLoading(false));
  }, [savedVisit]);

  async function handleSave() {
    setError("");
    const fee = Number(serviceFee);
    if (!Number.isInteger(fee) || fee < 0) { setError("Phí dịch vụ không hợp lệ."); return; }
    if (fee % 1000 !== 0) { setError("Phí dịch vụ phải chia hết cho 1.000 VND."); return; }
    setSaving(true);
    try {
      if (savedVisit) {
        const result = await updateVisit(savedVisit.id, {
          patientId, visitDate,
          reasonForVisit: reasonForVisit.trim(), symptoms: symptoms.trim(), diagnosis: diagnosis.trim(), conclusion: conclusion.trim(),
          serviceFee: fee, revisitDate: revisitDate || null,
        });
        setSavedVisit(result.item);
        onSaved(result.item);
      } else {
        if (!createKeyRef.current) createKeyRef.current = generateIdempotencyKey();
        const result = await createVisit({
          patientId, visitDate,
          reasonForVisit: reasonForVisit.trim(), symptoms: symptoms.trim(), diagnosis: diagnosis.trim(), conclusion: conclusion.trim(),
          serviceFee: fee, revisitDate: revisitDate || null,
        }, createKeyRef.current);
        setSavedVisit(result.item);
        onSaved(result.item);
        if (draftLines.length > 0) {
          for (const line of draftLines) {
            try {
              await addPrescriptionLine(result.item.id, { medicineId: line.medicineId, quantityBase: line.quantityBase, unitPrice: line.unitPrice });
            } catch (cause) {
              setPrescriptionError(cause instanceof ApiRequestError ? cause.message : `Không thể lưu dòng "${line.medicineName}".`);
            }
          }
          setDraftLines([]);
          const fresh = await getPrescriptionForVisit(result.item.id);
          setPrescription(fresh.item);
        }
      }
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể lưu phiếu khám.");
    } finally {
      setSaving(false);
    }
  }

  function stageAndUpload(uri: string, name: string, type: string) {
    if (!savedVisit) return;
    setUploadingAttachment(true); setError("");
    uploadVisitAttachment(savedVisit.id, { uri, name, type })
      .then((result) => setAttachments((previous) => [...previous, result.item]))
      .catch((cause) => setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải ảnh lên."))
      .finally(() => setUploadingAttachment(false));
  }

  function stageAsset(asset: ImagePickerAsset) {
    stageAndUpload(asset.uri, asset.fileName ?? `attachment-${Date.now()}.jpg`, asset.mimeType ?? "image/jpeg");
  }

  async function pickFromLibrary() {
    const permission = await requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setError("Cần quyền truy cập thư viện ảnh."); return; }
    const result = await launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (!result.canceled && result.assets[0]) stageAsset(result.assets[0]);
  }

  async function takePhoto() {
    const permission = await requestCameraPermissionsAsync();
    if (!permission.granted) { setError("Cần quyền camera."); return; }
    const result = await launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (!result.canceled && result.assets[0]) stageAsset(result.assets[0]);
  }

  async function removeAttachment(attachmentId: string) {
    if (!savedVisit) return;
    try {
      await deleteVisitAttachment(savedVisit.id, attachmentId);
      setAttachments((previous) => previous.filter((a) => a.id !== attachmentId));
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể xóa ảnh.");
    }
  }

  async function handleMedicinesPicked(selected: MedicineRecord[]) {
    if (!savedVisit) {
      setDraftLines((previous) => {
        const existingIds = new Set(previous.map((l) => l.medicineId));
        const additions = selected
          .filter((m) => !existingIds.has(m.id))
          .map((m) => ({ key: `${m.id}-${Date.now()}`, medicineId: m.id, medicineName: m.name, unitBase: m.unitBase, quantityBase: 1, unitPrice: m.price }));
        return [...previous, ...additions];
      });
      return;
    }
    setPrescriptionError("");
    for (const medicine of selected) {
      try {
        const result = await addPrescriptionLine(savedVisit.id, { medicineId: medicine.id, quantityBase: 1 });
        setPrescription(result.item);
      } catch (cause) {
        setPrescriptionError(cause instanceof ApiRequestError ? cause.message : "Không thể thêm thuốc vào toa.");
      }
    }
    setPreview(null);
  }

  function updateDraftLine(key: string, patch: { quantityBase?: number; unitPrice?: number }) {
    setDraftLines((previous) => previous.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function removeDraftLine(key: string) {
    setDraftLines((previous) => previous.filter((l) => l.key !== key));
  }

  async function updateLineField(lineId: string, patch: { quantityBase?: number; unitPrice?: number }) {
    if (!savedVisit || !prescription) return;
    const line = prescription.lines.find((l) => l.id === lineId);
    if (!line) return;
    setPrescriptionError("");
    try {
      const result = await updatePrescriptionLine(savedVisit.id, lineId, {
        medicineId: line.medicineId,
        quantityBase: patch.quantityBase ?? line.quantityBase,
        unitPrice: patch.unitPrice ?? line.unitPriceSnapshot,
        notes: line.notes,
      });
      setPrescription(result.item);
      setPreview(null);
    } catch (cause) {
      setPrescriptionError(cause instanceof ApiRequestError ? cause.message : "Không thể cập nhật dòng thuốc.");
    }
  }

  async function removeLine(lineId: string) {
    if (!savedVisit) return;
    setPrescriptionError("");
    try {
      const result = await deletePrescriptionLine(savedVisit.id, lineId);
      setPrescription(result.item);
      setPreview(null);
    } catch (cause) {
      setPrescriptionError(cause instanceof ApiRequestError ? cause.message : "Không thể xóa dòng thuốc.");
    }
  }

  async function handlePreview() {
    if (!savedVisit) return;
    setPreviewLoading(true); setPrescriptionError("");
    try {
      const result = await previewPrescription(savedVisit.id);
      setPreview(result.preview);
    } catch (cause) {
      setPrescriptionError(cause instanceof ApiRequestError ? cause.message : "Không thể xem trước phân bổ.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleComplete() {
    if (!savedVisit) return;
    setDispensing(true); setPrescriptionError("");
    try {
      await completeVisit(savedVisit.id, generateIdempotencyKey());
      const result = await getPrescriptionForVisit(savedVisit.id);
      setPrescription(result.item);
      setPreview(null);
    } catch (cause) {
      setPrescriptionError(cause instanceof ApiRequestError ? cause.message : "Không thể hoàn thành phiếu khám.");
    } finally {
      setDispensing(false);
    }
  }

  const prescriptionLocked = prescription ? prescription.status !== "DRAFT" : false;
  const allocationsByLine = new Map((preview?.lines ?? []).map((l) => [l.lineId, l]));
  const displayLines = savedVisit && prescription
    ? prescription.lines.map((l) => ({ key: l.id, medicineId: l.medicineId, medicineName: l.medicine.name, unitBase: l.unitBaseSnapshot, quantityBase: l.quantityBase, unitPrice: l.unitPriceSnapshot, lineAmount: l.lineAmount }))
    : draftLines.map((l) => ({ key: l.key, medicineId: l.medicineId, medicineName: l.medicineName, unitBase: l.unitBase, quantityBase: l.quantityBase, unitPrice: l.unitPrice, lineAmount: l.quantityBase * l.unitPrice }));

  function handleLineCommit(key: string, patch: { quantityBase?: number; unitPrice?: number }) {
    if (savedVisit) { void updateLineField(key, patch); return; }
    updateDraftLine(key, patch);
  }

  function handleLineRemove(key: string) {
    if (savedVisit) { void removeLine(key); return; }
    removeDraftLine(key);
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[formStyles.safe, { backgroundColor: tokens.background }]}>
        <View style={formStyles.header}>
          <Text style={[formStyles.title, { color: tokens.text }]}>{savedVisit ? `Phiếu khám · ${savedVisit.visitCode}` : "Tạo phiếu khám bệnh"}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng"><Ionicons name="close" size={24} color={tokens.muted} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={formStyles.body} keyboardShouldPersistTaps="handled">
          {error ? <View style={[formStyles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}

          <Text style={[formStyles.label, { color: tokens.text }]}>Ngày khám <Text style={{ color: tokens.danger }}>*</Text></Text>
          <DateField value={visitDate} onChange={setVisitDate} />

          <Text style={[formStyles.label, { color: tokens.text }]}>Lý do khám</Text>
          <TextInput
            value={reasonForVisit} onChangeText={setReasonForVisit} maxLength={5000} multiline
            style={[formStyles.input, formStyles.textArea, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <Text style={[formStyles.label, { color: tokens.text }]}>Mô tả bệnh</Text>
          <TextInput
            value={symptoms} onChangeText={setSymptoms} maxLength={5000} multiline
            style={[formStyles.input, formStyles.textArea, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <Text style={[formStyles.label, { color: tokens.text }]}>Chẩn đoán</Text>
          <TextInput
            value={diagnosis} onChangeText={setDiagnosis} maxLength={5000} multiline
            style={[formStyles.input, formStyles.textArea, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <Text style={[formStyles.label, { color: tokens.text }]}>Kết luận</Text>
          <TextInput
            value={conclusion} onChangeText={setConclusion} maxLength={5000} multiline
            style={[formStyles.input, formStyles.textArea, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <Text style={[formStyles.label, { color: tokens.text }]}>Phí dịch vụ (VND)</Text>
          <TextInput
            value={serviceFee} onChangeText={setServiceFee} keyboardType="numeric"
            style={[formStyles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <View style={formStyles.labelRow}>
            <Text style={[formStyles.label, { color: tokens.text }]}>Ngày hẹn tái khám</Text>
            {revisitDate ? <Pressable onPress={() => setRevisitDate("")}><Text style={{ color: tokens.danger, fontSize: 12 }}>Xóa</Text></Pressable> : null}
          </View>
          <DateField value={revisitDate} onChange={setRevisitDate} />
          <View style={formStyles.optionRow}>
            <Pressable onPress={() => setRevisitDate(addCalendarDays(visitDate || todayDateOnly(), 7))} style={[formStyles.option, { borderColor: tokens.inputBorder }]}>
              <Text style={[formStyles.optionText, { color: tokens.text }]}>1 tuần</Text>
            </Pressable>
            <Pressable onPress={() => setRevisitDate(addCalendarDays(visitDate || todayDateOnly(), 14))} style={[formStyles.option, { borderColor: tokens.inputBorder }]}>
              <Text style={[formStyles.optionText, { color: tokens.text }]}>2 tuần</Text>
            </Pressable>
            <Pressable onPress={() => setRevisitDate(addCalendarMonths(visitDate || todayDateOnly(), 1))} style={[formStyles.option, { borderColor: tokens.inputBorder }]}>
              <Text style={[formStyles.optionText, { color: tokens.text }]}>1 tháng</Text>
            </Pressable>
          </View>

          <View style={formStyles.sectionDivider} />
          <View style={formStyles.labelRow}>
            <Text style={[formStyles.label, { color: tokens.text, marginTop: 4 }]}>Toa thuốc</Text>
            {!prescriptionLocked ? (
              <Pressable onPress={() => setMedicinePickerVisible(true)} accessibilityRole="button" accessibilityLabel="Thêm thuốc">
                <Ionicons name="add-circle-outline" size={24} color={tokens.primary} />
              </Pressable>
            ) : (
              <Badge label="Đã xuất kho" tone="success" />
            )}
          </View>
          {!savedVisit ? <Text style={[formStyles.emptyText, { color: tokens.muted, marginBottom: 6 }]}>Thuốc kê ở đây sẽ được lưu cùng lúc với phiếu khám.</Text> : null}
          {prescriptionError ? <Text style={{ color: tokens.danger, fontSize: 12, marginBottom: 6 }}>{prescriptionError}</Text> : null}
          {prescriptionLoading ? (
            <ActivityIndicator color={tokens.primary} style={{ paddingVertical: 12 }} />
          ) : displayLines.length === 0 ? (
            <Text style={[formStyles.emptyText, { color: tokens.muted }]}>Chưa kê thuốc nào.</Text>
          ) : (
            displayLines.map((line) => {
              const lineAllocation = allocationsByLine.get(line.key);
              return (
                <View key={line.key} style={[formStyles.lineCard, { borderColor: tokens.border }]}>
                  <View style={formStyles.lineTop}>
                    <Text style={[formStyles.lineTitle, { color: tokens.text }]} numberOfLines={1}>{line.medicineName}</Text>
                    {!prescriptionLocked ? (
                      <Pressable onPress={() => handleLineRemove(line.key)} accessibilityRole="button" accessibilityLabel="Xóa dòng thuốc">
                        <Ionicons name="trash-outline" size={18} color={tokens.danger} />
                      </Pressable>
                    ) : null}
                  </View>
                  {prescriptionLocked ? (
                    <Text style={[formStyles.optionText, { color: tokens.muted }]}>SL {line.quantityBase} {line.unitBase} · {formatVnd(line.lineAmount)}</Text>
                  ) : (
                    <LineEditor lineKey={line.key} quantityBase={line.quantityBase} unitPrice={line.unitPrice} tokens={tokens} onCommit={(patch) => handleLineCommit(line.key, patch)} />
                  )}
                  {lineAllocation ? (
                    <View style={formStyles.allocationBox}>
                      {lineAllocation.allocations.map((a, i) => (
                        <Text key={i} style={[formStyles.allocationText, { color: tokens.muted }]}>
                          Lô {a.lotNumber} · {a.locationCode} · HSD {formatDateOnly(a.expiryDate)} · SL {a.quantityBase}
                        </Text>
                      ))}
                      {!lineAllocation.fullyAvailable ? (
                        <Text style={[formStyles.allocationText, { color: tokens.danger }]}>Thiếu {lineAllocation.shortageBase} {line.unitBase}</Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
          {savedVisit && prescription && !prescriptionLocked && prescription.lines.every((line) => line.externalPurchase) ? (
            <Pressable
              disabled={dispensing} onPress={() => void handleComplete()}
              style={({ pressed }) => [formStyles.saveButton, { backgroundColor: tokens.success }, pressed && !dispensing && formStyles.pressed]}
            >
              {dispensing ? <ActivityIndicator color={tokens.buttonText} /> : <Text style={[formStyles.saveButtonText, { color: tokens.buttonText }]}>Hoàn thành phiếu</Text>}
            </Pressable>
          ) : null}
          {savedVisit && prescription && prescription.lines.some((line) => !line.externalPurchase) && !prescriptionLocked ? (
            <>
              <Pressable
                disabled={previewLoading} onPress={() => void handlePreview()}
                style={({ pressed }) => [formStyles.previewButton, { borderColor: tokens.primary }, pressed && formStyles.pressed]}
              >
                {previewLoading ? <ActivityIndicator color={tokens.primary} /> : <Text style={{ color: tokens.primary, fontWeight: "700" }}>Xem trước phân bổ (FEFO)</Text>}
              </Pressable>
              {preview ? (
                preview.fullyAvailable ? (
                  <Pressable
                    disabled={dispensing} onPress={() => void handleComplete()}
                    style={({ pressed }) => [formStyles.saveButton, { backgroundColor: tokens.success }, pressed && !dispensing && formStyles.pressed]}
                  >
                    {dispensing ? <ActivityIndicator color={tokens.buttonText} /> : <Text style={[formStyles.saveButtonText, { color: tokens.buttonText }]}>Hoàn thành phiếu (trừ kho)</Text>}
                  </Pressable>
                ) : (
                  <Text style={{ color: tokens.danger, fontSize: 12, marginTop: 8 }}>Không đủ tồn kho — thiếu {preview.shortageBase} đơn vị. Không thể hoàn thành phiếu (tích "Mua ngoài" cho dòng thiếu trên web, hoặc nhập thêm kho).</Text>
                )
              ) : null}
            </>
          ) : null}

          {savedVisit ? (
            <>
              <View style={formStyles.sectionDivider} />
              <Text style={[formStyles.label, { color: tokens.text, marginTop: 4 }]}>Ảnh & tệp đính kèm</Text>
              <View style={formStyles.attachmentGrid}>
                {attachments.map((att) => (
                  <View key={att.id} style={formStyles.attachmentItem}>
                    <Pressable onPress={() => setPreviewAttachment(att)}>
                      <AuthImage path={getVisitAttachmentPath(savedVisit.id, att.id, true)} style={formStyles.attachmentThumb} />
                    </Pressable>
                    <Pressable onPress={() => void removeAttachment(att.id)} style={formStyles.attachmentRemove} accessibilityRole="button" accessibilityLabel="Xóa ảnh">
                      <Ionicons name="close-circle" size={18} color={tokens.danger} />
                    </Pressable>
                  </View>
                ))}
                <Pressable disabled={uploadingAttachment} onPress={() => void pickFromLibrary()} style={[formStyles.attachmentAdd, { borderColor: tokens.inputBorder }]}>
                  {uploadingAttachment ? <ActivityIndicator color={tokens.primary} /> : <Ionicons name="image-outline" size={22} color={tokens.primary} />}
                </Pressable>
                <Pressable disabled={uploadingAttachment} onPress={() => void takePhoto()} style={[formStyles.attachmentAdd, { borderColor: tokens.inputBorder }]}>
                  <Ionicons name="camera-outline" size={22} color={tokens.primary} />
                </Pressable>
              </View>
            </>
          ) : null}

          <View style={formStyles.sectionDivider} />
          <Pressable
            disabled={saving} onPress={() => void handleSave()}
            style={({ pressed }) => [formStyles.saveButton, { backgroundColor: tokens.primary }, saving && formStyles.disabled, pressed && !saving && formStyles.pressed]}
          >
            {saving ? <ActivityIndicator color={tokens.buttonText} /> : <Text style={[formStyles.saveButtonText, { color: tokens.buttonText }]}>{savedVisit ? "Lưu thay đổi" : "Tạo phiếu khám"}</Text>}
          </Pressable>

          {savedVisit ? (
            <Pressable onPress={onClose} style={[formStyles.doneButton, { borderColor: tokens.border }]}>
              <Text style={{ color: tokens.text, fontWeight: "700" }}>Xong</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </SafeAreaView>
      <MedicinePickerModal visible={medicinePickerVisible} onConfirm={(selected) => void handleMedicinesPicked(selected)} onClose={() => setMedicinePickerVisible(false)} />
      <Modal visible={previewAttachment !== null} transparent animationType="fade" onRequestClose={() => setPreviewAttachment(null)}>
        <Pressable style={imagePreviewStyles.backdrop} onPress={() => setPreviewAttachment(null)}>
          {previewAttachment && savedVisit ? (
            <AuthImage path={getVisitAttachmentPath(savedVisit.id, previewAttachment.id, false)} style={imagePreviewStyles.image} resizeMode="contain" />
          ) : null}
        </Pressable>
      </Modal>
    </Modal>
  );
}

function LineEditor({ lineKey, quantityBase, unitPrice, tokens, onCommit }: {
  lineKey: string;
  quantityBase: number;
  unitPrice: number;
  tokens: ReturnType<typeof useTheme>["tokens"];
  onCommit: (patch: { quantityBase?: number; unitPrice?: number }) => void;
}) {
  const [quantityText, setQuantityText] = useState(String(quantityBase));
  const [priceText, setPriceText] = useState(String(unitPrice));

  useEffect(() => { setQuantityText(String(quantityBase)); setPriceText(String(unitPrice)); }, [lineKey, quantityBase, unitPrice]);

  return (
    <View style={formStyles.lineFieldRow}>
      <View style={formStyles.flex1}>
        <Text style={[formStyles.miniLabel, { color: tokens.muted }]}>Số lượng</Text>
        <TextInput
          value={quantityText} onChangeText={setQuantityText} keyboardType="numeric"
          onEndEditing={() => { const n = Number(quantityText); if (Number.isInteger(n) && n > 0 && n !== quantityBase) onCommit({ quantityBase: n }); }}
          style={[formStyles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]}
        />
      </View>
      <View style={formStyles.flex1}>
        <Text style={[formStyles.miniLabel, { color: tokens.muted }]}>Đơn giá</Text>
        <TextInput
          value={priceText} onChangeText={setPriceText} keyboardType="numeric"
          onEndEditing={() => { const n = Number(priceText); if (Number.isInteger(n) && n >= 0 && n !== unitPrice) onCommit({ unitPrice: n }); }}
          style={[formStyles.miniInput, { borderColor: tokens.inputBorder, color: tokens.text }]}
        />
      </View>
    </View>
  );
}

const imagePreviewStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", alignItems: "center", justifyContent: "center" },
  image: { width: "100%", height: "70%" },
});

const styles = StyleSheet.create({
  safe: { flex: 1 },
  body: { padding: 16, gap: 10, paddingBottom: 32 },
  loader: { paddingVertical: 40 },
  empty: { textAlign: "center", paddingVertical: 24 },
  infoHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 },
  patientName: { fontSize: 17, fontWeight: "700", flex: 1 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", gap: 10, paddingVertical: 6 },
  infoLabel: { fontSize: 12 },
  infoValue: { fontSize: 13, fontWeight: "600", flex: 1, textAlign: "right" },
  visitCard: { marginBottom: 10 },
  visitDate: { fontSize: 14, fontWeight: "700" },
  visitReason: { fontSize: 13 },
  visitDetail: { marginTop: 8, borderTopWidth: 1, borderTopColor: "transparent", paddingTop: 4 },
  detail: { fontSize: 12 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  sectionLabel: { fontSize: 13, fontWeight: "700", marginBottom: 8 },
  flex1: { flex: 1 },
  visitTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  visitCode: { fontSize: 11, marginTop: 2 },
  attachmentRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  attachmentThumb: { width: 56, height: 56, borderRadius: 8 },
});

const formStyles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { fontSize: 18, fontWeight: "700", flex: 1 },
  body: { paddingHorizontal: 16, paddingBottom: 32, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 },
  label: { fontSize: 13, fontWeight: "600", marginTop: 12, marginBottom: 6 },
  labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  textArea: { minHeight: 60, paddingTop: 10, textAlignVertical: "top" },
  optionRow: { flexDirection: "row", gap: 8, flexWrap: "wrap", marginTop: 8 },
  option: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  optionText: { fontSize: 13, fontWeight: "600" },
  saveButton: { marginTop: 20, borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  saveButtonText: { fontSize: 16, fontWeight: "700" },
  disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  sectionDivider: { height: 1, backgroundColor: "transparent", marginTop: 20, marginBottom: 4 },
  attachmentGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
  attachmentItem: { position: "relative" },
  attachmentThumb: { width: 64, height: 64, borderRadius: 10 },
  attachmentRemove: { position: "absolute", top: -6, right: -6 },
  attachmentAdd: { width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderStyle: "dashed", alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 13, paddingVertical: 8 },
  lineCard: { borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 8, gap: 6 },
  lineTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  lineTitle: { fontSize: 14, fontWeight: "700", flex: 1 },
  lineFieldRow: { flexDirection: "row", gap: 8 },
  flex1: { flex: 1 },
  miniLabel: { fontSize: 11, marginBottom: 3 },
  miniInput: { minHeight: 38, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, fontSize: 13 },
  allocationBox: { marginTop: 6, gap: 2 },
  allocationText: { fontSize: 11 },
  previewButton: { marginTop: 12, borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  doneButton: { marginTop: 16, borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
});
