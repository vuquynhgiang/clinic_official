"use client";

import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type FormEvent } from "react";

type VisitStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";
type ClinicalFields = { reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; serviceFeeVnd: number };
type MedicineOption = { id: string; name: string; unitBase: "Hộp" | "Cái" | "Vỉ"; priceVnd: number; conversionUnit: number; active: boolean };
type PrescriptionLine = { id: string; prescriptionId: string; medicineId: string; quantityBase: number; unitBaseSnapshot: "Hộp" | "Cái" | "Vỉ"; conversionUnitSnapshot: number; unitPriceVndSnapshot: number; lineAmountVnd: number; createdAt: string; medicine: { id: string; name: string; active: boolean } };
type Prescription = { id: string; visitId: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmountVnd: number; lines: PrescriptionLine[] };
type FefoAllocation = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; quantityBase: number };
type FefoExcluded = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; qtyOnHand: number; reasonCode: string };
type FefoPreviewLine = { lineId: string; medicineId: string; medicineName: string; quantityRequestedBase: number; quantityAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; allocations: FefoAllocation[]; excluded: FefoExcluded[] };
type FefoPreview = { prescriptionId: string; visitId: string; clinicDate: string; totalRequestedBase: number; totalAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; lines: FefoPreviewLine[] };
type Visit = { id: string; patientId: string; visitDate: string; status: VisitStatus; patient: PatientOption; prescription: { id: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmountVnd: number } } & ClinicalFields & { totalAmountVnd: number };
type PatientOption = { id: string; patientCode: string; fullName: string; gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định"; phoneRaw: string | null; birthDate: string | null };
type VisitColumn = "visitDate" | "patient" | "status" | "prescription" | "total" | "actions";
type PrescriptionColumn = "medicine" | "quantity" | "specification" | "price" | "amount" | "actions";
type FefoColumn = "lot" | "expiry" | "location" | "quantity";
type ErrorBody = { error?: { code?: string; message?: string } };

const defaultColumns: VisitColumn[] = ["visitDate", "patient", "status", "prescription", "total", "actions"];
const columnLabels: Record<VisitColumn, string> = { visitDate: "Ngày khám", patient: "Bệnh nhân", status: "Trạng thái", prescription: "Toa thuốc", total: "Tổng tiền", actions: "Thao tác" };
const defaultWidths: Record<VisitColumn, number> = { visitDate: 150, patient: 300, status: 150, prescription: 150, total: 150, actions: 110 };
const columnStorageKey = "thclinic.visit-list.columns";
const widthStorageKey = "thclinic.visit-list.column-widths";
const prescriptionColumns: PrescriptionColumn[] = ["medicine", "quantity", "specification", "price", "amount", "actions"];
const prescriptionColumnLabels: Record<PrescriptionColumn, string> = { medicine: "Thuốc", quantity: "Số lượng cơ sở", specification: "Quy cách", price: "Đơn giá snapshot", amount: "Tạm tính", actions: "Thao tác" };
const prescriptionColumnWidths: Record<PrescriptionColumn, number> = { medicine: 240, quantity: 150, specification: 150, price: 150, amount: 140, actions: 150 };
const fefoColumns: FefoColumn[] = ["lot", "expiry", "location", "quantity"];
const fefoColumnLabels: Record<FefoColumn, string> = { lot: "Lô", expiry: "Hạn dùng", location: "Vị trí", quantity: "Số lượng" };
const fefoColumnWidths: Record<FefoColumn, number> = { lot: 170, expiry: 150, location: 150, quantity: 120 };

function clinicTodayIso() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()); }
function formatDate(value: string) { return new Intl.DateTimeFormat("vi-VN").format(new Date(`${value}T00:00:00`)); }
function formatMoney(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function clampWidth(value: number, fallback: number) { return Math.max(110, Math.min(480, Number.isFinite(value) ? value : fallback)); }
function statusLabel(status: Visit["status"]) { return status === "DRAFT" ? "Nháp" : status === "CONFIRMED" ? "Đã chốt" : "Đã hủy"; }
function patientLabel(patient: PatientOption | null) { return patient ? `${patient.patientCode} · ${patient.fullName}${patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}` : ""; }
function emptyClinicalFields(): ClinicalFields { return { reasonForVisit: "", symptoms: "", examFindings: "", diagnosis: "", conclusion: "", recommendation: "", serviceFeeVnd: 0 }; }
function totalFor(visit: Visit) { return visit.totalAmountVnd ?? visit.serviceFeeVnd + visit.prescription.totalAmountVnd; }
function reasonLabel(reasonCode: string) { return ({ INACTIVE_MEDICINE: "Thuốc ngừng sử dụng", INACTIVE_LOCATION: "Vị trí ngừng sử dụng", ZERO_STOCK: "Tồn bằng 0", MISSING_EXPIRY: "Thiếu hạn dùng", EXPIRED: "Lô hết hạn" } as Record<string, string>)[reasonCode] ?? reasonCode; }
function resizeTextarea(textarea: HTMLTextAreaElement) {
  textarea.style.height = "auto";
  const contentHeight = textarea.scrollHeight;
  textarea.style.height = `${Math.min(contentHeight + 2, 240)}px`;
  textarea.style.overflowY = contentHeight > 240 ? "auto" : "hidden";
}

function useLocalTablePreferences<T extends string>(storageKey: string, defaultOrder: readonly T[], defaultColumnWidths: Readonly<Record<T, number>>) {
  const [order, setOrder] = useState<T[]>(() => [...defaultOrder]);
  const [widths, setWidths] = useState<Record<T, number>>(() => ({ ...defaultColumnWidths }));
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [draggedColumn, setDraggedColumn] = useState<T | null>(null);
  const [resizing, setResizing] = useState<{ column: T; startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const storedOrder = JSON.parse(window.localStorage.getItem(`${storageKey}.columns`) ?? "null") as T[] | null;
        if (storedOrder?.length === defaultOrder.length && new Set(storedOrder).size === defaultOrder.length && storedOrder.every((column) => defaultOrder.includes(column))) setOrder(storedOrder);
        const storedWidths = JSON.parse(window.localStorage.getItem(`${storageKey}.widths`) ?? "null") as Partial<Record<T, number>> | null;
        if (storedWidths) setWidths(Object.fromEntries(defaultOrder.map((column) => [column, clampWidth(storedWidths[column] ?? defaultColumnWidths[column], defaultColumnWidths[column])])) as Record<T, number>);
      } catch { /* localStorage có thể bị browser chặn; dùng cấu hình mặc định. */ }
      setPreferencesReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [defaultColumnWidths, defaultOrder, storageKey]);

  useEffect(() => {
    if (!resizing) return;
    function handlePointerMove(event: globalThis.PointerEvent) {
      const active = resizing;
      if (!active) return;
      const delta = event.clientX - active.startX;
      setWidths((current) => ({ ...current, [active.column]: clampWidth(active.startWidth + delta, defaultColumnWidths[active.column]) }));
    }
    function stopResize() { setResizing(null); }
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResize, { once: true });
    return () => { window.removeEventListener("pointermove", handlePointerMove); window.removeEventListener("pointerup", stopResize); };
  }, [defaultColumnWidths, resizing]);

  useEffect(() => {
    if (!preferencesReady || resizing) return;
    try { window.localStorage.setItem(`${storageKey}.widths`, JSON.stringify(widths)); } catch { /* Không làm hỏng màn hình nếu browser chặn storage. */ }
  }, [preferencesReady, resizing, storageKey, widths]);
  useEffect(() => {
    if (!preferencesReady) return;
    try { window.localStorage.setItem(`${storageKey}.columns`, JSON.stringify(order)); } catch { /* Không làm hỏng màn hình nếu browser chặn storage. */ }
  }, [order, preferencesReady, storageKey]);

  function startResize(event: PointerEvent<HTMLSpanElement>, column: T) {
    event.preventDefault();
    event.stopPropagation();
    setResizing({ column, startX: event.clientX, startWidth: widths[column] });
  }
  function moveColumn(target: T) {
    if (!draggedColumn || draggedColumn === target) return;
    const next = [...order];
    const from = next.indexOf(draggedColumn);
    const to = next.indexOf(target);
    next.splice(from, 1);
    next.splice(to, 0, draggedColumn);
    setOrder(next);
    setDraggedColumn(null);
  }
  function keyboardResize(column: T, delta: number) { setWidths((current) => ({ ...current, [column]: clampWidth(current[column] + delta, defaultColumnWidths[column]) })); }
  return { columns: order, widths, draggedColumn, setDraggedColumn, startResize, moveColumn, keyboardResize };
}

