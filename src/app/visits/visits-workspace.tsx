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
type FefoPreviewLine = { lineId: string; medicineId: string; medicineName: string; quantityRequestedBase: number; quantityAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; allocations: FefoAllocation[]; excluded: FefoExcluded[] };
type FefoPreview = { prescriptionId: string; visitId: string; clinicDate: string; totalRequestedBase: number; totalAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; lines: FefoPreviewLine[] };
type Visit = { id: string; patientId: string; visitDate: string; status: VisitStatus; patient: PatientOption; prescription: { id: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmount: number } } & ClinicalFields & { totalAmount: number };
type PatientOption = { id: string; patientCode: string; fullName: string; gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định"; phoneRaw: string | null; birthDate: string | null };
type VisitAttachment = { id: string; fileName: string; contentType: string; size: number; createdAt: string; url: string; thumbnailUrl: string };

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
  const [lineMedicineId, setLineMedicineId] = useState("");
  const [lineQuantity, setLineQuantity] = useState<number | null>(1);
  const [lineNotes, setLineNotes] = useState("");
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editingLineMedicineId, setEditingLineMedicineId] = useState("");
  const [editingLineQuantity, setEditingLineQuantity] = useState<number | null>(null);
  const [editingLineNotes, setEditingLineNotes] = useState("");
  const [lineSaving, setLineSaving] = useState(false);
  const [preview, setPreview] = useState<FefoPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [dispensing, setDispensing] = useState(false);
  const [dispenseError, setDispenseError] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [attachments, setAttachments] = useState<VisitAttachment[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(false);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  
  const [form] = Form.useForm();

  useEffect(() => { setHydrated(true); }, []);
  
  const listRequestRef = useRef(0);
  const patientSearchRequestRef = useRef(0);
  const detailRequestRef = useRef(0);
  const prescriptionRequestRef = useRef(0);
  const prescriptionMutationRef = useRef(0);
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

  useEffect(() => {
    const visitId = modalOpen ? editingVisit?.id : detailOpen ? selectedVisit?.id : null;
    if (!visitId) return;
    const timer = window.setTimeout(() => { void loadPrescription(visitId); }, 0);
    return () => window.clearTimeout(timer);
  }, [detailOpen, editingVisit?.id, loadPrescription, modalOpen, selectedVisit?.id]);

  useEffect(() => {
    if (!modalOpen || !editingVisit?.id) return;
    const timer = window.setTimeout(() => { void loadMedicines(); }, 0);
    return () => window.clearTimeout(timer);
  }, [editingVisit?.id, loadMedicines, modalOpen]);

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
    prescriptionMutationRef.current += 1;
    setPrescription(null); setPrescriptionLoading(false); setPrescriptionError("");
    setPreview(null); setPreviewLoading(false);
    setLineSaving(false); setEditingLineId(null); setEditingLineMedicineId(""); setEditingLineQuantity(null);
    setAttachments([]); setAttachmentsLoading(false); setAttachmentError("");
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

  function applyPrescription(next: Prescription) {
    if (activeVisitIdRef.current !== next.visitId) return;
    setPreview(null); setPrescription(next);
    setSelectedVisit(curr => curr ? { ...curr, prescription: { ...curr.prescription, totalAmount: next.totalAmount }, totalAmount: curr.serviceFee + next.totalAmount } : curr);
    setItems(curr => curr.map(item => item.id === next.visitId ? { ...item, prescription: { ...item.prescription, totalAmount: next.totalAmount }, totalAmount: item.serviceFee + next.totalAmount } : item));
  }

  async function addPrescriptionLine() {
    if (!editingVisit || lineSaving || !lineMedicineId || !lineQuantity) return;
    const visitId = editingVisit.id;
    const requestId = ++prescriptionMutationRef.current;
    setLineSaving(true); setPrescriptionError("");
    try {
      const response = await fetch(`/api/clinical/visits/${visitId}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: lineMedicineId, quantityBase: lineQuantity, notes: lineNotes }) });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Lỗi thêm dòng toa.");
      if (requestId === prescriptionMutationRef.current && activeVisitIdRef.current === visitId) { applyPrescription(body.item); setLineMedicineId(""); setLineQuantity(1); setLineNotes(""); }
    } catch (err: unknown) {
      if (requestId === prescriptionMutationRef.current && activeVisitIdRef.current === visitId) setPrescriptionError(err instanceof Error ? err.message : "Lỗi thêm dòng toa.");
    } finally {
      if (requestId === prescriptionMutationRef.current) setLineSaving(false);
    }
  }

  async function savePrescriptionLine() {
    if (!editingVisit || !editingLineId || lineSaving || !editingLineQuantity) return;
    const visitId = editingVisit.id;
    const requestId = ++prescriptionMutationRef.current;
    setLineSaving(true); setPrescriptionError("");
    try {
      const response = await fetch(`/api/clinical/visits/${visitId}/prescription/lines/${editingLineId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: editingLineMedicineId, quantityBase: editingLineQuantity, notes: editingLineNotes }) });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Lỗi sửa toa.");
      if (requestId === prescriptionMutationRef.current && activeVisitIdRef.current === visitId) { applyPrescription(body.item); setEditingLineId(null); }
    } catch (err: unknown) {
      if (requestId === prescriptionMutationRef.current && activeVisitIdRef.current === visitId) setPrescriptionError(err instanceof Error ? err.message : "Lỗi sửa toa.");
    } finally { if (requestId === prescriptionMutationRef.current) setLineSaving(false); }
  }

  async function removePrescriptionLine(lineId: string) {
    if (!editingVisit || lineSaving) return;
    const visitId = editingVisit.id;
    const requestId = ++prescriptionMutationRef.current;
    setLineSaving(true); setPrescriptionError("");
    try {
      const response = await fetch(`/api/clinical/visits/${visitId}/prescription/lines/${lineId}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Lỗi xóa dòng.");
      if (requestId === prescriptionMutationRef.current && activeVisitIdRef.current === visitId) { applyPrescription(body.item); if (editingLineId === lineId) setEditingLineId(null); }
    } catch (err: unknown) {
      if (requestId === prescriptionMutationRef.current && activeVisitIdRef.current === visitId) setPrescriptionError(err instanceof Error ? err.message : "Lỗi xóa dòng.");
    } finally { if (requestId === prescriptionMutationRef.current) setLineSaving(false); }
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
      }
    } finally { if (requestId === previewRequestRef.current) setPreviewLoading(false); }
  }

  async function dispensePrescription(visitId: string) {
    if (dispensing) return;
    setDispensing(true); setDispenseError("");
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription/dispense`, { method: "POST", headers: { "idempotency-key": generateUUID() } });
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
      setModalOpen(false); setEditingVisit(null); activateVisit(body.item.id); setSelectedVisit(body.item); setDetailOpen(true);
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
            { title: "Tổng tiền", width: 120, align: "right", render: (_, r) => <Text strong>{formatMoney(totalFor(r))} ₫</Text> },
            { title: "Thao tác", width: 80, align: "center", render: (_, r) => <Button type="text" icon={<EditOutlined />} onClick={(e) => { e.stopPropagation(); openEdit(r); }} /> }
          ]}
          scroll={{ x: 800 }}
        />
      </div>

      {hydrated && <Modal
        className="visit-edit-modal"
        open={modalOpen} title={<ModalTitle icon={editingVisit ? <EditOutlined /> : <PlusOutlined />}>{editingVisit ? "Chỉnh sửa lượt khám" : "Tạo phiếu khám nháp"}</ModalTitle>}
        onCancel={closeCreate} onOk={submitVisit} confirmLoading={saving} okText="Lưu phiếu" width="min(800px, calc(100vw - 32px))" destroyOnHidden forceRender
        styles={{ body: { maxHeight: "70vh", overflowX: "hidden", overflowY: "auto" } }}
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
        
        {editingVisit && (
          <Card
            title={<Space>Toa thuốc {prescription && prescription.status !== "DRAFT" && <Tag color="green">Đã trừ tồn kho</Tag>}</Space>}
            size="small" style={{ marginTop: 16 }}
          >
            {prescriptionLoading ? <p>Đang tải toa...</p> : (
              <>
                {prescription?.status === "DRAFT" && (
                  <Flex gap={8} wrap style={{ marginBottom: 12 }}>
                    <Select
                      showSearch placeholder="Chọn thuốc" optionFilterProp="label"
                      value={lineMedicineId || undefined} onChange={setLineMedicineId} style={{ flex: 1 }}
                      options={medicines.map(m => ({ label: `${m.name} (${m.unitBase})`, value: m.id }))}
                    />
                    <InputNumber min={1} value={lineQuantity} onChange={setLineQuantity} style={{ width: 100 }} />
                    <Input placeholder="Ghi chú (không bắt buộc)" value={lineNotes} onChange={(e) => setLineNotes(e.target.value)} maxLength={500} style={{ flex: 1, minWidth: 160 }} />
                    <Button type="primary" icon={<PlusOutlined />} onClick={addPrescriptionLine} loading={lineSaving} disabled={!lineMedicineId}>Thêm</Button>
                  </Flex>
                )}
                <div className="visit-prescription-table">
                  <ClinicTable
                    dataSource={prescription?.lines || []} rowKey="id" pagination={false} size="small"
                    scroll={{ x: 750 }}
                    columns={[
                    { title: "Thuốc", render: (_, r) => editingLineId === r.id ? <Select showSearch optionFilterProp="label" value={editingLineMedicineId} onChange={setEditingLineMedicineId} style={{width: "100%"}} options={medicines.map(m => ({label: m.name, value: m.id}))}/> : r.medicine.name },
                    { title: "SL", width: 80, render: (_, r) => editingLineId === r.id ? <InputNumber min={1} value={editingLineQuantity} onChange={setEditingLineQuantity} style={{width: 60}} /> : r.quantityBase },
                    { title: "Ghi chú", width: 160, render: (_, r) => editingLineId === r.id ? <Input value={editingLineNotes} onChange={(e) => setEditingLineNotes(e.target.value)} maxLength={500} /> : (r.notes || <Text type="secondary">—</Text>) },
                    { title: "Quy cách", width: 100, render: (_, r) => `${r.unitBaseSnapshot} x ${r.conversionUnitSnapshot}` },
                    { title: "Đơn giá", width: 100, align: "right", render: (_, r) => formatMoney(r.unitPriceSnapshot) },
                    { title: "Thành tiền", width: 100, align: "right", render: (_, r) => formatMoney(r.lineAmount) },
                    ...(prescription?.status === "DRAFT" ? [{ title: "", width: 100, align: "center" as const, render: (_: unknown, r: PrescriptionLine) => editingLineId === r.id ? <Space><Button type="text" icon={<SaveOutlined/>} onClick={savePrescriptionLine} loading={lineSaving} /><Button type="text" icon={<CloseOutlined/>} onClick={() => setEditingLineId(null)} /></Space> : <Space><Button type="text" icon={<EditOutlined/>} onClick={() => { setEditingLineId(r.id); setEditingLineMedicineId(r.medicineId); setEditingLineQuantity(r.quantityBase); setEditingLineNotes(r.notes); }} disabled={lineSaving}/><Button type="text" danger icon={<DeleteOutlined/>} onClick={() => removePrescriptionLine(r.id)} disabled={lineSaving}/></Space> }] : [])
                    ]}
                    footer={() => (
                      <Flex justify="space-between" align="center" wrap>
                        {prescription?.status === "DRAFT" ? (
                          <Space>
                            <Button onClick={() => checkPrescriptionStock(editingVisit.id)} loading={previewLoading}>Kiểm tra tồn</Button>
                            <Button type="primary" onClick={() => dispensePrescription(editingVisit.id)} loading={dispensing} disabled={!preview?.fullyAvailable || (prescription?.lines.length ?? 0) === 0}>Trừ tồn kho</Button>
                          </Space>
                        ) : <span />}
                        <Text strong>Tổng toa: {formatMoney(prescription?.totalAmount || 0)} ₫</Text>
                      </Flex>
                    )}
                  />
                </div>
                {dispenseError && <Alert style={{ marginTop: 12 }} type="error" title={dispenseError} showIcon closable onClose={() => setDispenseError("")} />}
                {preview && (
                  <Alert
                    style={{ marginTop: 12 }} type={preview.fullyAvailable ? "success" : "warning"}
                    title={preview.fullyAvailable ? "Đủ tồn theo FEFO" : `Thiếu ${preview.shortageBase} đơn vị cơ sở`}
                    description={
                      <ul style={{ paddingLeft: 16, margin: 0 }}>
                        {preview.lines.map(l => (
                          <li key={l.lineId}>{l.medicineName}: {l.fullyAvailable ? "Đủ" : `Thiếu ${l.shortageBase}`} {l.allocations.length > 0 && `(Lô: ${l.allocations.map(a => a.lotNumber).join(", ")})`}</li>
                        ))}
                      </ul>
                    }
                  />
                )}
              </>
            )}
          </Card>
        )}

        {editingVisit && <div style={{ marginTop: 16 }}>{renderAttachmentsCard(editingVisit.id)}</div>}
      </Modal>}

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

