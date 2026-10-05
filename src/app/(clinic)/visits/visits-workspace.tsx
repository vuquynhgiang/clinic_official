"use client";

import { clinicToday as clinicTodayIso, formatDateOnlyVi } from "@/shared/clinic-date";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert, Button, DatePicker, Form, Input, Modal, Select, Space, Typography, Flex, Card, InputNumber, Row, Col, Descriptions, Upload, Image, Tag
} from "antd";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { EditOutlined, PlusOutlined, SearchOutlined, EyeOutlined, DeleteOutlined, SaveOutlined, CloseOutlined, PrinterOutlined, UploadOutlined, FileTextOutlined, DownloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useTableColumns } from "@/app/table-preferences";
import { generateUUID } from "@/app/uuid";

const { Text, Title } = Typography;
const { TextArea } = Input;

type VisitStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";
type ClinicalFields = { reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; serviceFee: number; revisitDate: string | null };
type MedicineOption = { id: string; name: string; unitBase: "Hộp" | "Cái"; price: number; conversionUnit: number; active: boolean };
type PrescriptionLine = { id: string; prescriptionId: string; medicineId: string; quantityBase: number; unitBaseSnapshot: "Hộp" | "Cái"; conversionUnitSnapshot: number; unitPriceSnapshot: number; lineAmount: number; notes: string; createdAt: string; medicine: { id: string; name: string; active: boolean } };
type Prescription = { id: string; visitId: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmount: number; lines: PrescriptionLine[] };
type FefoAllocation = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; quantityBase: number };
type FefoExcluded = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; qtyOnHand: number; reasonCode: string };
type FefoAvailableCandidate = { stockId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; qtyOnHand: number };
type FefoPreviewLine = { lineId: string; medicineId: string; medicineName: string; quantityRequestedBase: number; quantityAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; allocations: FefoAllocation[]; excluded: FefoExcluded[]; availableCandidates: FefoAvailableCandidate[] };
type FefoPreview = { prescriptionId: string; visitId: string; clinicDate: string; totalRequestedBase: number; totalAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; lines: FefoPreviewLine[] };
type Visit = { id: string; patientId: string; visitDate: string; status: VisitStatus; patient: PatientOption; prescription: { id: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmount: number } } & ClinicalFields & { totalAmount: number };
type PatientOption = { id: string; patientCode: string; fullName: string; gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định"; phoneRaw: string | null; birthDate: string | null };
type VisitAttachment = { id: string; fileName: string; contentType: string; size: number; createdAt: string; url: string; thumbnailUrl: string };
// Dòng toa thuốc đang soạn trong form (chưa gửi server). lineId có giá trị nghĩa là dòng
// này đã tồn tại trên server (đang Sửa) — dùng để so sánh lúc Lưu: biết dòng nào mới thêm
// (không có lineId), dòng nào đổi nội dung (có lineId, khác bản gốc), dòng nào bị xóa
// (có lineId trong bản gốc nhưng không còn trong draftLines).
type DraftLine = { tempId: string; lineId: string | null; medicineId: string; medicineName: string; quantityBase: number; notes: string; unitPrice: number };

function formatMoney(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function formatFileSize(bytes: number) { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`; return `${(bytes / (1024 * 1024)).toFixed(1)} MB`; }
function totalFor(visit: Visit) { return visit.totalAmount ?? visit.serviceFee + visit.prescription.totalAmount; }
function reasonLabel(reasonCode: string) { return ({ INACTIVE_MEDICINE: "Thuốc ngừng", INACTIVE_LOCATION: "Vị trí ngừng", ZERO_STOCK: "Tồn = 0", MISSING_EXPIRY: "Thiếu HSD", EXPIRED: "Hết hạn" } as Record<string, string>)[reasonCode] ?? reasonCode; }

export function VisitsWorkspace({ initialItems, initialTotal, initialTotalPages, initialSelectedVisit, initialPatientId, initialSearch = "" }: { initialItems: Visit[]; initialTotal: number; initialTotalPages: number; initialSelectedVisit: Visit | null; initialPatientId: string | null; initialSearch?: string }) {
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(initialSearch);
  const [submittedSearch, setSubmittedSearch] = useState(initialSearch);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedVisit, setSelectedVisit] = useState<Visit | null>(initialSelectedVisit);
  const [detailOpen, setDetailOpen] = useState(Boolean(initialSelectedVisit));
  const [editingVisit, setEditingVisit] = useState<Visit | null>(null);
  const [modalOpen, setModalOpen] = useState(Boolean(initialPatientId));
  const [patientSearch, setPatientSearch] = useState("");
  const [patientOptions, setPatientOptions] = useState<PatientOption[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<PatientOption | null>(null);
  const [patientSearchLoading, setPatientSearchLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [createRequestKey, setCreateRequestKey] = useState("");
  const [prescription, setPrescription] = useState<Prescription | null>(null);
  const [prescriptionLoading, setPrescriptionLoading] = useState(false);
  const [prescriptionError, setPrescriptionError] = useState("");
  const [medicines, setMedicines] = useState<MedicineOption[]>([]);
  const [medicineLoading, setMedicineLoading] = useState(false);
  const [medicineStock, setMedicineStock] = useState<Record<string, number>>({});
  // Toa thuốc đang soạn trong form Tạo/Sửa — chỉ là state cục bộ, không gọi API cho tới
  // khi bấm "Lưu phiếu". draftLinesRef giữ bản gốc (snapshot lúc mở form Sửa) để diff lúc lưu.
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const draftLinesOriginalRef = useRef<DraftLine[]>([]);
  const [medicinePickerOpen, setMedicinePickerOpen] = useState(false);
  const [medicinePickerSearch, setMedicinePickerSearch] = useState("");
  const [selectedMedicineIds, setSelectedMedicineIds] = useState<string[]>([]);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editingLineMedicineId, setEditingLineMedicineId] = useState("");
  const [editingLineQuantity, setEditingLineQuantity] = useState<number | null>(null);
  const [editingLineNotes, setEditingLineNotes] = useState("");
  const [editingLineUnitPrice, setEditingLineUnitPrice] = useState<number | null>(null);
  const [preview, setPreview] = useState<FefoPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  // Phân bổ lô đang chỉnh cho từng dòng toa — khởi tạo theo đề xuất FEFO mỗi khi preview mới về,
  // người dùng có thể sửa lại (đổi số lượng, thêm/xóa lô) miễn tổng mỗi dòng khớp quantityBase.
  const [lineAllocations, setLineAllocations] = useState<Record<string, Array<{ stockId: string; quantityBase: number }>>>({});
  const [expandedLineKeys, setExpandedLineKeys] = useState<readonly string[]>([]);
  const [dispensing, setDispensing] = useState(false);
  const [dispenseError, setDispenseError] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [attachments, setAttachments] = useState<VisitAttachment[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(false);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  
  const [form] = Form.useForm();
  const watchedServiceFee: number = Form.useWatch("serviceFee", form) || 0;

  useEffect(() => { setHydrated(true); }, []);
  
  const listRequestRef = useRef(0);
  const patientSearchRequestRef = useRef(0);
  const detailRequestRef = useRef(0);
  const prescriptionRequestRef = useRef(0);
  const activeVisitIdRef = useRef<string | null>(initialSelectedVisit?.id ?? null);
  const previewRequestRef = useRef(0);
  const createFlowRef = useRef(0);

  const load = useCallback(async (nextPage = page, nextSearch = submittedSearch) => {
    const requestId = ++listRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: "10", search: nextSearch });
      const response = await fetch(`/api/clinical/visits?${params}`);
      const body = await response.json();
      if (requestId !== listRequestRef.current) return;
      if (!response.ok) { setError(response.status === 401 ? "Phiên đăng nhập hết hạn." : body.error?.message ?? "Lỗi tải lượt khám."); return; }
      setItems(body.items ?? []); setTotal(body.total ?? 0); setTotalPages(body.totalPages ?? 1); setPage(nextPage); setError("");
    } catch { if (requestId === listRequestRef.current) setError("Lỗi kết nối tải lượt khám."); }
    finally { if (requestId === listRequestRef.current) setLoading(false); }
  }, [page, submittedSearch]);

  const loadPrescription = useCallback(async (visitId: string) => {
    const requestId = ++prescriptionRequestRef.current;
    setPrescriptionLoading(true); setPrescriptionError("");
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription`);
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Lỗi tải toa thuốc.");
      if (requestId === prescriptionRequestRef.current && activeVisitIdRef.current === visitId) { setPrescription(body.item); setPreview(null); }
    } catch (err: unknown) {
      if (requestId === prescriptionRequestRef.current && activeVisitIdRef.current === visitId) setPrescriptionError(err instanceof Error ? err.message : "Lỗi tải toa thuốc.");
    } finally {
      if (requestId === prescriptionRequestRef.current && activeVisitIdRef.current === visitId) setPrescriptionLoading(false);
    }
  }, []);

  const loadMedicines = useCallback(async () => {
    setMedicineLoading(true);
    try {
      const response = await fetch("/api/medicines?active=active&page=1&pageSize=100");
      const body = await response.json();
      if (response.ok) setMedicines(body.items ?? []);
    } finally { setMedicineLoading(false); }
  }, []);

  const loadMedicineStock = useCallback(async () => {
    const response = await fetch("/api/inventory/stock?view=product&page=1&pageSize=100");
    const body = await response.json();
    if (response.ok) {
      const entries = (body.items ?? []) as Array<{ medicineId: string; usableQtyOnHand: number }>;
      setMedicineStock(Object.fromEntries(entries.map((item) => [item.medicineId, item.usableQtyOnHand])));
    }
  }, []);

  useEffect(() => {
    const visitId = modalOpen ? editingVisit?.id : detailOpen ? selectedVisit?.id : null;
    if (!visitId) return;
    const timer = window.setTimeout(() => { void loadPrescription(visitId); }, 0);
    return () => window.clearTimeout(timer);
  }, [detailOpen, editingVisit?.id, loadPrescription, modalOpen, selectedVisit?.id]);

  // Nạp draftLines từ prescription thật khi mở form Sửa (1 lần, ngay khi prescription của
  // đúng visit đang sửa vừa tải xong) — không ghi đè lại nếu người dùng đã bắt đầu sửa draft.
  const draftLinesHydratedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!modalOpen || !editingVisit?.id || !prescription || prescription.visitId !== editingVisit.id) return;
    if (draftLinesHydratedForRef.current === editingVisit.id) return;
    draftLinesHydratedForRef.current = editingVisit.id;
    const fromServer: DraftLine[] = prescription.lines.map((line) => ({
      tempId: line.id, lineId: line.id, medicineId: line.medicineId, medicineName: line.medicine.name,
      quantityBase: line.quantityBase, notes: line.notes, unitPrice: line.unitPriceSnapshot,
    }));
    setDraftLines(fromServer);
    draftLinesOriginalRef.current = fromServer;
  }, [modalOpen, editingVisit?.id, prescription]);

  useEffect(() => {
    if (!modalOpen) return;
    const timer = window.setTimeout(() => { void loadMedicines(); void loadMedicineStock(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadMedicineStock, loadMedicines, modalOpen]);

  useEffect(() => {
    if (!initialPatientId) return;
    const flow = createFlowRef.current;
    let cancelled = false;
    void fetch(`/api/clinical/patients/${encodeURIComponent(initialPatientId)}`)
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(b => { if (!cancelled && flow === createFlowRef.current && b.item) setSelectedPatient(b.item); })
      .catch(() => { if (!cancelled && flow === createFlowRef.current) setModalError("Không thể tải hồ sơ."); });
    return () => { cancelled = true; };
  }, [initialPatientId]);

  const activateVisit = useCallback((visitId: string | null) => {
    activeVisitIdRef.current = visitId;
    prescriptionRequestRef.current += 1;
    setPrescription(null); setPrescriptionLoading(false); setPrescriptionError("");
    setPreview(null); setPreviewLoading(false);
    setEditingLineId(null); setEditingLineMedicineId(""); setEditingLineQuantity(null);
    setAttachments([]); setAttachmentsLoading(false); setAttachmentError("");
    draftLinesHydratedForRef.current = null;
  }, []);

  const loadAttachments = useCallback(async (visitId: string) => {
    setAttachmentsLoading(true);
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/attachments`);
      const body = await response.json();
      if (response.ok && activeVisitIdRef.current === visitId) setAttachments(body.items ?? []);
    } finally { if (activeVisitIdRef.current === visitId) setAttachmentsLoading(false); }
  }, []);

  async function uploadAttachment(visitId: string, file: File) {
    setAttachmentUploading(true); setAttachmentError("");
    try {
      const data = new FormData();
      data.append("file", file);
      const response = await fetch(`/api/clinical/visits/${visitId}/attachments`, { method: "POST", body: data });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Lỗi tải tệp lên.");
      if (activeVisitIdRef.current === visitId) setAttachments((curr) => [...curr, body.item]);
    } catch (err: unknown) {
      if (activeVisitIdRef.current === visitId) setAttachmentError(err instanceof Error ? err.message : "Lỗi tải tệp lên.");
    } finally { setAttachmentUploading(false); }
  }

  async function deleteAttachment(visitId: string, attachmentId: string) {
    setAttachmentError("");
    try {
      const response = await fetch(`/api/clinical/visits/${visitId}/attachments/${attachmentId}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? "Lỗi xóa tệp.");
      if (activeVisitIdRef.current === visitId) setAttachments((curr) => curr.filter((a) => a.id !== attachmentId));
    } catch (err: unknown) {
      if (activeVisitIdRef.current === visitId) setAttachmentError(err instanceof Error ? err.message : "Lỗi xóa tệp.");
    }
  }

  useEffect(() => {
    const visitId = modalOpen ? editingVisit?.id : detailOpen ? selectedVisit?.id : null;
    if (!visitId) return;
    const timer = window.setTimeout(() => { void loadAttachments(visitId); }, 0);
    return () => window.clearTimeout(timer);
  }, [detailOpen, editingVisit?.id, loadAttachments, modalOpen, selectedVisit?.id]);

  // Thêm/sửa/xóa dòng toa thuốc đều chỉ thao tác trên draftLines (local) — không gọi API.
  // Dữ liệu chỉ thực sự gửi lên server khi bấm "Lưu phiếu" (xem syncPrescriptionLines).
  // Chọn thuốc qua picker đa chọn (giống trang Nhập kho): mở popup đã tick sẵn các thuốc
  // đang có trong draftLines, xác nhận sẽ thêm thuốc mới (SL mặc định 1) và giữ nguyên
  // dòng đã có, bỏ tick sẽ xóa dòng khỏi draftLines.
  function openMedicinePicker() {
    setSelectedMedicineIds(draftLines.map((line) => line.medicineId));
    setMedicinePickerSearch("");
    setMedicinePickerOpen(true);
  }

  function confirmMedicinePicker() {
    setDraftLines((curr) => selectedMedicineIds.map((medicineId) => {
      const existing = curr.find((line) => line.medicineId === medicineId);
      if (existing) return existing;
      const medicine = medicines.find((m) => m.id === medicineId);
      return { tempId: generateUUID(), lineId: null, medicineId, medicineName: medicine?.name ?? "", quantityBase: 1, notes: "", unitPrice: medicine?.price ?? 0 };
    }));
    setMedicinePickerOpen(false);
  }

  function saveDraftLineEdit() {
    if (!editingLineId || !editingLineQuantity || editingLineUnitPrice === null) return;
    const medicine = medicines.find((m) => m.id === editingLineMedicineId);
    setDraftLines((curr) => curr.map((line) => line.tempId === editingLineId ? { ...line, medicineId: editingLineMedicineId, medicineName: medicine?.name ?? line.medicineName, quantityBase: editingLineQuantity, notes: editingLineNotes, unitPrice: editingLineUnitPrice } : line));
    setEditingLineId(null);
  }

  function removeDraftLine(tempId: string) {
    setDraftLines((curr) => curr.filter((line) => line.tempId !== tempId));
    if (editingLineId === tempId) setEditingLineId(null);
  }

  // So sánh draftLines hiện tại với bản gốc (draftLinesOriginalRef, snapshot lúc mở form
  // Sửa — rỗng khi Tạo mới) để gửi đúng request cho từng dòng thay đổi: dòng không có
  // lineId là mới thêm (POST), dòng có lineId nhưng nội dung khác bản gốc là sửa (PUT),
  // dòng có lineId trong bản gốc nhưng không còn trong draftLines là bị xóa (DELETE).
  // Chạy tuần tự (không Promise.all) để lỗi 1 dòng không làm rối trạng thái các dòng khác.
  async function syncPrescriptionLines(visitId: string) {
    const original = draftLinesOriginalRef.current;
    const originalById = new Map(original.filter((l) => l.lineId).map((l) => [l.lineId as string, l]));
    const currentLineIds = new Set(draftLines.filter((l) => l.lineId).map((l) => l.lineId as string));

    for (const removed of original) {
      if (removed.lineId && !currentLineIds.has(removed.lineId)) {
        const response = await fetch(`/api/clinical/visits/${visitId}/prescription/lines/${removed.lineId}`, { method: "DELETE" });
        if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error?.message ?? `Lỗi xóa dòng "${removed.medicineName}".`); }
      }
    }
    for (const line of draftLines) {
      if (!line.lineId) {
        const response = await fetch(`/api/clinical/visits/${visitId}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: line.medicineId, quantityBase: line.quantityBase, notes: line.notes, unitPrice: line.unitPrice }) });
        if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error?.message ?? `Lỗi thêm dòng "${line.medicineName}".`); }
        continue;
      }
      const prev = originalById.get(line.lineId);
      if (prev && prev.medicineId === line.medicineId && prev.quantityBase === line.quantityBase && prev.notes === line.notes && prev.unitPrice === line.unitPrice) continue;
      const response = await fetch(`/api/clinical/visits/${visitId}/prescription/lines/${line.lineId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: line.medicineId, quantityBase: line.quantityBase, notes: line.notes, unitPrice: line.unitPrice }) });
      if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error?.message ?? `Lỗi sửa dòng "${line.medicineName}".`); }
    }
  }

  async function checkPrescriptionStock(visitId: string) {
    if (previewLoading) return;
    const requestId = ++previewRequestRef.current;
    setPreviewLoading(true); setPreview(null);
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription/preview`, { method: "POST" });
      const body = await response.json();
      if (response.ok && body.preview && requestId === previewRequestRef.current && activeVisitIdRef.current === visitId) {
        setPreview(body.preview);
        const nextAllocations: Record<string, Array<{ stockId: string; quantityBase: number }>> = {};
        for (const line of body.preview.lines as FefoPreviewLine[]) {
          nextAllocations[line.lineId] = line.allocations.map((a) => ({ stockId: a.stockId, quantityBase: a.quantityBase }));
        }
        setLineAllocations(nextAllocations);
      }
    } finally { if (requestId === previewRequestRef.current) setPreviewLoading(false); }
  }

  // Sửa phân bổ lô cho 1 dòng toa: đổi số lượng 1 lô, thêm lô mới (SL 0 để người dùng tự nhập),
  // hoặc xóa 1 lô khỏi danh sách đã chọn.
  function setAllocationQuantity(lineId: string, stockId: string, quantityBase: number) {
    setLineAllocations((curr) => ({ ...curr, [lineId]: (curr[lineId] ?? []).map((a) => a.stockId === stockId ? { ...a, quantityBase } : a) }));
  }
  function addAllocation(lineId: string, stockId: string) {
    setLineAllocations((curr) => {
      const existing = curr[lineId] ?? [];
      if (existing.some((a) => a.stockId === stockId)) return curr;
      return { ...curr, [lineId]: [...existing, { stockId, quantityBase: 0 }] };
    });
  }
  function removeAllocation(lineId: string, stockId: string) {
    setLineAllocations((curr) => ({ ...curr, [lineId]: (curr[lineId] ?? []).filter((a) => a.stockId !== stockId) }));
  }

  async function dispensePrescription(visitId: string) {
    if (dispensing) return;
    setDispensing(true); setDispenseError("");
    try {
      const allocations = Object.entries(lineAllocations).flatMap(([lineId, lineAllocs]) => lineAllocs.map((a) => ({ lineId, stockId: a.stockId, quantityBase: a.quantityBase })));
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription/dispense`, { method: "POST", headers: { "idempotency-key": generateUUID(), "content-type": "application/json" }, body: JSON.stringify({ allocations }) });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Lỗi trừ tồn kho.");
      if (activeVisitIdRef.current === visitId) { await loadPrescription(visitId); setPreview(body.item.preview); }
    } catch (err: unknown) {
      if (activeVisitIdRef.current === visitId) setDispenseError(err instanceof Error ? err.message : "Lỗi trừ tồn kho.");
    } finally { setDispensing(false); }
  }

  function handlePatientSearch(val: string) {
    setPatientSearch(val);
    const requestId = ++patientSearchRequestRef.current;
    if (!val.trim()) { setPatientOptions([]); return; }
    setPatientSearchLoading(true);
    window.setTimeout(() => {
      fetch(`/api/clinical/patients?search=${encodeURIComponent(val)}&page=1&pageSize=10`)
        .then(r => r.ok ? r.json() : Promise.reject())
        .then(b => { if (requestId === patientSearchRequestRef.current) { setPatientOptions(b.items ?? []); setPatientSearchLoading(false); } })
        .catch(() => { if (requestId === patientSearchRequestRef.current) setPatientSearchLoading(false); });
    }, 300);
  }

  function closeCreate() {
    if (saving) return;
    activateVisit(null);
    setModalOpen(false);
    setEditingVisit(null);
    setModalError("");
    setDraftLines([]);
    draftLinesOriginalRef.current = [];
  }

  function openCreate() {
    createFlowRef.current += 1;
    activateVisit(null);
    setEditingVisit(null);
    setSelectedVisit(null);
    setSelectedPatient(null);
    setPatientSearch("");
    setPatientOptions([]);
    setCreateRequestKey(generateUUID());
    setModalError("");
    form.resetFields();
    form.setFieldsValue({ visitDate: dayjs(), serviceFee: 0 });
    setDraftLines([]);
    draftLinesOriginalRef.current = [];
    setDetailOpen(false);
    setModalOpen(true);
  }

  function openEdit(item: Visit) {
    if (item.status !== "DRAFT") return;
    createFlowRef.current += 1;
    activateVisit(item.id);
    setEditingVisit(item);
    setSelectedVisit(item);
    setSelectedPatient(item.patient);
    setPatientSearch("");
    setPatientOptions([]);
    setCreateRequestKey("");
    setModalError("");
    form.setFieldsValue({
      visitDate: dayjs(item.visitDate),
      reasonForVisit: item.reasonForVisit, symptoms: item.symptoms,
      diagnosis: item.diagnosis, conclusion: item.conclusion, serviceFee: item.serviceFee,
      revisitDate: item.revisitDate ? dayjs(item.revisitDate) : null,
    });
    // draftLines được nạp từ prescription khi tải xong (xem effect theo dõi prescription/editingVisit.id).
    setDraftLines([]);
    draftLinesOriginalRef.current = [];
    setDetailOpen(false);
    setModalOpen(true);
  }

  function openDetail(item: Visit) {
    const requestId = ++detailRequestRef.current;
    activateVisit(item.id);
    setSelectedVisit(item);
    setDetailLoading(true);
    setModalOpen(false);
    setEditingVisit(null);
    setDetailOpen(true);
    fetch(`/api/clinical/visits/${encodeURIComponent(item.id)}`)
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(b => { if (requestId === detailRequestRef.current && activeVisitIdRef.current === item.id && b.item) setSelectedVisit(b.item); })
      .finally(() => { if (requestId === detailRequestRef.current && activeVisitIdRef.current === item.id) setDetailLoading(false); });
  }

  async function submitVisit() {
    if (saving) return;
    try {
      const values = await form.validateFields();
      if (!selectedPatient && !editingVisit) { setModalError("Hãy chọn một bệnh nhân."); return; }
      setSaving(true); setModalError("");
      const payload = {
        patientId: selectedPatient?.id ?? editingVisit?.patientId,
        visitDate: values.visitDate.format("YYYY-MM-DD"),
        reasonForVisit: values.reasonForVisit || "",
        symptoms: values.symptoms || "",
        diagnosis: values.diagnosis || "",
        conclusion: values.conclusion || "",
        serviceFee: values.serviceFee || 0,
        revisitDate: values.revisitDate ? values.revisitDate.format("YYYY-MM-DD") : null,
      };
      const reqKey = createRequestKey || generateUUID();
      const response = await fetch(editingVisit ? `/api/clinical/visits/${editingVisit.id}` : "/api/clinical/visits", {
        method: editingVisit ? "PUT" : "POST",
        headers: { "content-type": "application/json", ...(editingVisit ? {} : { "idempotency-key": reqKey }) },
        body: JSON.stringify(payload)
      });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Lỗi lưu phiếu.");
      const visitId = body.item.id as string;

      // Visit đã lưu thành công tại đây. Đồng bộ các dòng toa thuốc đã soạn (draftLines) lên
      // server — lỗi ở bước này không rollback visit (đã lưu xong), chỉ báo lỗi để người dùng
      // biết toa thuốc chưa đồng bộ đầy đủ và có thể thử lại (mở lại Sửa, sync lại từ draft).
      try {
        await syncPrescriptionLines(visitId);
      } catch (syncError: unknown) {
        setModalError(syncError instanceof Error ? syncError.message : "Đã lưu phiếu khám nhưng lỗi khi lưu toa thuốc.");
        await load(1, submittedSearch);
        return;
      }

      closeCreate();
      await load(1, submittedSearch);
    } catch (e: unknown) {
      if (e instanceof Error && e.message) setModalError(e.message);
    } finally { setSaving(false); }
  }

  function renderAttachmentsCard(visitId: string) {
    return (
      <Card title="Ảnh & tệp đính kèm" size="small">
        {attachmentError && <Alert type="error" title={attachmentError} showIcon closable onClose={() => setAttachmentError("")} style={{ marginBottom: 12 }} />}
        <Upload
          accept="image/jpeg,image/png,image/webp,application/pdf"
          showUploadList={false}
          disabled={attachmentUploading || attachments.length >= 10}
          beforeUpload={(file) => { void uploadAttachment(visitId, file); return false; }}
        >
          <Button icon={<UploadOutlined />} loading={attachmentUploading} disabled={attachments.length >= 10}>Tải tệp lên</Button>
        </Upload>
        <div style={{ marginTop: 12 }}>
          {attachmentsLoading ? (
            <Text type="secondary">Đang tải...</Text>
          ) : attachments.length === 0 ? (
            <Text type="secondary">Chưa có tệp đính kèm.</Text>
          ) : (
            <Space orientation="vertical" style={{ width: "100%" }} size={0}>
              {attachments.map((item, index) => (
                <Flex key={item.id} align="center" justify="space-between" gap={12} style={{ padding: "10px 0", borderTop: index === 0 ? "none" : "1px solid var(--line)" }}>
                  <Flex align="center" gap={10} style={{ minWidth: 0 }}>
                    {item.contentType === "application/pdf" ? <FileTextOutlined style={{ color: "var(--muted)", fontSize: 20 }} /> : <Image width={28} height={28} style={{ objectFit: "cover", borderRadius: 4 }} src={item.thumbnailUrl} preview={{ src: item.url }} alt={item.fileName} />}
                    <div style={{ minWidth: 0 }}>
                      <a href={item.url} target="_blank" rel="noreferrer" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.fileName}</a>
                      <Text type="secondary" style={{ fontSize: 12 }}>{formatFileSize(item.size)}</Text>
                    </div>
                  </Flex>
                  <Space size={4}>
                    <Button type="text" icon={<DownloadOutlined />} href={item.url} target="_blank" rel="noreferrer" aria-label="Tải xuống" />
                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => deleteAttachment(visitId, item.id)} aria-label="Xóa tệp" />
                  </Space>
                </Flex>
              ))}
            </Space>
          )}
        </div>
      </Card>
    );
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && !modalOpen && !detailOpen && <Alert type="error" title={error} showIcon closable onClose={() => setError("")} style={{ marginBottom: 0 }} />}
      
      <div style={{ border: "1px solid var(--line)", borderRadius: 18, background: "var(--surface)", padding: 24 }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Danh sách lượt khám</Title>
          </div>
          <Space>
            <Input id="visit-search" value={search} onChange={e => setSearch(e.target.value)} onPressEnter={() => { setSubmittedSearch(search); load(1, search); }} placeholder="Mã hồ sơ, tên hoặc SĐT" prefix={<SearchOutlined style={{ color: "var(--muted)" }} />} style={{ width: 300 }} allowClear />
            <Button icon={<SearchOutlined />} onClick={() => { setSubmittedSearch(search); load(1, search); }}>Tìm kiếm</Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Lượt khám mới</Button>
          </Space>
        </Flex>

        <ClinicTable
          className="visits-table"
          dataSource={items}
          rowKey="id"
          size="small"
          loading={loading}
          pagination={{ current: page, total, pageSize: 10, onChange: (p) => load(p, submittedSearch), showSizeChanger: false, placement: ["bottomCenter"] }}
          onRow={(record) => ({ onClick: () => openDetail(record), style: { cursor: "pointer" } })}
          columns={[
            { title: "Ngày khám", dataIndex: "visitDate", width: 120, render: (v) => formatDateOnlyVi(v) },
            { title: "Bệnh nhân", width: 240, render: (_, r) => <div className="visit-patient-cell"><Text strong>{r.patient.fullName}</Text><Text type="secondary" className="visit-patient-meta">{r.patient.patientCode} {r.patient.phoneRaw ? `· ${r.patient.phoneRaw}` : ""}</Text></div> },
            { title: "Kết luận", width: 240, render: (_, r) => r.conclusion ? <Text ellipsis={{ tooltip: r.conclusion }}>{r.conclusion}</Text> : <Text type="secondary">—</Text> },
            { title: "Tổng tiền", width: 120, align: "right", render: (_, r) => <Text strong>{formatMoney(totalFor(r))} ₫</Text> },
            { title: "Thao tác", width: 80, align: "center", render: (_, r) => <Button type="text" icon={<EditOutlined />} onClick={(e) => { e.stopPropagation(); openEdit(r); }} /> }
          ]}
          scroll={{ x: 1000 }}
        />
      </div>

      {hydrated && <Modal
        className="visit-edit-modal"
        open={modalOpen} title={<ModalTitle icon={editingVisit ? <EditOutlined /> : <PlusOutlined />}>{editingVisit ? "Chỉnh sửa lượt khám" : "Tạo phiếu khám nháp"}</ModalTitle>}
        onCancel={closeCreate} onOk={submitVisit} confirmLoading={saving} okText="Lưu phiếu" width="min(1100px, calc(100vw - 32px))" destroyOnHidden forceRender
        styles={{ body: { maxHeight: "85vh", overflowX: "hidden", overflowY: "auto" } }}
      >
        {modalError && <Alert type="error" title={modalError} showIcon style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical">
          <Row gutter={16}>
            <Col span={16}>
              <Form.Item label="Bệnh nhân" required>
                {!editingVisit ? (
                  <Select
                    showSearch value={selectedPatient?.id} placeholder="Tìm tên, mã hoặc SĐT"
                    defaultActiveFirstOption={false} suffixIcon={null} filterOption={false}
                    onSearch={handlePatientSearch} notFoundContent={patientSearchLoading ? "Đang tìm..." : null}
                    onChange={(val) => { const p = patientOptions.find(o => o.id === val); if (p) setSelectedPatient(p); }}
                    options={patientOptions.map(p => ({ label: `${p.fullName} - ${p.patientCode} - ${p.phoneRaw || ""}`, value: p.id }))}
                  />
                ) : <Input disabled value={`${selectedPatient?.fullName} - ${selectedPatient?.patientCode}`} />}
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="visitDate" label="Ngày khám" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} /></Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={24}><Form.Item name="reasonForVisit" label="Lý do khám"><TextArea autoSize={{ minRows: 1, maxRows: 6 }} /></Form.Item></Col>
            <Col span={24}><Form.Item name="symptoms" label="Mô tả bệnh"><TextArea autoSize={{ minRows: 1, maxRows: 6 }} /></Form.Item></Col>
            <Col span={24}><Form.Item name="diagnosis" label="Chẩn đoán"><TextArea autoSize={{ minRows: 1, maxRows: 6 }} /></Form.Item></Col>
            <Col span={24}><Form.Item name="conclusion" label="Kết luận"><TextArea autoSize={{ minRows: 1, maxRows: 6 }} /></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="serviceFee" label="Phí dịch vụ (VND)" rules={[{ required: true, type: "number", min: 0 }]}><InputNumber step={1000} style={{ width: "100%" }} formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")} parser={(v) => Number(v?.replace(/\$\s?|(,*)/g, ""))} /></Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="revisitDate"
                label={
                  <Flex align="center" gap={12} wrap style={{ width: "100%" }}>
                    <span>Ngày hẹn tái khám</span>
                    <Space size={4}>
                      {[{ label: "1 tuần", amount: 1, unit: "week" as const }, { label: "2 tuần", amount: 2, unit: "week" as const }, { label: "1 tháng", amount: 1, unit: "month" as const }].map((option) => (
                        <Button key={option.label} size="small" onClick={() => { const base = form.getFieldValue("visitDate") ?? dayjs(); form.setFieldValue("revisitDate", base.add(option.amount, option.unit)); }}>{option.label}</Button>
                      ))}
                    </Space>
                  </Flex>
                }
                style={{ width: "100%" }}
              >
                <DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} placeholder="Không hẹn" allowClear />
              </Form.Item>
            </Col>
          </Row>
        </Form>
        
        {(() => {
          // prescription.status khác DRAFT nghĩa là đã trừ tồn kho (dispense) — toa khóa, chỉ xem.
          const dispensed = editingVisit && prescription && prescription.status !== "DRAFT";
          const editable = !dispensed;
          return (
            <Card
              title={<Space>Toa thuốc {dispensed && <Tag color="green">Đã trừ tồn kho</Tag>}</Space>}
              extra={editable && <Button type="primary" icon={<PlusOutlined />} onClick={openMedicinePicker}>Thêm thuốc</Button>}
              size="small" style={{ marginTop: 16 }}
            >
              {editingVisit && prescriptionLoading ? <p>Đang tải toa...</p> : (
                <>
                  <div className="visit-prescription-table">
                    {(() => {
                      const draftTotal = draftLines.reduce((sum, l) => sum + l.quantityBase * l.unitPrice, 0);
                      // Hợp lệ để trừ tồn: đã có preview, và tổng phân bổ hiện tại (sau khi người dùng
                      // có thể đã sửa lại) khớp đúng quantityBase của mọi dòng toa.
                      const allocationsValid = Boolean(preview) && preview!.lines.every((line) => {
                        const total = (lineAllocations[line.lineId] ?? []).reduce((sum, a) => sum + (a.quantityBase || 0), 0);
                        return total === line.quantityRequestedBase;
                      });
                      const renderFooter = (totalAmount: number) => (
                        <Flex justify="space-between" align="center" wrap>
                          {editingVisit && editable ? (
                            <Button type="primary" onClick={() => dispensePrescription(editingVisit.id)} loading={dispensing} disabled={!allocationsValid || draftLines.length === 0}>Trừ tồn kho</Button>
                          ) : <span />}
                          <Space orientation="vertical" size={0} style={{ alignItems: "flex-end" }}>
                            <Text>Tổng toa: {formatMoney(totalAmount)} ₫</Text>
                            <Text strong>Tổng tiền: {formatMoney(watchedServiceFee + totalAmount)} ₫</Text>
                          </Space>
                        </Flex>
                      );
                      return dispensed ? (
                        <ClinicTable<PrescriptionLine>
                          dataSource={prescription.lines} rowKey="id" pagination={false} size="small" scroll={{ x: 750 }}
                          columns={[
                            { title: "Thuốc", render: (_, r) => r.medicine.name },
                            { title: "SL", width: 80, dataIndex: "quantityBase" },
                            { title: "Ghi chú", width: 160, render: (_, r) => r.notes || <Text type="secondary">—</Text> },
                            { title: "Quy cách", width: 100, render: (_, r) => `${r.unitBaseSnapshot} x ${r.conversionUnitSnapshot}` },
                            { title: "Đơn giá", width: 100, align: "right", render: (_, r) => formatMoney(r.unitPriceSnapshot) },
                            { title: "Thành tiền", width: 100, align: "right", render: (_, r) => formatMoney(r.lineAmount) },
                          ]}
                          footer={() => renderFooter(prescription.totalAmount)}
                        />
                      ) : (
                        <ClinicTable<DraftLine>
                          dataSource={draftLines} rowKey="tempId" pagination={false} size="small" scroll={{ x: 750 }}
                          expandable={editable && editingVisit ? {
                            expandedRowKeys: expandedLineKeys,
                            onExpand: (expanded, record) => setExpandedLineKeys(expanded ? [record.tempId] : []),
                            rowExpandable: (record) => Boolean(record.lineId),
                            expandedRowRender: (record) => {
                              const line = preview?.lines.find((l) => l.lineId === record.lineId);
                              if (previewLoading) return <p>Đang kiểm tra tồn...</p>;
                              if (!line) return null;
                              const currentAllocations = lineAllocations[line.lineId] ?? [];
                              const allocatedTotal = currentAllocations.reduce((sum, a) => sum + (a.quantityBase || 0), 0);
                              const matched = allocatedTotal === line.quantityRequestedBase;
                              const usedStockIds = new Set(currentAllocations.map((a) => a.stockId));
                              const addableCandidates = line.availableCandidates.filter((c) => !usedStockIds.has(c.stockId));
                              return (
                                <div>
                                  <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
                                    <Text type="secondary">Chọn lô/vị trí xuất cho &quot;{line.medicineName}&quot;</Text>
                                    <Text type={matched ? "success" : "danger"} strong>{allocatedTotal}/{line.quantityRequestedBase}</Text>
                                  </Flex>
                                  <ClinicTable
                                    dataSource={currentAllocations} rowKey="stockId" size="small" pagination={false}
                                    locale={{ emptyText: "Chưa có lô nào được chọn" }}
                                    columns={[
                                      { title: "Vị trí", render: (_, a) => line.availableCandidates.find((c) => c.stockId === a.stockId)?.locationCode ?? "—" },
                                      { title: "Số lô", render: (_, a) => line.availableCandidates.find((c) => c.stockId === a.stockId)?.lotNumber ?? "—" },
                                      { title: "Hạn dùng", render: (_, a) => formatDateOnlyVi(line.availableCandidates.find((c) => c.stockId === a.stockId)?.expiryDate ?? null) },
                                      { title: "Tồn lô", width: 90, align: "right", render: (_, a) => line.availableCandidates.find((c) => c.stockId === a.stockId)?.qtyOnHand ?? 0 },
                                      { title: "SL lấy", width: 100, render: (_, a) => <InputNumber min={0} max={line.availableCandidates.find((c) => c.stockId === a.stockId)?.qtyOnHand} value={a.quantityBase} onChange={(val) => setAllocationQuantity(line.lineId, a.stockId, val || 0)} style={{ width: "100%" }} /> },
                                      { title: "", width: 50, align: "center", render: (_, a) => <Button type="text" danger icon={<DeleteOutlined />} onClick={() => removeAllocation(line.lineId, a.stockId)} /> },
                                    ]}
                                  />
                                  {addableCandidates.length > 0 && (
                                    <Select
                                      showSearch placeholder="Thêm lô khác" style={{ width: "100%", marginTop: 8 }} value={null}
                                      optionFilterProp="label"
                                      onChange={(stockId) => { if (stockId) addAllocation(line.lineId, stockId); }}
                                      options={addableCandidates.map((c) => ({ value: c.stockId, label: `${c.locationCode} · Lô ${c.lotNumber} · HD ${formatDateOnlyVi(c.expiryDate)} · Tồn ${c.qtyOnHand}` }))}
                                    />
                                  )}
                                </div>
                              );
                            },
                          } : undefined}
                          onRow={(record) => editable && editingVisit && record.lineId ? {
                            onClick: () => {
                              const willExpand = !expandedLineKeys.includes(record.tempId);
                              setExpandedLineKeys(willExpand ? [record.tempId] : []);
                              if (willExpand && !preview) void checkPrescriptionStock(editingVisit.id);
                            },
                            style: { cursor: "pointer" },
                          } : {}}
                          columns={[
                            { title: "Thuốc", render: (_, r) => editingLineId === r.tempId ? <Select showSearch optionFilterProp="label" value={editingLineMedicineId} onChange={setEditingLineMedicineId} style={{width: "100%"}} options={medicines.map(m => ({label: m.name, value: m.id}))}/> : r.medicineName },
                            { title: "SL", width: 80, render: (_, r) => editingLineId === r.tempId ? <InputNumber min={1} value={editingLineQuantity} onChange={setEditingLineQuantity} style={{width: 60}} /> : <Text strong type={r.quantityBase < (medicineStock[r.medicineId] ?? 0) ? "success" : "danger"}>{r.quantityBase}</Text> },
                            { title: "Tồn kho", width: 90, align: "right", render: (_, r) => medicineStock[r.medicineId] ?? 0 },
                            { title: "Đơn giá", width: 120, align: "right", render: (_, r) => editingLineId === r.tempId ? <InputNumber min={0} step={1000} value={editingLineUnitPrice} onChange={setEditingLineUnitPrice} style={{width: "100%"}} /> : formatMoney(r.unitPrice) },
                            { title: "Thành tiền", width: 120, align: "right", render: (_, r) => formatMoney(r.quantityBase * r.unitPrice) },
                            { title: "Ghi chú", width: 160, render: (_, r) => editingLineId === r.tempId ? <Input value={editingLineNotes} onChange={(e) => setEditingLineNotes(e.target.value)} maxLength={500} /> : (r.notes || <Text type="secondary">—</Text>) },
                            { title: "", width: 100, align: "center", render: (_, r) => editingLineId === r.tempId ? <Space onClick={(e) => e.stopPropagation()}><Button type="text" icon={<SaveOutlined/>} onClick={saveDraftLineEdit} /><Button type="text" icon={<CloseOutlined/>} onClick={() => setEditingLineId(null)} /></Space> : <Space onClick={(e) => e.stopPropagation()}><Button type="text" icon={<EditOutlined/>} onClick={() => { setEditingLineId(r.tempId); setEditingLineMedicineId(r.medicineId); setEditingLineQuantity(r.quantityBase); setEditingLineNotes(r.notes); setEditingLineUnitPrice(r.unitPrice); }}/><Button type="text" danger icon={<DeleteOutlined/>} onClick={() => removeDraftLine(r.tempId)}/></Space> },
                          ]}
                          footer={() => renderFooter(draftTotal)}
                        />
                      );
                    })()}
                  </div>
                  {dispenseError && <Alert style={{ marginTop: 12 }} type="error" title={dispenseError} showIcon closable onClose={() => setDispenseError("")} />}
                </>
              )}
            </Card>
          );
        })()}

        {editingVisit && <div style={{ marginTop: 16 }}>{renderAttachmentsCard(editingVisit.id)}</div>}
      </Modal>}

      <Modal
        open={medicinePickerOpen} title={<ModalTitle icon={<SearchOutlined />}>Chọn thuốc</ModalTitle>}
        onCancel={() => setMedicinePickerOpen(false)} onOk={confirmMedicinePicker} okText="OK"
        width="min(800px, calc(100vw - 32px))" destroyOnHidden mask={{ closable: false }}
        styles={{ body: { maxWidth: "100%", overflowX: "hidden" } }}
      >
        <Input
          placeholder="Tìm theo tên thuốc" value={medicinePickerSearch}
          onChange={(e) => setMedicinePickerSearch(e.target.value)} prefix={<SearchOutlined />}
          style={{ marginBottom: 16 }}
        />
        <ClinicTable
          dataSource={medicines.filter((m) => m.name.toLocaleLowerCase().includes(medicinePickerSearch.trim().toLocaleLowerCase()))}
          rowKey="id" size="small" scroll={{ y: 400 }} pagination={false}
          rowSelection={{ selectedRowKeys: selectedMedicineIds, onChange: (selectedKeys) => setSelectedMedicineIds(selectedKeys as string[]), preserveSelectedRowKeys: true }}
          columns={[
            { title: "Tên thuốc", dataIndex: "name" },
            { title: "Đơn vị", dataIndex: "unitBase", width: 100 },
            { title: "Giá", dataIndex: "price", width: 120, render: (v: number) => formatMoney(v ?? 0) },
          ]}
        />
      </Modal>

      <Modal
        className="visit-detail-modal"
        open={detailOpen} title={<ModalTitle icon={<EyeOutlined />}>{`Chi tiết lượt khám - ${selectedVisit?.patient.fullName || ""}`}</ModalTitle>}
        onCancel={() => setDetailOpen(false)}
        footer={<Space><Button icon={<PrinterOutlined />} onClick={() => selectedVisit && window.open(`/visits/${selectedVisit.id}/print`, "_blank")} disabled={!selectedVisit}>In phiếu</Button><Button icon={<PrinterOutlined />} onClick={() => selectedVisit && window.open(`/visits/${selectedVisit.id}/print-prescription`, "_blank")} disabled={!selectedVisit}>In toa</Button><Button onClick={() => setDetailOpen(false)}>Đóng</Button></Space>}
        width={800}
        styles={{ body: { maxHeight: "70vh", overflowX: "hidden", overflowY: "auto" } }}
      >
        {detailLoading ? <p>Đang tải...</p> : selectedVisit && (
          <Space orientation="vertical" style={{ width: "100%" }} size="large">
            <Descriptions bordered size="small" column={2}>
              <Descriptions.Item label="Ngày khám">{formatDateOnlyVi(selectedVisit.visitDate)}</Descriptions.Item>
              <Descriptions.Item label="Ngày hẹn tái khám">{selectedVisit.revisitDate ? formatDateOnlyVi(selectedVisit.revisitDate) : "—"}</Descriptions.Item>
              <Descriptions.Item label="Lý do" span={2}>{selectedVisit.reasonForVisit || "—"}</Descriptions.Item>
              <Descriptions.Item label="Mô tả bệnh" span={2}>{selectedVisit.symptoms || "—"}</Descriptions.Item>
              <Descriptions.Item label="Chẩn đoán" span={2}>{selectedVisit.diagnosis || "—"}</Descriptions.Item>
              <Descriptions.Item label="Kết luận" span={2}>{selectedVisit.conclusion || "—"}</Descriptions.Item>
            </Descriptions>
            
            <Card title={<Space>Toa thuốc {prescription && prescription.status !== "DRAFT" && <Tag color="green">Đã trừ tồn kho</Tag>}</Space>} size="small">
              <div className="visit-prescription-table">
                <ClinicTable dataSource={prescription?.lines || []} rowKey="id" pagination={false} size="small" scroll={{ x: 560 }} columns={[{ title: "Thuốc", dataIndex: ["medicine", "name"] }, { title: "SL", dataIndex: "quantityBase" }, { title: "Quy cách", render: (_, r) => `${r.unitBaseSnapshot} x ${r.conversionUnitSnapshot}` }, { title: "Thành tiền", align: "right", render: (_, r) => formatMoney(r.lineAmount) }]} footer={() => <Text strong style={{ float: "right" }}>Tổng toa: {formatMoney(prescription?.totalAmount || 0)} ₫</Text>} />
              </div>
            </Card>

            <Space orientation="vertical" style={{ width: "100%" }} size={4}>
              <Flex justify="space-between"><Text type="secondary">Phí dịch vụ</Text><Text>{formatMoney(selectedVisit.serviceFee)} ₫</Text></Flex>
              <Flex justify="space-between"><Text strong>Tổng tiền</Text><Text strong style={{ fontSize: 16 }}>{formatMoney(totalFor(selectedVisit))} ₫</Text></Flex>
            </Space>

            {renderAttachmentsCard(selectedVisit.id)}
          </Space>
        )}
      </Modal>
    </div>
  );
}