export function VisitsWorkspace({ initialItems, initialTotal, initialTotalPages, initialSelectedVisit, initialPatientId }: { initialItems: Visit[]; initialTotal: number; initialTotalPages: number; initialSelectedVisit: Visit | null; initialPatientId: string | null }) {
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedVisit, setSelectedVisit] = useState<Visit | null>(initialSelectedVisit);
  const [detailOpen, setDetailOpen] = useState(Boolean(initialSelectedVisit));
  const [editingVisit, setEditingVisit] = useState<Visit | null>(null);
  const [columns, setColumns] = useState(defaultColumns);
  const [widths, setWidths] = useState(defaultWidths);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [draggedColumn, setDraggedColumn] = useState<VisitColumn | null>(null);
  const [resizing, setResizing] = useState<{ column: VisitColumn; startX: number; startWidth: number } | null>(null);
  const [modalOpen, setModalOpen] = useState(Boolean(initialPatientId));
  const [patientSearch, setPatientSearch] = useState("");
  const [patientOptions, setPatientOptions] = useState<PatientOption[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<PatientOption | null>(null);
  const [patientDropdownOpen, setPatientDropdownOpen] = useState(false);
  const [patientSearchLoading, setPatientSearchLoading] = useState(false);
  const [patientSearchError, setPatientSearchError] = useState("");
  const [visitDate, setVisitDate] = useState(clinicTodayIso());
  const [clinicalFields, setClinicalFields] = useState<ClinicalFields>(emptyClinicalFields());
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState("");
  const [serviceFeeError, setServiceFeeError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [createRequestKey, setCreateRequestKey] = useState("");
  const [prescription, setPrescription] = useState<Prescription | null>(null);
  const [prescriptionLoading, setPrescriptionLoading] = useState(false);
  const [prescriptionError, setPrescriptionError] = useState("");
  const [medicines, setMedicines] = useState<MedicineOption[]>([]);
  const [medicineLoading, setMedicineLoading] = useState(false);
  const [medicineError, setMedicineError] = useState("");
  const [lineMedicineId, setLineMedicineId] = useState("");
  const [lineQuantity, setLineQuantity] = useState("1");
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editingLineMedicineId, setEditingLineMedicineId] = useState("");
  const [editingLineQuantity, setEditingLineQuantity] = useState("");
  const [lineSaving, setLineSaving] = useState(false);
  const [preview, setPreview] = useState<FefoPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const modalCloseRef = useRef<HTMLButtonElement>(null);
  const detailCloseRef = useRef<HTMLButtonElement>(null);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const patientInputRef = useRef<HTMLInputElement>(null);
  const firstPatientOptionRef = useRef<HTMLButtonElement>(null);
  const patientOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const openCreateRef = useRef<HTMLButtonElement>(null);
  const listRequestRef = useRef(0);
  const patientSearchRequestRef = useRef(0);
  const detailRequestRef = useRef(0);
  const createFlowRef = useRef(0);
  const prescriptionRequestRef = useRef(0);
  const prescriptionMutationRef = useRef(0);
  const previewRequestRef = useRef(0);
  const medicineRequestRef = useRef(0);
  const activeVisitIdRef = useRef<string | null>(initialSelectedVisit?.id ?? null);
  const prescriptionTable = useLocalTablePreferences("thclinic.prescription-lines", prescriptionColumns, prescriptionColumnWidths);
  const fefoTable = useLocalTablePreferences("thclinic.fefo-preview", fefoColumns, fefoColumnWidths);

  useEffect(() => {
    const timer = window.setTimeout(() => {
    try {
      const storedOrder = JSON.parse(window.localStorage.getItem(columnStorageKey) ?? "null") as VisitColumn[] | null;
      if (storedOrder?.length === defaultColumns.length && new Set(storedOrder).size === defaultColumns.length && storedOrder.every((column) => defaultColumns.includes(column))) setColumns(storedOrder);
      const storedWidths = JSON.parse(window.localStorage.getItem(widthStorageKey) ?? "null") as Partial<Record<VisitColumn, number>> | null;
      if (storedWidths) setWidths(Object.fromEntries(defaultColumns.map((column) => [column, clampWidth(storedWidths[column] ?? defaultWidths[column], defaultWidths[column])])) as Record<VisitColumn, number>);
    } catch { /* localStorage có thể bị browser chặn; dùng cấu hình mặc định. */ }
    setPreferencesReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!resizing) return;
    function handlePointerMove(event: globalThis.PointerEvent) { const active = resizing; if (!active) return; const delta = event.clientX - active.startX; setWidths((current) => ({ ...current, [active.column]: clampWidth(active.startWidth + delta, defaultWidths[active.column]) })); }
    function stopResize() { setResizing(null); }
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResize, { once: true });
    return () => { window.removeEventListener("pointermove", handlePointerMove); window.removeEventListener("pointerup", stopResize); };
  }, [resizing]);

  useEffect(() => {
    if (!preferencesReady || resizing) return;
    try { window.localStorage.setItem(widthStorageKey, JSON.stringify(widths)); } catch { /* Không làm hỏng màn hình nếu browser chặn storage. */ }
  }, [preferencesReady, resizing, widths]);
  useEffect(() => {
    if (!preferencesReady) return;
    try { window.localStorage.setItem(columnStorageKey, JSON.stringify(columns)); } catch { /* Không làm hỏng màn hình nếu browser chặn storage. */ }
  }, [columns, preferencesReady]);

  const load = useCallback(async (nextPage = page, nextSearch = submittedSearch) => {
    const requestId = ++listRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: "10", search: nextSearch });
      const response = await fetch(`/api/clinical/visits?${params}`);
      const body = await response.json() as { items?: Visit[]; total?: number; totalPages?: number; error?: { message?: string } };
      if (requestId !== listRequestRef.current) return;
      if (!response.ok) { setError(response.status === 401 ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." : body.error?.message ?? "Không thể tải danh sách lượt khám."); return; }
      setItems(body.items ?? []); setTotal(body.total ?? 0); setTotalPages(body.totalPages ?? 1); setPage(nextPage); setError("");
    } catch { if (requestId === listRequestRef.current) setError("Không thể kết nối để tải danh sách lượt khám."); }
    finally { if (requestId === listRequestRef.current) setLoading(false); }
  }, [page, submittedSearch]);

  const loadPrescription = useCallback(async (visitId: string) => {
    const requestId = ++prescriptionRequestRef.current;
    setPrescriptionLoading(true);
    setPrescriptionError("");
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription`);
      const body = await response.json() as { item?: Prescription; error?: { message?: string } };
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể tải toa thuốc.");
      if (requestId === prescriptionRequestRef.current && activeVisitIdRef.current === visitId) { setPrescription(body.item); setPreview(null); setPreviewError(""); }
    } catch (error: unknown) {
      if (requestId === prescriptionRequestRef.current && activeVisitIdRef.current === visitId) setPrescriptionError(error instanceof Error ? error.message : "Không thể tải toa thuốc.");
    } finally {
      if (requestId === prescriptionRequestRef.current && activeVisitIdRef.current === visitId) setPrescriptionLoading(false);
    }
  }, []);

  const loadMedicines = useCallback(async () => {
    const requestId = ++medicineRequestRef.current;
    setMedicineLoading(true);
    setMedicineError("");
    try {
      const response = await fetch("/api/medicines?active=active&page=1&pageSize=100");
      const body = await response.json() as { items?: MedicineOption[]; error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải danh mục thuốc.");
      if (requestId === medicineRequestRef.current) setMedicines(body.items ?? []);
    } catch (error: unknown) {
      if (requestId === medicineRequestRef.current) {
        setMedicines([]);
        setMedicineError(error instanceof Error ? error.message : "Không thể tải danh mục thuốc.");
      }
    } finally {
      if (requestId === medicineRequestRef.current) setMedicineLoading(false);
    }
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

  const invalidatePreview = useCallback(() => {
    previewRequestRef.current += 1;
    setPreview(null);
    setPreviewLoading(false);
    setPreviewError("");
  }, []);

  function applyPrescription(next: Prescription) {
    if (activeVisitIdRef.current !== next.visitId) return;
    invalidatePreview();
    setPrescription(next);
    setSelectedVisit((current) => current ? { ...current, prescription: { ...current.prescription, totalAmountVnd: next.totalAmountVnd }, totalAmountVnd: current.serviceFeeVnd + next.totalAmountVnd } : current);
    setItems((current) => current.map((item) => item.id === next.visitId ? { ...item, prescription: { ...item.prescription, totalAmountVnd: next.totalAmountVnd }, totalAmountVnd: item.serviceFeeVnd + next.totalAmountVnd } : item));
  }

  async function addPrescriptionLine() {
    if (!editingVisit || lineSaving || !lineMedicineId) return;
    const visitId = editingVisit.id;
    const requestId = ++prescriptionMutationRef.current;
    setLineSaving(true); setPrescriptionError("");
    try {
      const response = await fetch(`/api/clinical/visits/${visitId}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: lineMedicineId, quantityBase: lineQuantity }) });
      const body = await response.json() as { item?: Prescription; error?: { message?: string } };
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể thêm dòng toa.");
      if (requestId !== prescriptionMutationRef.current || activeVisitIdRef.current !== visitId) return;
      applyPrescription(body.item); setLineMedicineId(""); setLineQuantity("1");
    } catch (error: unknown) {
      if (requestId === prescriptionMutationRef.current && activeVisitIdRef.current === visitId) setPrescriptionError(error instanceof Error ? error.message : "Không thể thêm dòng toa.");
    } finally {
      if (requestId === prescriptionMutationRef.current) setLineSaving(false);
    }
  }

  function beginLineEdit(line: PrescriptionLine) { setEditingLineId(line.id); setEditingLineMedicineId(line.medicineId); setEditingLineQuantity(String(line.quantityBase)); }
  function cancelLineEdit() { setEditingLineId(null); setEditingLineMedicineId(""); setEditingLineQuantity(""); }

  async function savePrescriptionLine() {
    if (!editingVisit || !editingLineId || lineSaving) return;
    const visitId = editingVisit.id;
    const requestId = ++prescriptionMutationRef.current;
    setLineSaving(true); setPrescriptionError("");
    try {
      const response = await fetch(`/api/clinical/visits/${visitId}/prescription/lines/${editingLineId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: editingLineMedicineId, quantityBase: editingLineQuantity }) });
      const body = await response.json() as { item?: Prescription; error?: { message?: string } };
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể sửa dòng toa.");
      if (requestId !== prescriptionMutationRef.current || activeVisitIdRef.current !== visitId) return;
      applyPrescription(body.item); cancelLineEdit();
    } catch (error: unknown) {
      if (requestId === prescriptionMutationRef.current && activeVisitIdRef.current === visitId) setPrescriptionError(error instanceof Error ? error.message : "Không thể sửa dòng toa.");
    } finally {
      if (requestId === prescriptionMutationRef.current) setLineSaving(false);
    }
  }

  async function removePrescriptionLine(lineId: string) {
    if (!editingVisit || lineSaving) return;
    const visitId = editingVisit.id;
    const requestId = ++prescriptionMutationRef.current;
    setLineSaving(true); setPrescriptionError("");
    try {
      const response = await fetch(`/api/clinical/visits/${visitId}/prescription/lines/${lineId}`, { method: "DELETE" });
      const body = await response.json() as { item?: Prescription; error?: { message?: string } };
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể xóa dòng toa.");
      if (requestId !== prescriptionMutationRef.current || activeVisitIdRef.current !== visitId) return;
      applyPrescription(body.item); if (editingLineId === lineId) cancelLineEdit();
    } catch (error: unknown) {
      if (requestId === prescriptionMutationRef.current && activeVisitIdRef.current === visitId) setPrescriptionError(error instanceof Error ? error.message : "Không thể xóa dòng toa.");
    } finally {
      if (requestId === prescriptionMutationRef.current) setLineSaving(false);
    }
  }

  async function checkPrescriptionStock(visitId: string) {
    if (previewLoading) return;
    const requestId = ++previewRequestRef.current;
    setPreviewLoading(true); setPreviewError("");
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription/preview`, { method: "POST" });
      const body = await response.json() as { preview?: FefoPreview; error?: { message?: string } };
      if (!response.ok || !body.preview) throw new Error(body.error?.message ?? "Không thể kiểm tra tồn thuốc.");
      if (requestId === previewRequestRef.current && activeVisitIdRef.current === visitId) setPreview(body.preview);
    } catch (error: unknown) {
      if (requestId === previewRequestRef.current && activeVisitIdRef.current === visitId) setPreviewError(error instanceof Error ? error.message : "Không thể kiểm tra tồn thuốc.");
    } finally {
      if (requestId === previewRequestRef.current) setPreviewLoading(false);
    }
  }

  useEffect(() => {
    if (!initialPatientId) return;
    const flow = createFlowRef.current;
    let cancelled = false;
    void fetch(`/api/clinical/patients/${encodeURIComponent(initialPatientId)}`).then(async (response) => {
      if (!response.ok) throw new Error("patient_lookup_failed");
      return response.json() as Promise<{ item: PatientOption }>;
    }).then((body) => { if (!cancelled && flow === createFlowRef.current && body.item) setSelectedPatient(body.item); }).catch(() => { if (!cancelled && flow === createFlowRef.current) setModalError("Không thể tải hồ sơ bệnh nhân để tạo lượt khám."); });
    return () => { cancelled = true; };
  }, [initialPatientId]);

  useEffect(() => {
    if (!modalOpen) return;
    const textareas = Array.from(document.querySelectorAll<HTMLTextAreaElement>(".clinical-auto-grow"));
    const resizeAll = () => textareas.forEach(resizeTextarea);
    const frame = window.requestAnimationFrame(resizeAll);
    window.addEventListener("resize", resizeAll);
    const grid = textareas[0]?.closest(".clinical-form-grid");
    const observer = typeof ResizeObserver === "undefined" || !grid ? null : new ResizeObserver(resizeAll);
    if (observer && grid) observer.observe(grid);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resizeAll);
      observer?.disconnect();
    };
  }, [editingVisit?.id, modalOpen]);

  useEffect(() => {
    const requestId = ++patientSearchRequestRef.current;
    if (!modalOpen || !patientSearch.trim()) { const clearTimer = window.setTimeout(() => { if (requestId === patientSearchRequestRef.current) { setPatientOptions([]); setPatientSearchLoading(false); } }, 0); return () => window.clearTimeout(clearTimer); }
    const timer = window.setTimeout(() => {
      setPatientSearchLoading(true);
      void fetch(`/api/clinical/patients?search=${encodeURIComponent(patientSearch)}&page=1&pageSize=10`).then(async (response) => {
        if (!response.ok) throw new Error(response.status === 401 ? "session_expired" : "patient_search_failed");
        return response.json() as Promise<{ items: PatientOption[] }>;
      }).then((body) => { if (requestId === patientSearchRequestRef.current) { setPatientOptions(body.items ?? []); setPatientSearchLoading(false); setPatientSearchError(""); } }).catch((error: unknown) => { if (requestId === patientSearchRequestRef.current) { setPatientOptions([]); setPatientSearchLoading(false); setPatientSearchError(error instanceof Error && error.message === "session_expired" ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." : "Không thể tìm hồ sơ bệnh nhân."); } });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [modalOpen, patientSearch]);

  const activateVisit = useCallback((visitId: string | null) => {
    activeVisitIdRef.current = visitId;
    prescriptionRequestRef.current += 1;
    prescriptionMutationRef.current += 1;
    medicineRequestRef.current += 1;
    setPrescription(null);
    setPrescriptionLoading(false);
    setPrescriptionError("");
    invalidatePreview();
    setMedicineLoading(false);
    setMedicineError("");
    setLineSaving(false);
    setEditingLineId(null);
    setEditingLineMedicineId("");
    setEditingLineQuantity("");
  }, [invalidatePreview]);
  function resetLineEditor() { setLineMedicineId(""); setLineQuantity("1"); cancelLineEdit(); invalidatePreview(); setPrescriptionError(""); }
  function openCreate() { createFlowRef.current += 1; detailRequestRef.current += 1; activateVisit(null); setEditingVisit(null); setCreateRequestKey(crypto.randomUUID()); setSelectedVisit(null); resetLineEditor(); setSelectedPatient(null); setPatientSearch(""); setPatientOptions([]); setPatientDropdownOpen(false); setPatientSearchError(""); setVisitDate(clinicTodayIso()); setClinicalFields(emptyClinicalFields()); setModalError(""); setServiceFeeError(""); setDetailError(""); setDetailLoading(false); setDetailOpen(false); setModalOpen(true); }
  function openEdit(item: Visit) { if (item.status !== "DRAFT") return; createFlowRef.current += 1; detailRequestRef.current += 1; activateVisit(item.id); setEditingVisit(item); setSelectedVisit(item); setCreateRequestKey(""); resetLineEditor(); setSelectedPatient(item.patient); setPatientSearch(""); setPatientOptions([]); setPatientDropdownOpen(false); setPatientSearchError(""); setVisitDate(item.visitDate); setClinicalFields({ reasonForVisit: item.reasonForVisit, symptoms: item.symptoms, examFindings: item.examFindings, diagnosis: item.diagnosis, conclusion: item.conclusion, recommendation: item.recommendation, serviceFeeVnd: item.serviceFeeVnd }); setModalError(""); setServiceFeeError(""); setDetailError(""); setDetailLoading(false); setDetailOpen(false); setModalOpen(true); }
  function handlePatientFocus(event: FocusEvent<HTMLInputElement>) { setPatientDropdownOpen(true); if (selectedPatient && !patientSearch) window.setTimeout(() => event.currentTarget.select(), 0); }
  function handlePatientChange(value: string) { setPatientSearch(value); setPatientOptions([]); setPatientSearchError(""); setPatientDropdownOpen(true); setModalError(""); }
  function handlePatientBlur(event: FocusEvent<HTMLInputElement>) { const next = event.relatedTarget; if (next instanceof HTMLElement && next.closest("[data-patient-picker]")) return; window.setTimeout(() => { const active = document.activeElement; if (!(active instanceof HTMLElement) || !active.closest("[data-patient-picker]")) setPatientDropdownOpen(false); }, 0); }
  function handlePatientOptionKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) { if (!patientOptions.length) return; if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") { event.preventDefault(); const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? patientOptions.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + patientOptions.length) % patientOptions.length; patientOptionRefs.current[nextIndex]?.focus(); } if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setPatientDropdownOpen(false); patientInputRef.current?.focus(); } }
  function selectPatient(patient: PatientOption) { setSelectedPatient(patient); setPatientSearch(""); setPatientOptions([]); setPatientSearchError(""); setPatientDropdownOpen(false); setModalError(""); }
  function updateClinicalField(field: keyof ClinicalFields, value: string | number) { setClinicalFields((current) => ({ ...current, [field]: value })); }
  function updateClinicalTextarea(field: keyof Pick<ClinicalFields, "reasonForVisit" | "symptoms" | "examFindings" | "diagnosis" | "conclusion" | "recommendation">, event: FormEvent<HTMLTextAreaElement>) { resizeTextarea(event.currentTarget); updateClinicalField(field, event.currentTarget.value); }
  function updateServiceFee(value: string) { const parsed = value === "" ? 0 : Number(value); updateClinicalField("serviceFeeVnd", parsed); setServiceFeeError(Number.isInteger(parsed) && parsed >= 0 && parsed % 1000 === 0 ? "" : "Phí dịch vụ phải là số nguyên không âm, tăng theo bước 1.000 VND."); }
  function openDetail(item: Visit) {
    const requestId = ++detailRequestRef.current;
    detailTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    activateVisit(item.id);
    setSelectedVisit(item);
    resetLineEditor();
    setDetailError("");
    setDetailLoading(true);
    setModalOpen(false);
    setEditingVisit(null);
    setDetailOpen(true);
    window.setTimeout(() => detailCloseRef.current?.focus(), 0);
    void fetch(`/api/clinical/visits/${encodeURIComponent(item.id)}`).then(async (response) => {
      const body = await response.json() as { item?: Visit; error?: { message?: string } };
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể tải chi tiết lượt khám.");
      if (requestId === detailRequestRef.current && activeVisitIdRef.current === item.id) setSelectedVisit(body.item);
    }).catch((error: unknown) => { if (requestId === detailRequestRef.current && activeVisitIdRef.current === item.id) setDetailError(error instanceof Error ? error.message : "Không thể tải chi tiết lượt khám."); }).finally(() => { if (requestId === detailRequestRef.current && activeVisitIdRef.current === item.id) setDetailLoading(false); });
  }
  const closeCreate = useCallback(() => { if (saving) return; activateVisit(null); setModalOpen(false); setEditingVisit(null); setModalError(""); setServiceFeeError(""); window.setTimeout(() => openCreateRef.current?.focus(), 0); }, [activateVisit, saving]);
  const closeDetail = useCallback(() => { detailRequestRef.current += 1; activateVisit(null); setDetailOpen(false); setDetailLoading(false); window.setTimeout(() => (detailTriggerRef.current ?? openCreateRef.current)?.focus(), 0); }, [activateVisit]);
  async function submitVisit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!selectedPatient || patientSearch.trim()) { setModalError("Hãy chọn một bệnh nhân từ danh sách kết quả trước khi lưu."); return; }
    if (!visitDate) { setModalError("Ngày khám là bắt buộc."); return; }
    if (!Number.isInteger(clinicalFields.serviceFeeVnd) || clinicalFields.serviceFeeVnd < 0 || clinicalFields.serviceFeeVnd % 1000 !== 0) { setServiceFeeError("Phí dịch vụ phải là số nguyên không âm, tăng theo bước 1.000 VND."); return; }
    setSaving(true); setModalError("");
    try {
      const requestKey = createRequestKey || crypto.randomUUID();
      if (!createRequestKey) setCreateRequestKey(requestKey);
      const response = await fetch(editingVisit ? `/api/clinical/visits/${editingVisit.id}` : "/api/clinical/visits", { method: editingVisit ? "PUT" : "POST", headers: { "content-type": "application/json", ...(editingVisit ? {} : { "idempotency-key": requestKey }) }, body: JSON.stringify({ patientId: selectedPatient.id, visitDate, ...clinicalFields }) });
      const body = await response.json() as { item?: Visit } & ErrorBody;
      if (!response.ok || !body.item) { setModalError(body.error?.message ?? `Không thể ${editingVisit ? "cập nhật" : "tạo"} lượt khám.`); return; }
      activateVisit(body.item.id); setSelectedVisit(body.item); setModalOpen(false); setEditingVisit(null); setDetailError(""); setDetailLoading(false); setDetailOpen(true); await load(1, submittedSearch);
    } catch { setModalError(`Không thể kết nối để ${editingVisit ? "cập nhật" : "tạo"} lượt khám.`); }
    finally { setSaving(false); }
  }

  function startResize(event: PointerEvent<HTMLSpanElement>, column: VisitColumn) { event.preventDefault(); event.stopPropagation(); setResizing({ column, startX: event.clientX, startWidth: widths[column] }); }
  function moveColumn(target: VisitColumn) { if (!draggedColumn || draggedColumn === target) return; const next = [...columns]; const from = next.indexOf(draggedColumn); const to = next.indexOf(target); next.splice(from, 1); next.splice(to, 0, draggedColumn); setColumns(next); setDraggedColumn(null); }
  function keyboardResize(column: VisitColumn, delta: number) { setWidths((current) => ({ ...current, [column]: clampWidth(current[column] + delta, defaultWidths[column]) })); }
  function renderCell(item: Visit, column: VisitColumn) {
    if (column === "visitDate") return <td key={column}>{formatDate(item.visitDate)}</td>;
    if (column === "patient") return <td key={column}><strong>{item.patient.fullName}</strong><small>{item.patient.patientCode}{item.patient.phoneRaw ? ` · ${item.patient.phoneRaw}` : ""}</small></td>;
    if (column === "status") return <td key={column}><span className={`status-badge ${item.status === "DRAFT" ? "is-warning" : item.status === "CONFIRMED" ? "is-active" : "is-neutral"}`}>{statusLabel(item.status)}</span></td>;
    if (column === "prescription") return <td key={column}><span className="status-badge is-neutral">{item.prescription.status === "DRAFT" ? "Nháp" : item.prescription.status}</span></td>;
    if (column === "total") return <td key={column}>{formatMoney(totalFor(item))} ₫</td>;
    return <td key={column} className="row-actions"><button type="button" className="icon-button" aria-label={`Xem chi tiết lượt khám của ${item.patient.fullName}`} title="Xem chi tiết" onClick={(event) => { event.stopPropagation(); openDetail(item); }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4z" /><path d="M8 9h8M8 13h8M8 17h4" /></svg></button>{item.status === "DRAFT" ? <button type="button" className="icon-button" aria-label={`Chỉnh sửa lượt khám của ${item.patient.fullName}`} title="Chỉnh sửa" onClick={(event) => { event.stopPropagation(); openEdit(item); }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 16-.7 3.7L8 19l9.8-9.8-3-3z" /><path d="m13.7 6.3 3 3" /></svg></button> : null}</td>;
  }

  function renderPreviewBlock() {
    if (previewError) return <p className="modal-error" role="alert">{previewError}</p>;
    if (!preview) return null;
    return <div className="fefo-preview" aria-live="polite"><div className="fefo-preview-summary"><strong>{preview.fullyAvailable ? "Đủ tồn theo FEFO" : `Thiếu ${preview.shortageBase} đơn vị cơ sở`}</strong><span>Ngày kiểm tra: {formatDate(preview.clinicDate)} · Đã phân bổ {preview.totalAllocatedBase}/{preview.totalRequestedBase}</span></div>{preview.lines.map((line) => <article className="fefo-line" key={line.lineId}><div className="fefo-line-heading"><strong>{line.medicineName}</strong><span className={`status-badge ${line.fullyAvailable ? "is-active" : "is-warning"}`}>{line.fullyAvailable ? "Đủ" : `Thiếu ${line.shortageBase}`}</span></div>{line.allocations.length ? <div className="table-wrap"><table className="fefo-table"><colgroup>{fefoTable.columns.map((column) => <col key={column} style={{ width: fefoTable.widths[column] }} />)}</colgroup><thead><tr>{fefoTable.columns.map((column) => <th key={column} draggable onDragStart={() => fefoTable.setDraggedColumn(column)} onDragOver={(event) => event.preventDefault()} onDrop={() => fefoTable.moveColumn(column)} onDragEnd={() => fefoTable.setDraggedColumn(null)} className={fefoTable.draggedColumn === column ? "is-dragging" : ""}>{fefoColumnLabels[column]}<span className="column-resizer table-column-resizer" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={`Điều chỉnh độ rộng cột ${fefoColumnLabels[column]}`} aria-valuenow={fefoTable.widths[column]} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); fefoTable.keyboardResize(column, event.key === "ArrowRight" ? 16 : -16); } }} onPointerDown={(event) => fefoTable.startResize(event, column)} /></th>)}</tr></thead><tbody>{line.allocations.map((allocation) => <tr key={`${line.lineId}-${allocation.stockId}`}>{fefoTable.columns.map((column) => <td key={column}>{column === "lot" ? allocation.lotNumber : column === "expiry" ? formatDate(allocation.expiryDate) : column === "location" ? allocation.locationCode : allocation.quantityBase}</td>)}</tr>)}</tbody></table></div> : <p className="field-hint">Chưa có tồn hợp lệ để phân bổ.</p>}{line.excluded.length ? <details className="fefo-excluded"><summary>Lô/vị trí bị loại ({line.excluded.length})</summary><ul>{line.excluded.map((candidate) => <li key={`${line.lineId}-${candidate.stockId}`}>{candidate.lotNumber} · {candidate.locationCode}: {reasonLabel(candidate.reasonCode)}</li>)}</ul></details> : null}</article>)}</div>;
  }

  function renderPrescriptionSection(mode: "edit" | "detail", visitId: string) {
    const editable = mode === "edit" && editingVisit?.id === visitId && selectedVisit?.status === "DRAFT" && prescription?.status === "DRAFT";
    const lineBusy = lineSaving || editingLineId !== null;
    const canPreview = selectedVisit?.status === "DRAFT" && prescription?.status === "DRAFT" && Boolean(prescription?.lines.length) && !lineBusy;
    const medicineErrorId = `medicine-lookup-error-${visitId}`;
    return <fieldset className="form-group prescription-section"><legend>Toa thuốc và kiểm tra tồn</legend>{prescriptionLoading ? <div className="table-empty compact-empty" role="status">Đang tải dòng toa…</div> : prescriptionError ? <p className="modal-error" role="alert">{prescriptionError}</p> : prescription ? <><div className="prescription-toolbar"><div><strong>{prescription.lines.length} dòng thuốc</strong><span className="field-hint">Số lượng nhập theo đơn vị cơ sở; quy cách và giá được snapshot khi thêm dòng.</span></div>{canPreview ? <button type="button" className="secondary-button compact-button" disabled={previewLoading} onClick={() => void checkPrescriptionStock(visitId)}>{previewLoading ? "Đang kiểm tra…" : "Kiểm tra tồn"}</button> : lineBusy && editable ? <span className="field-hint">Hoàn tất hoặc hủy sửa dòng trước khi kiểm tra tồn.</span> : null}</div>{editable ? <div className="prescription-line-entry"><label><span className="field-label">Thuốc <span className="required-mark" aria-hidden="true">*</span></span><select value={lineMedicineId} onChange={(event) => { invalidatePreview(); setLineMedicineId(event.target.value); }} disabled={lineSaving || medicineLoading || Boolean(medicineError)} aria-invalid={medicineError ? "true" : "false"} aria-describedby={medicineError ? medicineErrorId : undefined}><option value="">{medicineLoading ? "Đang tải thuốc…" : "Chọn thuốc đang hoạt động"}</option>{medicines.map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name} · {medicine.unitBase} · {formatMoney(medicine.priceVnd)} ₫</option>)}</select>{medicineError ? <span id={medicineErrorId} className="field-error prescription-lookup-error" role="alert">{medicineError}<button type="button" className="text-button" onClick={() => void loadMedicines()} disabled={medicineLoading}>Thử lại</button></span> : null}</label><label><span className="field-label">Số lượng cơ sở <span className="required-mark" aria-hidden="true">*</span></span><input type="number" min={1} step={1} value={lineQuantity} onChange={(event) => { invalidatePreview(); setLineQuantity(event.target.value); }} disabled={lineSaving} /></label><button type="button" className="primary-button compact-button" disabled={lineSaving || !lineMedicineId || !lineQuantity} onClick={() => void addPrescriptionLine()}>{lineSaving ? "Đang lưu…" : "Thêm dòng"}</button></div> : null}{prescription.lines.length ? <div className="table-wrap"><table className="prescription-lines-table"><colgroup>{prescriptionTable.columns.map((column) => <col key={column} style={{ width: prescriptionTable.widths[column] }} />)}</colgroup><thead><tr>{prescriptionTable.columns.map((column) => <th key={column} draggable onDragStart={() => prescriptionTable.setDraggedColumn(column)} onDragOver={(event) => event.preventDefault()} onDrop={() => prescriptionTable.moveColumn(column)} onDragEnd={() => prescriptionTable.setDraggedColumn(null)} className={prescriptionTable.draggedColumn === column ? "is-dragging" : ""}>{prescriptionColumnLabels[column]}<span className="column-resizer table-column-resizer" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={`Điều chỉnh độ rộng cột ${prescriptionColumnLabels[column]}`} aria-valuenow={prescriptionTable.widths[column]} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); prescriptionTable.keyboardResize(column, event.key === "ArrowRight" ? 16 : -16); } }} onPointerDown={(event) => prescriptionTable.startResize(event, column)} /></th>)}</tr></thead><tbody>{prescription.lines.map((line) => { const rowEditing = editingLineId === line.id && editable; return <tr key={line.id}>{prescriptionTable.columns.map((column) => { if (column === "medicine") return <td key={column}>{rowEditing ? <select value={editingLineMedicineId} onChange={(event) => { invalidatePreview(); setEditingLineMedicineId(event.target.value); }} disabled={lineSaving || Boolean(medicineError)} aria-invalid={medicineError ? "true" : "false"}>{medicines.map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name}</option>)}</select> : <><strong>{line.medicine.name}</strong><small>{line.medicineId.slice(0, 8)}</small></>}</td>; if (column === "quantity") return <td key={column}>{rowEditing ? <input className="prescription-quantity-input" type="number" min={1} step={1} value={editingLineQuantity} onChange={(event) => { invalidatePreview(); setEditingLineQuantity(event.target.value); }} disabled={lineSaving} /> : line.quantityBase}</td>; if (column === "specification") return <td key={column}>{line.unitBaseSnapshot} × {line.conversionUnitSnapshot}</td>; if (column === "price") return <td key={column}>{formatMoney(line.unitPriceVndSnapshot)} ₫</td>; if (column === "amount") return <td key={column}>{formatMoney(line.lineAmountVnd)} ₫</td>; return <td key={column} className="row-actions">{editable ? rowEditing ? <><button type="button" className="text-button" onClick={() => void savePrescriptionLine()} disabled={lineSaving}>Lưu</button><button type="button" className="text-button" onClick={cancelLineEdit} disabled={lineSaving}>Hủy</button></> : <><button type="button" className="text-button" onClick={() => { invalidatePreview(); beginLineEdit(line); }} disabled={lineBusy}>Sửa</button><button type="button" className="text-button danger-button" onClick={() => void removePrescriptionLine(line.id)} disabled={lineBusy}>Xóa</button></> : null}</td>; })}</tr>; })}</tbody></table></div> : <div className="table-empty compact-empty">Chưa có dòng thuốc trong toa nháp.</div>}<div className="prescription-total-row"><span>Tổng toa thuốc</span><strong>{formatMoney(prescription.totalAmountVnd)} ₫</strong></div>{renderPreviewBlock()}</> : null}</fieldset>;
  }

  useEffect(() => {
    if (!modalOpen && !detailOpen) return;
    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape" && !saving) {
        if (modalOpen) closeCreate();
        else closeDetail();
      }
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [closeCreate, closeDetail, detailOpen, modalOpen, saving]);

  return <div className="visit-page">
    <div className="workspace-toolbar"><div><p className="eyebrow">LÂM SÀNG</p><h1>Phiếu khám</h1></div><button ref={openCreateRef} type="button" className="primary-button" onClick={openCreate}>Lượt khám mới</button></div>
    {error ? <p className="inline-error" role="alert">{error}</p> : null}
    <section className="medicine-table-panel visit-list-panel" aria-labelledby="visit-list-title"><div className="table-toolbar"><div><h2 id="visit-list-title">Danh sách lượt khám</h2><p className="muted">Mỗi lượt khám có toa thuốc nháp riêng, không trộn dữ liệu giữa các lần.</p></div><form className="table-filters" onSubmit={(event) => { event.preventDefault(); setSubmittedSearch(search); void load(1, search); }}><label className="sr-only" htmlFor="visit-search">Tìm lượt khám</label><input id="visit-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tên, mã hồ sơ hoặc số điện thoại" /><button type="submit" className="search-button">Tìm kiếm</button></form></div>{loading ? <div className="table-empty" role="status">Đang tải lượt khám…</div> : items.length === 0 ? <div className="table-empty"><strong>{search ? "Không tìm thấy lượt khám phù hợp" : "Chưa có lượt khám"}</strong><span>Chọn bệnh nhân để bắt đầu một lượt khám nháp.</span><button type="button" className="primary-button compact-button" onClick={openCreate}>Lượt khám mới</button></div> : <div className="table-wrap"><table className="visit-table"><colgroup>{columns.map((column) => <col key={column} style={{ width: widths[column] }} />)}</colgroup><thead><tr>{columns.map((column) => <th key={column} draggable={column !== "actions"} onDragStart={() => { if (column !== "actions") setDraggedColumn(column); }} onDragOver={(event) => event.preventDefault()} onDrop={() => { if (column !== "actions") moveColumn(column); }}>{columnLabels[column]}{column !== "actions" ? <span className="column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${columnLabels[column]}`} aria-valuenow={widths[column]} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); keyboardResize(column, event.key === "ArrowRight" ? 16 : -16); } }} onPointerDown={(event) => startResize(event, column)} /> : null}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id} tabIndex={0} className={selectedVisit?.id === item.id && detailOpen ? "is-selected" : ""} onClick={() => openDetail(item)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDetail(item); } }}>{columns.map((column) => renderCell(item, column))}</tr>)}</tbody></table><p className="table-hint">Bấm dòng hoặc icon để mở popup; kéo tiêu đề để đổi vị trí cột; kéo mép phải để chỉnh độ rộng.</p><div className="table-pagination"><span>Hiển thị {items.length} / {total} lượt khám</span><div><button type="button" className="secondary-button compact-button" disabled={page <= 1 || loading} onClick={() => void load(page - 1)}>Trước</button><span className="page-indicator">Trang {page} / {totalPages}</span><button type="button" className="secondary-button compact-button" disabled={page >= totalPages || loading} onClick={() => void load(page + 1)}>Sau</button></div></div></div>}</section>
    {detailOpen && selectedVisit ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDetail(); }}><section className="medicine-modal visit-modal visit-detail-modal" role="dialog" aria-modal="true" aria-labelledby="visit-detail-title"><div className="panel-heading"><div><p className="eyebrow">CHI TIẾT LƯỢT KHÁM</p><h2 id="visit-detail-title">{selectedVisit.patient.fullName}</h2><p className="muted">{selectedVisit.patient.patientCode} · Ngày khám {formatDate(selectedVisit.visitDate)}</p></div><button ref={detailCloseRef} type="button" className="modal-close" aria-label="Đóng chi tiết lượt khám" onClick={closeDetail}>×</button></div>{detailLoading ? <div className="table-empty" role="status">Đang tải nội dung lượt khám…</div> : detailError ? <p className="modal-error" role="alert">{detailError}</p> : <><div className="visit-detail-summary"><span className={`status-badge ${selectedVisit.status === "DRAFT" ? "is-warning" : selectedVisit.status === "CONFIRMED" ? "is-active" : "is-neutral"}`}>{statusLabel(selectedVisit.status)}</span><span className="field-hint">Toa thuốc: {selectedVisit.prescription.status === "DRAFT" ? "Nháp" : selectedVisit.prescription.status}</span></div><fieldset className="form-group visit-detail-fields"><legend>Nội dung khám</legend><div className="visit-readonly-grid"><div><span className="field-label">Lý do khám</span><p className="visit-detail-value">{selectedVisit.reasonForVisit || "Chưa nhập"}</p></div><div><span className="field-label">Triệu chứng</span><p className="visit-detail-value">{selectedVisit.symptoms || "Chưa nhập"}</p></div><div><span className="field-label">Dấu hiệu khám</span><p className="visit-detail-value">{selectedVisit.examFindings || "Chưa nhập"}</p></div><div><span className="field-label">Chẩn đoán</span><p className="visit-detail-value">{selectedVisit.diagnosis || "Chưa nhập"}</p></div><div><span className="field-label">Kết luận</span><p className="visit-detail-value">{selectedVisit.conclusion || "Chưa nhập"}</p></div><div><span className="field-label">Khuyến nghị</span><p className="visit-detail-value">{selectedVisit.recommendation || "Chưa nhập"}</p></div></div></fieldset>{renderPrescriptionSection("detail", selectedVisit.id)}<div className="visit-section-grid visit-summary-grid"><article className="visit-section-card"><div><span className="visit-section-icon" aria-hidden="true">₫</span><h3>Phí dịch vụ</h3></div><strong className="visit-total">{formatMoney(selectedVisit.serviceFeeVnd)} ₫</strong><p>Phí do bác sĩ nhập, theo bước 1.000 VND.</p></article><article className="visit-section-card"><div><span className="visit-section-icon" aria-hidden="true">Σ</span><h3>Tổng tiền phiếu</h3></div><strong className="visit-total">{formatMoney(totalFor(selectedVisit))} ₫</strong><p>Phí dịch vụ + tổng toa thuốc.</p></article><article className="visit-section-card"><div><span className="visit-section-icon" aria-hidden="true">▣</span><h3>Phiếu in</h3></div><p>Preview và in phiếu sẽ được triển khai ở Story 3.7.</p><button type="button" className="secondary-button compact-button" disabled>Chưa khả dụng</button></article></div><div className="form-actions"><button type="button" className="secondary-button" onClick={closeDetail}>Đóng</button>{selectedVisit.status === "DRAFT" ? <button type="button" className="primary-button" onClick={() => openEdit(selectedVisit)}>Chỉnh sửa</button> : null}</div></>}</section></div> : null}
    {modalOpen ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCreate(); }}><section className="medicine-modal visit-modal" role="dialog" aria-modal="true" aria-labelledby="visit-form-title"><div className="panel-heading"><div><p className="eyebrow">{editingVisit ? "CHỈNH SỬA" : "THÊM MỚI"}</p><h2 id="visit-form-title">{editingVisit ? "Chỉnh sửa nội dung khám" : "Tạo phiếu khám nháp"}</h2><p className="muted">Bệnh nhân và ngày khám thuộc cùng một lượt; nội dung có thể tiếp tục hoàn thiện trước khi chốt.</p></div><button ref={modalCloseRef} type="button" className="modal-close" aria-label="Đóng popup lượt khám" onClick={closeCreate}>×</button></div>{modalError ? <p className="modal-error" role="alert">{modalError}</p> : null}<form className="patient-form" onSubmit={submitVisit} noValidate><fieldset className="form-group"><legend>Thông tin lượt khám</legend><div className="form-group-grid visit-form-grid"><div className="patient-field"><label className="field-label" htmlFor="visit-patient-search">Bệnh nhân <span className="required-mark" aria-hidden="true">*</span></label><div className="patient-input-shell" data-patient-picker><input ref={patientInputRef} id="visit-patient-search" autoFocus value={patientSearch || patientLabel(selectedPatient)} onFocus={handlePatientFocus} onBlur={handlePatientBlur} onChange={(event) => handlePatientChange(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setPatientDropdownOpen(false); } if (event.key === "ArrowDown" && patientDropdownOpen && patientOptions.length > 0) { event.preventDefault(); firstPatientOptionRef.current?.focus(); } }} placeholder="Tìm tên, mã hồ sơ hoặc số điện thoại" role="combobox" aria-required="true" aria-autocomplete="list" aria-expanded={patientDropdownOpen} aria-controls="visit-patient-options" />{patientDropdownOpen ? <div id="visit-patient-options" className="patient-dropdown" role="listbox" aria-label="Kết quả tìm bệnh nhân">{patientSearchError ? <div className="patient-dropdown-state" role="alert">{patientSearchError}</div> : patientSearchLoading ? <div className="patient-dropdown-state" role="status">Đang tìm hồ sơ…</div> : patientOptions.length ? patientOptions.map((patient, index) => <button ref={(element) => { patientOptionRefs.current[index] = element; if (index === 0) firstPatientOptionRef.current = element; }} type="button" role="option" aria-selected={selectedPatient?.id === patient.id} key={patient.id} className={`patient-option${selectedPatient?.id === patient.id ? " is-selected" : ""}`} onMouseDown={(event) => event.preventDefault()} onKeyDown={(event) => handlePatientOptionKeyDown(event, index)} onClick={() => selectPatient(patient)}><span><strong>{patient.fullName}</strong><small>{patient.patientCode}{patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}</small></span><span aria-hidden="true">{selectedPatient?.id === patient.id ? "✓" : ""}</span></button>) : <div className="patient-dropdown-state">{patientSearch ? "Không tìm thấy hồ sơ phù hợp." : "Nhập từ khóa để tìm bệnh nhân."}</div>}</div> : null}</div></div><label><span className="field-label">Ngày khám <span className="required-mark" aria-hidden="true">*</span></span><input type="date" value={visitDate} required onChange={(event) => setVisitDate(event.target.value)} /></label></div></fieldset><fieldset className="form-group"><legend>Nội dung khám</legend><div className="form-group-grid visit-form-grid clinical-form-grid"><label><span className="field-label">Lý do khám</span><textarea className="clinical-auto-grow" rows={1} value={clinicalFields.reasonForVisit} maxLength={5000} onChange={(event) => updateClinicalTextarea("reasonForVisit", event)} /></label><label><span className="field-label">Triệu chứng</span><textarea className="clinical-auto-grow" rows={1} value={clinicalFields.symptoms} maxLength={5000} onChange={(event) => updateClinicalTextarea("symptoms", event)} /></label><label><span className="field-label">Dấu hiệu khám</span><textarea className="clinical-auto-grow" rows={1} value={clinicalFields.examFindings} maxLength={5000} onChange={(event) => updateClinicalTextarea("examFindings", event)} /></label><label><span className="field-label">Chẩn đoán</span><textarea className="clinical-auto-grow" rows={1} value={clinicalFields.diagnosis} maxLength={5000} onChange={(event) => updateClinicalTextarea("diagnosis", event)} /></label><label><span className="field-label">Kết luận</span><textarea className="clinical-auto-grow" rows={1} value={clinicalFields.conclusion} maxLength={5000} onChange={(event) => updateClinicalTextarea("conclusion", event)} /></label><label><span className="field-label">Khuyến nghị</span><textarea className="clinical-auto-grow" rows={1} value={clinicalFields.recommendation} maxLength={5000} onChange={(event) => updateClinicalTextarea("recommendation", event)} /></label><label className="service-fee-field"><span className="field-label">Phí dịch vụ (VND)</span><input type="number" min={0} step={1000} value={clinicalFields.serviceFeeVnd} aria-invalid={serviceFeeError ? "true" : "false"} aria-describedby="service-fee-help service-fee-error" onChange={(event) => updateServiceFee(event.target.value)} /><span id="service-fee-help" className="field-hint">Số nguyên, tăng/giảm theo bước 1.000 VND.</span>{serviceFeeError ? <span id="service-fee-error" className="field-error" role="alert">{serviceFeeError}</span> : null}</label></div></fieldset>{editingVisit ? renderPrescriptionSection("edit", editingVisit.id) : <fieldset className="form-group prescription-section"><legend>Toa thuốc và kiểm tra tồn</legend><p className="field-hint">Lưu phiếu khám nháp trước, sau đó mở chỉnh sửa để thêm dòng thuốc và kiểm tra tồn.</p></fieldset>}<div className="form-actions"><button type="submit" className="primary-button" disabled={saving || !selectedPatient || Boolean(patientSearch.trim())}>{saving ? "Đang lưu…" : editingVisit ? "Lưu nội dung nháp" : "Lưu phiếu khám nháp"}</button><button type="button" className="secondary-button" disabled={saving} onClick={closeCreate}>Hủy</button></div></form></section></div> : null}
  </div>;
}
