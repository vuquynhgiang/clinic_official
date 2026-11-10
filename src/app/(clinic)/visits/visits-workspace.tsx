"use client";

import { visitAmountDue } from "@/shared/visit-amount";
import { useCan } from "@/app/components/permissions";
import { READ_ONLY_HINT } from "@/app/components/subscription-read-only";
import { PageHeading } from "@/app/components/page-heading";
import { clinicToday as clinicTodayIso, formatDateOnlyVi } from "@/shared/clinic-date";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Button, Checkbox, DatePicker, Tooltip, Form, Input, Modal, Select, Space, Typography, Flex, Card, InputNumber, Row, Col, Descriptions, Upload, Image, Tag
} from "antd";
import { ClinicTable } from "@/app/components/clinic-table";
import { BodyMapPicker } from "@/app/components/body-map-picker";
import { BodySiteHistory } from "@/app/components/body-site-history";
import { ModalTitle } from "@/app/components/modal-title";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { bodySiteLabel, type BodySiteValue } from "@/shared/body-regions";
import { CheckCircleOutlined, UndoOutlined, EditOutlined, PlusOutlined, SearchOutlined, EyeOutlined, DeleteOutlined, SaveOutlined, CloseOutlined, PrinterOutlined, UploadOutlined, FileTextOutlined, DownloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useTableColumns } from "@/app/table-preferences";
import { generateUUID } from "@/app/uuid";

const { Text, Title } = Typography;
const { TextArea } = Input;

type VisitStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";
type ClinicalFields = { reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; serviceFee: number; revisitDate: string | null };
type MedicineOption = { id: string; name: string; unitBase: "Hộp" | "Cái"; price: number; conversionUnit: number; active: boolean };
type PrescriptionLine = { id: string; prescriptionId: string; medicineId: string; quantityBase: number; unitBaseSnapshot: "Hộp" | "Cái"; conversionUnitSnapshot: number; unitPriceSnapshot: number; lineAmount: number; externalPurchase: boolean; notes: string; createdAt: string; medicine: { id: string; name: string; active: boolean } };
type Prescription = { id: string; visitId: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmount: number; lines: PrescriptionLine[] };
type FefoAllocation = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; quantityBase: number };
type FefoExcluded = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; qtyOnHand: number; reasonCode: string };
type FefoAvailableCandidate = { stockId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; qtyOnHand: number };
type FefoPreviewLine = { lineId: string; medicineId: string; medicineName: string; quantityRequestedBase: number; quantityAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; allocations: FefoAllocation[]; excluded: FefoExcluded[]; availableCandidates: FefoAvailableCandidate[] };
type FefoPreview = { prescriptionId: string; visitId: string; clinicDate: string; totalRequestedBase: number; totalAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; lines: FefoPreviewLine[] };
type Visit = { id: string; visitCode: string | null; patientId: string; visitDate: string; status: VisitStatus; patient: PatientOption; prescription: { id: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmount: number } } & ClinicalFields & { totalAmount: number; bodySites?: BodySiteValue[]; cancelReason?: string | null; cancelledAt?: string | null; reopenReason?: string | null; reopenedAt?: string | null; cashierEnabled?: boolean; due?: number; paid?: number; outstanding?: number; payments?: Array<{ id: string; amount: number; method: "CASH" | "TRANSFER" | "CARD" | null }> };
type StockDeductionItem = { medicineId: string; medicineName: string; locationCode: string; lotNumber: string; expiryDate: string | null; quantityBase: number };
type PatientOption = { id: string; patientCode: string; fullName: string; gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định"; phoneRaw: string | null; birthDate: string | null };
type VisitAttachment = { id: string; fileName: string; contentType: string; size: number; createdAt: string; url: string; thumbnailUrl: string };
// Dòng toa thuốc đang soạn trong form (chưa gửi server). lineId có giá trị nghĩa là dòng
// này đã tồn tại trên server (đang Sửa) — dùng để so sánh lúc Lưu: biết dòng nào mới thêm
// (không có lineId), dòng nào đổi nội dung (có lineId, khác bản gốc), dòng nào bị xóa
// (có lineId trong bản gốc nhưng không còn trong draftLines).
type DraftLine = { tempId: string; lineId: string | null; medicineId: string; medicineName: string; quantityBase: number; notes: string; unitPrice: number; externalPurchase: boolean };

function formatMoney(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function formatFileSize(bytes: number) { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`; return `${(bytes / (1024 * 1024)).toFixed(1)} MB`; }
function totalFor(visit: Visit) { return visit.totalAmount ?? visitAmountDue({ serviceFee: visit.serviceFee, prescriptionAmount: visit.prescription.totalAmount }); }
function reasonLabel(reasonCode: string) { return ({ INACTIVE_MEDICINE: "Thuốc ngừng", INACTIVE_LOCATION: "Vị trí ngừng", ZERO_STOCK: "Tồn = 0", MISSING_EXPIRY: "Thiếu HSD", EXPIRED: "Hết hạn" } as Record<string, string>)[reasonCode] ?? reasonCode; }

export function VisitsWorkspace({ initialItems, initialTotal, initialTotalPages, initialSelectedVisit, initialPatientId, initialSearch = "" }: { initialItems: Visit[]; initialTotal: number; initialTotalPages: number; initialSelectedVisit: Visit | null; initialPatientId: string | null; initialSearch?: string }) {
  const can = useCan();
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [page, setPage] = useState(1);
  const [submittedSearch, setSubmittedSearch] = useState(initialSearch);
  const [filters, setFilters] = useState<Record<string, string[]>>({ status: [], period: [], revisit: [] });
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
  // Hộp thoại xác nhận hoàn thành: hiện các lô sẽ bị trừ (FEFO, chỉnh được) trước khi chốt phiếu.
  const [completeDialog, setCompleteDialog] = useState<{ visitId: string; label: string; stockLineCount: number; externalLineCount: number; alreadyDeducted: boolean } | null>(null);
  const [completingRowId, setCompletingRowId] = useState<string | null>(null);
  // Hủy phiếu đã hoàn thành: xem trước phần kho sẽ được hoàn lại, bắt buộc nhập lý do.
  const [reopenTarget, setReopenTarget] = useState<Visit | null>(null);
  const [reopenReasonText, setReopenReasonText] = useState("");
  const [reopenItems, setReopenItems] = useState<StockDeductionItem[] | null>(null);
  const [reopenError, setReopenError] = useState("");
  const [reopening, setReopening] = useState(false);
  const reopenKeyRef = useRef("");
  const completeKeyRef = useRef("");
  const [dispensing, setDispensing] = useState(false);
  const [dispenseError, setDispenseError] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [attachments, setAttachments] = useState<VisitAttachment[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(false);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  
  const [form] = Form.useForm();
  const selectedBodySites = (Form.useWatch("bodySites", form) as BodySiteValue[] | undefined) ?? [];
  const watchedServiceFee: number = Form.useWatch("serviceFee", form) || 0;

  useEffect(() => { setHydrated(true); }, []);
  
  const listRequestRef = useRef(0);
  const patientSearchRequestRef = useRef(0);
  const detailRequestRef = useRef(0);
  const prescriptionRequestRef = useRef(0);
  const activeVisitIdRef = useRef<string | null>(initialSelectedVisit?.id ?? null);
  const previewRequestRef = useRef(0);
  const createFlowRef = useRef(0);

  const load = useCallback(async (nextPage = page, nextSearch = submittedSearch, nextFilters = filters) => {
    const requestId = ++listRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: "10", search: nextSearch });
      for (const key of ["status", "period", "revisit"]) if (nextFilters[key]?.length) params.set(key, nextFilters[key].join(","));
      const response = await fetch(`/api/clinical/visits?${params}`);
      const body = await response.json();
      if (requestId !== listRequestRef.current) return;
      if (!response.ok) { setError(response.status === 401 ? "Phiên đăng nhập hết hạn." : body.error?.message ?? "Lỗi tải lượt khám."); return; }
      setItems(body.items ?? []); setTotal(body.total ?? 0); setTotalPages(body.totalPages ?? 1); setPage(nextPage); setError("");
    } catch { if (requestId === listRequestRef.current) setError("Lỗi kết nối tải lượt khám."); }
    finally { if (requestId === listRequestRef.current) setLoading(false); }
  }, [filters, page, submittedSearch]);

  // Thanh tìm kiếm chung (icon cạnh chuông) điều khiển danh sách này. "Thời gian" và "Tái khám" chỉ chọn một nên khi chọn mới thì thay giá trị cũ.
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: "Mã hồ sơ, tên hoặc SĐT",
    groups: [
      { key: "status", options: [{ value: "DRAFT", label: "Nháp" }, { value: "CONFIRMED", label: "Đã hoàn thành" }, { value: "CANCELLED", label: "Đã hủy" }] },
      { key: "period", options: [{ value: "today", label: "Hôm nay" }, { value: "7d", label: "7 ngày gần đây" }, { value: "30d", label: "30 ngày gần đây" }] },
      { key: "revisit", options: [{ value: "has", label: "Có hẹn tái khám" }] },
    ],
    state: { query: submittedSearch, filters },
    onChange: (next) => {
      const single = (key: string) => (next.filters[key]?.length > 1 ? next.filters[key].filter((value) => !filters[key]?.includes(value)).slice(-1) : next.filters[key] ?? []);
      const normalized = { ...next.filters, period: single("period") };
      setSubmittedSearch(next.query); setFilters(normalized); void load(1, next.query, normalized);
    },
  }), [filters, load, submittedSearch]);
  usePageSearch(searchConfig);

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
      quantityBase: line.quantityBase, notes: line.notes, unitPrice: line.unitPriceSnapshot, externalPurchase: line.externalPurchase,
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
      return { tempId: generateUUID(), lineId: null, medicineId, medicineName: medicine?.name ?? "", quantityBase: 1, notes: "", unitPrice: medicine?.price ?? 0, externalPurchase: false };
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
        const response = await fetch(`/api/clinical/visits/${visitId}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: line.medicineId, quantityBase: line.quantityBase, notes: line.notes, unitPrice: line.unitPrice, externalPurchase: line.externalPurchase }) });
        if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error?.message ?? `Lỗi thêm dòng "${line.medicineName}".`); }
        continue;
      }
      const prev = originalById.get(line.lineId);
      if (prev && prev.medicineId === line.medicineId && prev.quantityBase === line.quantityBase && prev.notes === line.notes && prev.unitPrice === line.unitPrice && prev.externalPurchase === line.externalPurchase) continue;
      const response = await fetch(`/api/clinical/visits/${visitId}/prescription/lines/${line.lineId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: line.medicineId, quantityBase: line.quantityBase, notes: line.notes, unitPrice: line.unitPrice, externalPurchase: line.externalPurchase }) });
      if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error?.message ?? `Lỗi sửa dòng "${line.medicineName}".`); }
    }
  }

  /** Xem trước phân bổ lô FEFO cho các dòng cần trừ kho; trả null (và báo lỗi) nếu không xem trước được. */
  async function loadPreview(visitId: string, reportError: (message: string) => void): Promise<FefoPreview | null> {
    const requestId = ++previewRequestRef.current;
    setPreviewLoading(true); setPreview(null);
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription/preview`, { method: "POST" });
      const body = await response.json();
      if (!response.ok || !body.preview) throw new Error(body.error?.message ?? "Không thể kiểm tra tồn kho.");
      if (requestId !== previewRequestRef.current) return null;
      setPreview(body.preview);
      const nextAllocations: Record<string, Array<{ stockId: string; quantityBase: number }>> = {};
      for (const line of body.preview.lines as FefoPreviewLine[]) {
        nextAllocations[line.lineId] = line.allocations.map((a) => ({ stockId: a.stockId, quantityBase: a.quantityBase }));
      }
      setLineAllocations(nextAllocations);
      return body.preview as FefoPreview;
    } catch (err: unknown) {
      reportError(err instanceof Error ? err.message : "Không thể kiểm tra tồn kho.");
      return null;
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

  /** Xác nhận hoàn thành: một lệnh duy nhất chốt phiếu và trừ kho theo toa (bỏ qua dòng mua ngoài). */
  async function confirmComplete() {
    if (!completeDialog || dispensing) return;
    const { visitId } = completeDialog;
    setDispensing(true); setDispenseError("");
    try {
      const allocations = preview ? preview.lines.flatMap((line) => (lineAllocations[line.lineId] ?? []).filter((a) => a.quantityBase > 0).map((a) => ({ lineId: line.lineId, stockId: a.stockId, quantityBase: a.quantityBase }))) : [];
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/complete`, { method: "POST", headers: { "idempotency-key": completeKeyRef.current, "content-type": "application/json" }, body: JSON.stringify({ allocations }) });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể hoàn thành phiếu khám.");
      setCompleteDialog(null);
      if (modalOpen) closeCreate();
      await load(1, submittedSearch);
    } catch (err: unknown) {
      setDispenseError(err instanceof Error ? err.message : "Không thể hoàn thành phiếu khám.");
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
      bodySites: item.bodySites ?? [],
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

  /**
   * Lưu phiếu khám và đồng bộ dòng toa lên server (không đóng form). Trả về id lượt khám, hoặc null nếu lỗi
   * (lỗi đã hiện ở form). Tạo mới thì chuyển form sang chế độ sửa của phiếu vừa tạo để các thao tác sau không tạo trùng.
   */
  async function persistVisit(): Promise<{ visitId: string } | null> {
    try {
      const values = await form.validateFields();
      if (!selectedPatient && !editingVisit) { setModalError("Hãy chọn một bệnh nhân."); return null; }
      setModalError("");
      const payload = {
        patientId: selectedPatient?.id ?? editingVisit?.patientId,
        visitDate: values.visitDate.format("YYYY-MM-DD"),
        reasonForVisit: values.reasonForVisit || "",
        symptoms: values.symptoms || "",
        diagnosis: values.diagnosis || "",
        conclusion: values.conclusion || "",
        serviceFee: values.serviceFee || 0,
        revisitDate: values.revisitDate ? values.revisitDate.format("YYYY-MM-DD") : null,
        bodySites: values.bodySites ?? [],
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
        return null;
      }

      if (!editingVisit) {
        // Phiếu mới đã có id: chuyển form sang sửa phiếu này (nạp lại dòng toa từ server) để lần lưu sau là PUT, không POST trùng.
        activateVisit(visitId);
        setEditingVisit(body.item as Visit);
        setCreateRequestKey("");
      }
      return { visitId };
    } catch (e: unknown) {
      if (e instanceof Error && e.message) setModalError(e.message);
      return null;
    }
  }

  async function submitVisit() {
    if (saving) return;
    setSaving(true);
    try {
      const saved = await persistVisit();
      if (saved) { closeCreate(); await load(1, submittedSearch); }
    } finally { setSaving(false); }
  }

  /**
   * Chuẩn bị hộp thoại hoàn thành cho một phiếu đã lưu: tải toa và xem trước vị trí/lô xuất kho (FEFO) cho các dòng
   * cần trừ kho. Dùng chung cho nút trong form và nút ngoài danh sách. Trả false (đã báo lỗi) nếu không mở được.
   */
  async function openCompleteDialog(visitId: string, label: string, reportError: (message: string) => void): Promise<boolean> {
    setDispenseError("");
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription`);
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể tải toa thuốc.");
      const lines = (body.item.lines ?? []) as PrescriptionLine[];
      const stockLines = lines.filter((line) => !line.externalPurchase);
      // Toa đã trừ kho từ trước (quy trình cũ) hoặc không có dòng cần trừ: không cần chọn vị trí xuất.
      const alreadyDeducted = body.item.status !== "DRAFT";
      const needsStock = stockLines.length > 0 && !alreadyDeducted;
      if (needsStock) {
        if (!await loadPreview(visitId, reportError)) return false;
      } else { setPreview(null); setLineAllocations({}); }
      completeKeyRef.current = generateUUID();
      setCompleteDialog({ visitId, label, stockLineCount: needsStock ? stockLines.length : 0, externalLineCount: lines.length - stockLines.length, alreadyDeducted });
      return true;
    } catch (e: unknown) {
      reportError(e instanceof Error ? e.message : "Không thể chuẩn bị hoàn thành phiếu.");
      return false;
    }
  }

  /** Từ form: lưu các thay đổi rồi mở hộp thoại chọn vị trí xuất kho. */
  async function startComplete() {
    if (saving || dispensing) return;
    setSaving(true);
    try {
      const saved = await persistVisit();
      if (!saved) return;
      const patientName = selectedPatient?.fullName ?? editingVisit?.patient.fullName ?? "";
      await openCompleteDialog(saved.visitId, [editingVisit?.visitCode, patientName].filter(Boolean).join(" · "), setModalError);
    } finally { setSaving(false); }
  }

  async function openReopenDialog(visit: Visit) {
    setReopenTarget(visit); setReopenReasonText(""); setReopenError(""); setReopenItems(null);
    reopenKeyRef.current = generateUUID();
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visit.id)}/stock-deductions`);
      const body = await response.json();
      if (!response.ok || !body.items) throw new Error(body.error?.message ?? "Không thể tải danh sách xuất kho của phiếu.");
      setReopenItems(body.items as StockDeductionItem[]);
    } catch (err: unknown) {
      setReopenError(err instanceof Error ? err.message : "Không thể tải danh sách xuất kho của phiếu.");
    }
  }

  async function confirmReopen() {
    if (!reopenTarget || reopening || !reopenReasonText.trim()) return;
    setReopening(true); setReopenError("");
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(reopenTarget.id)}/reopen`, { method: "POST", headers: { "idempotency-key": reopenKeyRef.current, "content-type": "application/json" }, body: JSON.stringify({ reason: reopenReasonText.trim() }) });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể mở lại phiếu khám.");
      const reopenedId = reopenTarget.id;
      setReopenTarget(null);
      setDetailOpen(false);
      await load(1, submittedSearch);
      // Phiếu đã về nháp: mở thẳng form chỉnh sửa để bác sĩ sửa rồi hoàn thành lại.
      const detail = await fetch(`/api/clinical/visits/${encodeURIComponent(reopenedId)}`).then((r) => r.ok ? r.json() : null).catch(() => null);
      if (detail?.item) openEdit(detail.item as Visit);
    } catch (err: unknown) {
      setReopenError(err instanceof Error ? err.message : "Không thể mở lại phiếu khám.");
    } finally { setReopening(false); }
  }

  /** Từ danh sách: hoàn thành phiếu nháp đã lưu, không cần mở form sửa. */
  async function completeFromList(record: Visit) {
    if (completingRowId || dispensing) return;
    setCompletingRowId(record.id); setError("");
    try {
      await openCompleteDialog(record.id, [record.visitCode, record.patient.fullName].filter(Boolean).join(" · "), setError);
    } finally { setCompletingRowId(null); }
  }

  /** Bảng chọn lô cho một dòng thuốc: mặc định theo FEFO, bác sĩ có thể đổi số lượng, thêm hoặc bỏ lô. */
  function renderAllocationEditor(line: FefoPreviewLine) {
    const currentAllocations = lineAllocations[line.lineId] ?? [];
    const allocatedTotal = currentAllocations.reduce((sum, a) => sum + (a.quantityBase || 0), 0);
    const matched = allocatedTotal === line.quantityRequestedBase;
    const usedStockIds = new Set(currentAllocations.map((a) => a.stockId));
    const addableCandidates = line.availableCandidates.filter((c) => !usedStockIds.has(c.stockId));
    return (
      <div key={line.lineId} style={{ marginBottom: 16 }}>
        <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
          <Text strong>{line.medicineName}</Text>
          <Text type={matched ? "success" : "danger"} strong>{allocatedTotal}/{line.quantityRequestedBase}</Text>
        </Flex>
        {!line.fullyAvailable && <Alert type="error" showIcon style={{ marginBottom: 8 }} title={`Thiếu ${line.shortageBase} đơn vị trong kho. Nhập thêm kho hoặc tích "Mua ngoài" cho dòng này.`} />}
        <ClinicTable
          dataSource={currentAllocations} rowKey="stockId" size="small" pagination={false}
          locale={{ emptyText: "Chưa có lô nào được chọn" }}
          columns={[
            { title: "Vị trí xuất", render: (_, a) => <Text strong>{line.availableCandidates.find((c) => c.stockId === a.stockId)?.locationCode ?? "—"}</Text> },
            { title: "Số lô", render: (_, a) => line.availableCandidates.find((c) => c.stockId === a.stockId)?.lotNumber ?? "—" },
            { title: "Hạn dùng", render: (_, a) => formatDateOnlyVi(line.availableCandidates.find((c) => c.stockId === a.stockId)?.expiryDate ?? null) },
            { title: "Tồn lô", width: 90, align: "right", render: (_, a) => line.availableCandidates.find((c) => c.stockId === a.stockId)?.qtyOnHand ?? 0 },
            { title: "SL lấy", width: 100, render: (_, a) => <InputNumber min={0} max={line.availableCandidates.find((c) => c.stockId === a.stockId)?.qtyOnHand} value={a.quantityBase} onChange={(val) => setAllocationQuantity(line.lineId, a.stockId, val || 0)} style={{ width: "100%" }} /> },
            { title: "", width: 50, align: "center", render: (_, a) => <Button type="text" danger icon={<DeleteOutlined />} aria-label="Bỏ lô" onClick={() => removeAllocation(line.lineId, a.stockId)} /> },
          ]}
        />
        {addableCandidates.length > 0 && (
          <Select
            showSearch={{ optionFilterProp: "label" }} placeholder="Thêm vị trí/lô khác để xuất" style={{ width: "100%", marginTop: 8 }} value={null}
            onChange={(stockId) => { if (stockId) addAllocation(line.lineId, stockId); }}
            options={addableCandidates.map((c) => ({ value: c.stockId, label: `${c.locationCode} · Lô ${c.lotNumber} · HD ${formatDateOnlyVi(c.expiryDate)} · Tồn ${c.qtyOnHand}` }))}
          />
        )}
      </div>
    );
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
      
      <div>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <PageHeading title="Danh sách lượt khám" note="Dùng biểu tượng tìm kiếm cạnh chuông để tìm theo mã hồ sơ, tên hoặc SĐT; lọc theo trạng thái, thời gian và tái khám." />
          <Space>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate} disabled={!can("visit.write")} title={can("visit.write") ? undefined : READ_ONLY_HINT}>Lượt khám mới</Button>
          </Space>
        </Flex>

        <ClinicTable
          className="visits-table list-table"
          dataSource={items}
          rowKey="id"
          size="small"
          loading={loading}
          pagination={{ current: page, total, pageSize: 10, onChange: (p) => load(p, submittedSearch), showSizeChanger: false, placement: ["bottomCenter"] }}
          onRow={(record) => ({ onClick: () => openDetail(record), style: { cursor: "pointer" } })}
          columns={[
            { title: "Mã phiếu", dataIndex: "visitCode", width: 110, render: (v) => v ? <Text style={{ fontFamily: '"Fira Code", monospace', fontWeight: 600, color: "var(--primary-dark)" }}>{v}</Text> : <Text type="secondary">—</Text> },
            { title: "Ngày khám", dataIndex: "visitDate", width: 120, render: (v) => formatDateOnlyVi(v) },
            { title: "Bệnh nhân", width: 200, dataIndex: ["patient", "fullName"] },
            { title: "Kết luận", width: 240, render: (_, r) => r.conclusion ? <Text ellipsis={{ tooltip: r.conclusion }}>{r.conclusion}</Text> : <Text type="secondary">—</Text> },
            { title: "Trạng thái", dataIndex: "status", width: 120, render: (v: VisitStatus) => v === "CONFIRMED" ? <Tag color="green">Hoàn thành</Tag> : v === "CANCELLED" ? <Tag>Đã hủy</Tag> : <Tag color="warning">Nháp</Tag> },
            { title: "Thao tác", width: 100, align: "center", render: (_, r) => r.status === "DRAFT" ? (
              <Space size={4}>
                <Tooltip title="Sửa phiếu nháp"><Button type="text" icon={<EditOutlined />} aria-label={`Sửa phiếu ${r.visitCode ?? ""}`} onClick={(e) => { e.stopPropagation(); openEdit(r); }} /></Tooltip>
                <Tooltip title="Hoàn thành phiếu (trừ kho)"><Button type="text" icon={<CheckCircleOutlined style={{ color: "var(--accent)" }} />} loading={completingRowId === r.id} aria-label={`Hoàn thành phiếu ${r.visitCode ?? ""}`} onClick={(e) => { e.stopPropagation(); void completeFromList(r); }} /></Tooltip>
              </Space>
            ) : r.status === "CONFIRMED" ? (
              <Tooltip title="Mở lại để chỉnh sửa (hoàn kho)"><Button type="text" icon={<UndoOutlined />} aria-label={`Mở lại phiếu ${r.visitCode ?? ""}`} onClick={(e) => { e.stopPropagation(); void openReopenDialog(r); }} /></Tooltip>
            ) : <Text type="secondary" style={{ fontSize: 12 }}>Đã hủy</Text> }
          ]}
          scroll={{ x: 1070 }}
        />
      </div>

      {hydrated && <Modal
        className="visit-edit-modal"
        open={modalOpen} title={<ModalTitle icon={editingVisit ? <EditOutlined /> : <PlusOutlined />}>{editingVisit ? "Chỉnh sửa lượt khám" : "Tạo phiếu khám nháp"}</ModalTitle>}
        onCancel={closeCreate}
        footer={<Space><Button onClick={closeCreate} disabled={saving}>Hủy</Button><Button onClick={() => void submitVisit()} loading={saving && !dispensing}>Lưu nháp</Button><Button type="primary" icon={<CheckCircleOutlined />} onClick={() => void startComplete()} loading={saving || dispensing}>Hoàn thành phiếu</Button></Space>}
        width="min(1100px, calc(100vw - 32px))" destroyOnHidden forceRender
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
            <Col span={24}><Form.Item name="bodySites" label="Vị trí cơ thể (khớp, cột sống, bụng)"><BodyMapPicker /></Form.Item></Col>
            <Col span={24}>
              <Form.Item label="Lịch sử theo vị trí của bệnh nhân" style={{ marginTop: -8 }}>
                <BodySiteHistory patientId={selectedPatient?.id ?? editingVisit?.patientId ?? null} excludeVisitId={editingVisit?.id ?? null} selected={selectedBodySites} />
              </Form.Item>
            </Col>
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
          // prescription.status khác DRAFT nghĩa là toa đã trừ kho từ quy trình cũ — toa khóa, chỉ xem.
          const dispensed = editingVisit && prescription && prescription.status !== "DRAFT";
          const editable = !dispensed;
          const setExternalPurchase = (tempId: string, externalPurchase: boolean) => setDraftLines((curr) => curr.map((line) => line.tempId === tempId ? { ...line, externalPurchase } : line));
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
                      // Dòng mua ngoài không tính tiền và không trừ kho.
                      const draftTotal = draftLines.reduce((sum, l) => sum + (l.externalPurchase ? 0 : l.quantityBase * l.unitPrice), 0);
                      const renderFooter = (totalAmount: number) => (
                        <Flex justify="space-between" align="center" wrap gap={8}>
                          <Text type="secondary" style={{ fontSize: 12, maxWidth: 520 }}>
                            {dispensed ? "Toa đã trừ kho trước đây: hoàn thành chỉ chốt phiếu, không trừ lại." : "Hoàn thành phiếu sẽ chốt phiếu và trừ tồn kho theo toa (bỏ qua dòng mua ngoài). Phiếu đã hoàn thành không sửa được."}
                          </Text>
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
                            { title: "Thuốc", render: (_, r) => <Space size={6} wrap>{r.medicine.name}{r.externalPurchase && <Tag style={{ marginInlineEnd: 0 }}>Mua ngoài</Tag>}</Space> },
                            { title: "SL", width: 80, dataIndex: "quantityBase" },
                            { title: "Ghi chú", width: 160, render: (_, r) => r.notes || <Text type="secondary">—</Text> },
                            { title: "Quy cách", width: 100, render: (_, r) => `${r.unitBaseSnapshot} x ${r.conversionUnitSnapshot}` },
                            { title: "Đơn giá", width: 100, align: "right", render: (_, r) => formatMoney(r.unitPriceSnapshot) },
                            { title: "Thành tiền", width: 100, align: "right", render: (_, r) => r.externalPurchase ? <Text type="secondary">—</Text> : formatMoney(r.lineAmount) },
                          ]}
                          footer={() => renderFooter(prescription.totalAmount)}
                        />
                      ) : (
                        <ClinicTable<DraftLine>
                          dataSource={draftLines} rowKey="tempId" pagination={false} size="small" scroll={{ x: 850 }}
                          columns={[
                            { title: "Thuốc", render: (_, r) => editingLineId === r.tempId ? <Select showSearch optionFilterProp="label" value={editingLineMedicineId} onChange={setEditingLineMedicineId} style={{width: "100%"}} options={medicines.map(m => ({label: m.name, value: m.id}))}/> : r.medicineName },
                            { title: "SL", width: 80, render: (_, r) => editingLineId === r.tempId ? <InputNumber min={1} value={editingLineQuantity} onChange={setEditingLineQuantity} style={{width: 60}} /> : <Text strong type={r.externalPurchase ? "secondary" : r.quantityBase < (medicineStock[r.medicineId] ?? 0) ? "success" : "danger"}>{r.quantityBase}</Text> },
                            { title: "Tồn kho", width: 90, align: "right", render: (_, r) => medicineStock[r.medicineId] ?? 0 },
                            { title: "Mua ngoài", width: 90, align: "center", render: (_, r) => <Checkbox checked={r.externalPurchase} onChange={(event) => setExternalPurchase(r.tempId, event.target.checked)} aria-label={`Mua ngoài: ${r.medicineName}`} /> },
                            { title: "Đơn giá", width: 120, align: "right", render: (_, r) => editingLineId === r.tempId ? <InputNumber min={0} step={1000} value={editingLineUnitPrice} onChange={setEditingLineUnitPrice} style={{width: "100%"}} /> : formatMoney(r.unitPrice) },
                            { title: "Thành tiền", width: 120, align: "right", render: (_, r) => r.externalPurchase ? <Text type="secondary">—</Text> : formatMoney(r.quantityBase * r.unitPrice) },
                            { title: "Ghi chú", width: 160, render: (_, r) => editingLineId === r.tempId ? <Input value={editingLineNotes} onChange={(e) => setEditingLineNotes(e.target.value)} maxLength={500} /> : (r.notes || <Text type="secondary">—</Text>) },
                            { title: "", width: 100, align: "center", render: (_, r) => editingLineId === r.tempId ? <Space><Button type="text" icon={<SaveOutlined/>} aria-label="Lưu dòng" onClick={saveDraftLineEdit} /><Button type="text" icon={<CloseOutlined/>} aria-label="Hủy sửa dòng" onClick={() => setEditingLineId(null)} /></Space> : <Space><Button type="text" icon={<EditOutlined/>} aria-label="Sửa dòng" onClick={() => { setEditingLineId(r.tempId); setEditingLineMedicineId(r.medicineId); setEditingLineQuantity(r.quantityBase); setEditingLineNotes(r.notes); setEditingLineUnitPrice(r.unitPrice); }}/><Button type="text" danger icon={<DeleteOutlined/>} aria-label="Xóa dòng" onClick={() => removeDraftLine(r.tempId)}/></Space> },
                          ]}
                          footer={() => renderFooter(draftTotal)}
                        />
                      );
                    })()}
                  </div>
                  {dispenseError && !completeDialog && <Alert style={{ marginTop: 12 }} type="error" title={dispenseError} showIcon closable={{ onClose: () => setDispenseError("") }} />}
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
        open={detailOpen} title={<ModalTitle icon={<EyeOutlined />}>{`Chi tiết lượt khám${selectedVisit?.visitCode ? ` ${selectedVisit.visitCode}` : ""} - ${selectedVisit?.patient.fullName || ""}`}</ModalTitle>}
        onCancel={() => setDetailOpen(false)}
        footer={<Space><Button icon={<PrinterOutlined />} onClick={() => selectedVisit && window.open(`/visits/${selectedVisit.id}/print`, "_blank")} disabled={!selectedVisit}>In phiếu</Button><Button icon={<PrinterOutlined />} onClick={() => selectedVisit && window.open(`/visits/${selectedVisit.id}/print-prescription`, "_blank")} disabled={!selectedVisit}>In toa</Button>{selectedVisit?.status === "CONFIRMED" && <Button icon={<UndoOutlined />} onClick={() => void openReopenDialog(selectedVisit)}>Mở lại để sửa</Button>}<Button onClick={() => setDetailOpen(false)}>Đóng</Button></Space>}
        width={800}
        styles={{ body: { maxHeight: "70vh", overflowX: "hidden", overflowY: "auto" } }}
      >
        {detailLoading ? <p>Đang tải...</p> : selectedVisit && (
          <Space orientation="vertical" style={{ width: "100%" }} size="large">
            <Descriptions bordered size="small" column={2}>
              <Descriptions.Item label="Ngày khám">{formatDateOnlyVi(selectedVisit.visitDate)}</Descriptions.Item>
              <Descriptions.Item label="Trạng thái">{selectedVisit.status === "CONFIRMED" ? <Tag color="green" style={{ marginInlineEnd: 0 }}>Hoàn thành</Tag> : selectedVisit.status === "CANCELLED" ? <Tag style={{ marginInlineEnd: 0 }}>Đã hủy</Tag> : <Tag color="warning" style={{ marginInlineEnd: 0 }}>Nháp</Tag>}</Descriptions.Item>
              <Descriptions.Item label="Ngày hẹn tái khám">{selectedVisit.revisitDate ? formatDateOnlyVi(selectedVisit.revisitDate) : "—"}</Descriptions.Item>
              {selectedVisit.cashierEnabled && selectedVisit.status === "CONFIRMED" && (
                <Descriptions.Item label="Thanh toán">
                  {(selectedVisit.payments?.length ?? 0) === 0
                    ? <Tag color="warning" style={{ marginInlineEnd: 0 }}>Chưa thu tiền</Tag>
                    : (selectedVisit.outstanding ?? 0) > 0
                      ? <Tag color="orange" style={{ marginInlineEnd: 0 }}>Đã thu {(selectedVisit.paid ?? 0).toLocaleString("vi-VN")} đ · Còn nợ {(selectedVisit.outstanding ?? 0).toLocaleString("vi-VN")} đ</Tag>
                      : <Tag color="green" style={{ marginInlineEnd: 0 }}>Đã thu đủ {(selectedVisit.paid ?? 0).toLocaleString("vi-VN")} đ</Tag>}
                </Descriptions.Item>
              )}
              {selectedVisit.status === "CANCELLED" && (
                <Descriptions.Item label="Đã hủy" span={2}>
                  <Space orientation="vertical" size={0}>
                    <Text>{selectedVisit.cancelReason || "—"}</Text>
                    {selectedVisit.cancelledAt && <Text type="secondary" style={{ fontSize: 12 }}>{new Date(selectedVisit.cancelledAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · kho đã được hoàn lại</Text>}
                  </Space>
                </Descriptions.Item>
              )}
              {selectedVisit.status === "DRAFT" && selectedVisit.reopenedAt && (
                <Descriptions.Item label="Đã mở lại" span={2}>
                  <Space orientation="vertical" size={0}>
                    <Text>{selectedVisit.reopenReason || "—"}</Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>{new Date(selectedVisit.reopenedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · kho đã được hoàn lại, cần hoàn thành lại</Text>
                  </Space>
                </Descriptions.Item>
              )}
              <Descriptions.Item label="Lý do" span={2}>{selectedVisit.reasonForVisit || "—"}</Descriptions.Item>
              <Descriptions.Item label="Mô tả bệnh" span={2}>{selectedVisit.symptoms || "—"}</Descriptions.Item>
              <Descriptions.Item label="Chẩn đoán" span={2}>{selectedVisit.diagnosis || "—"}</Descriptions.Item>
              <Descriptions.Item label="Vị trí" span={2}>
                {selectedVisit.bodySites && selectedVisit.bodySites.length > 0
                  ? <Flex gap={6} wrap>{selectedVisit.bodySites.map((site) => <Tag key={`${site.regionCode}:${site.side}`} color="processing" style={{ marginInlineEnd: 0 }}>{bodySiteLabel(site)}</Tag>)}</Flex>
                  : "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Kết luận" span={2}>{selectedVisit.conclusion || "—"}</Descriptions.Item>
            </Descriptions>
            
            <Card title={<Space>Toa thuốc {selectedVisit.status === "CONFIRMED" && <Tag color="green">Đã trừ tồn kho</Tag>}</Space>} size="small">
              <div className="visit-prescription-table">
                <ClinicTable dataSource={prescription?.lines || []} rowKey="id" pagination={false} size="small" scroll={{ x: 560 }} columns={[{ title: "Thuốc", render: (_, r) => <Space size={6} wrap>{r.medicine.name}{r.externalPurchase && <Tag style={{ marginInlineEnd: 0 }}>Mua ngoài</Tag>}</Space> }, { title: "SL", dataIndex: "quantityBase" }, { title: "Quy cách", render: (_, r) => `${r.unitBaseSnapshot} x ${r.conversionUnitSnapshot}` }, { title: "Thành tiền", align: "right", render: (_, r) => r.externalPurchase ? <Text type="secondary">—</Text> : formatMoney(r.lineAmount) }]} footer={() => <Text strong style={{ float: "right" }}>Tổng toa: {formatMoney(prescription?.totalAmount || 0)} ₫</Text>} />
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

      {hydrated && <Modal
        open={Boolean(completeDialog)} width="min(900px, calc(100vw - 32px))" destroyOnHidden mask={{ closable: false }}
        title={<ModalTitle icon={<CheckCircleOutlined />}>{`Hoàn thành phiếu khám${completeDialog?.label ? ` - ${completeDialog.label}` : ""}`}</ModalTitle>}
        onCancel={() => { if (!dispensing) { setCompleteDialog(null); setDispenseError(""); } }}
        okText="Xác nhận hoàn thành" cancelText={modalOpen ? "Quay lại sửa" : "Đóng"} confirmLoading={dispensing}
        okButtonProps={{ disabled: previewLoading || Boolean(preview && (!preview.fullyAvailable || preview.lines.some((line) => (lineAllocations[line.lineId] ?? []).reduce((sum, a) => sum + (a.quantityBase || 0), 0) !== line.quantityRequestedBase))) }}
        onOk={() => void confirmComplete()}
      >
        {dispenseError && <Alert type="error" showIcon title={dispenseError} style={{ marginBottom: 12 }} />}
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="Sau khi hoàn thành, phiếu là chính thức và không thể sửa. Kho được trừ ngay từ các vị trí và lô bên dưới; bạn có thể đổi vị trí xuất cho từng thuốc." />
        {completeDialog && completeDialog.externalLineCount > 0 && (
          <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>{completeDialog.externalLineCount} dòng thuốc mua ngoài: giữ trong toa, không trừ kho và không tính tiền.</Text>
        )}
        {completeDialog && completeDialog.stockLineCount === 0
          ? <Text>{completeDialog.alreadyDeducted ? "Toa này đã được trừ kho trước đây; hoàn thành chỉ chốt phiếu, không trừ lại." : "Toa không có thuốc cần trừ kho."}</Text>
          : previewLoading ? <Text type="secondary">Đang kiểm tra tồn kho...</Text>
          : preview?.lines.map((line) => renderAllocationEditor(line))}
      </Modal>}

      {hydrated && <Modal
        open={Boolean(reopenTarget)} width="min(820px, calc(100vw - 32px))" destroyOnHidden mask={{ closable: false }}
        title={<ModalTitle icon={<UndoOutlined />}>{`Mở lại phiếu khám${reopenTarget ? ` - ${[reopenTarget.visitCode, reopenTarget.patient.fullName].filter(Boolean).join(" · ")}` : ""}`}</ModalTitle>}
        onCancel={() => { if (!reopening) setReopenTarget(null); }}
        okText="Mở lại và hoàn kho" cancelText="Không mở lại" okButtonProps={{ disabled: !reopenReasonText.trim() || reopenItems === null }} confirmLoading={reopening}
        onOk={() => void confirmReopen()}
      >
        {reopenError && <Alert type="error" showIcon title={reopenError} style={{ marginBottom: 12 }} />}
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="Kho được hoàn lại đúng các vị trí và lô bên dưới (bút toán nhập mới, lịch sử xuất kho cũ giữ nguyên). Phiếu và toa trở về Nháp để chỉnh sửa; sau khi sửa, bấm Hoàn thành phiếu để trừ kho lại theo nội dung mới." />
        {reopenItems === null && !reopenError ? <Text type="secondary">Đang tải danh sách xuất kho...</Text> : (
          <ClinicTable<StockDeductionItem>
            dataSource={reopenItems ?? []} rowKey={(item) => `${item.locationCode}:${item.lotNumber}:${item.medicineId}`} pagination={false} size="small" scroll={{ x: 600 }}
            locale={{ emptyText: "Phiếu này không có thuốc đã trừ kho nên không có gì cần hoàn." }}
            columns={[
              { title: "Thuốc", dataIndex: "medicineName" },
              { title: "Hoàn về vị trí", width: 130, render: (_, item) => <Text strong>{item.locationCode}</Text> },
              { title: "Số lô", width: 120, dataIndex: "lotNumber" },
              { title: "Hạn dùng", width: 110, render: (_, item) => formatDateOnlyVi(item.expiryDate) },
              { title: "SL hoàn", width: 90, align: "right", dataIndex: "quantityBase" },
            ]}
          />
        )}
        <div style={{ marginTop: 16 }}>
          <Flex gap={4} style={{ marginBottom: 6 }}><Text style={{ color: "var(--danger)" }}>*</Text><Text strong>Lý do mở lại</Text></Flex>
          <TextArea value={reopenReasonText} onChange={(event) => setReopenReasonText(event.target.value)} maxLength={500} showCount autoSize={{ minRows: 2, maxRows: 5 }} placeholder="Ví dụ: nhập nhầm số lượng, cần đổi thuốc..." />
        </div>
      </Modal>}
    </div>
  );
}

