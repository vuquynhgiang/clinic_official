"use client";

import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type FormEvent } from "react";

type VisitStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";
type ClinicalFields = { reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; serviceFeeVnd: number };
type Visit = { id: string; patientId: string; visitDate: string; status: VisitStatus; patient: PatientOption; prescription: { id: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmountVnd: number } } & ClinicalFields & { totalAmountVnd: number };
type PatientOption = { id: string; patientCode: string; fullName: string; gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định"; phoneRaw: string | null; birthDate: string | null };
type VisitColumn = "visitDate" | "patient" | "status" | "prescription" | "total" | "actions";
type ErrorBody = { error?: { code?: string; message?: string } };

const defaultColumns: VisitColumn[] = ["visitDate", "patient", "status", "prescription", "total", "actions"];
const columnLabels: Record<VisitColumn, string> = { visitDate: "Ngày khám", patient: "Bệnh nhân", status: "Trạng thái", prescription: "Toa thuốc", total: "Tổng tiền", actions: "Thao tác" };
const defaultWidths: Record<VisitColumn, number> = { visitDate: 150, patient: 300, status: 150, prescription: 150, total: 150, actions: 110 };
const columnStorageKey = "thclinic.visit-list.columns";
const widthStorageKey = "thclinic.visit-list.column-widths";

function clinicTodayIso() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()); }
function formatDate(value: string) { return new Intl.DateTimeFormat("vi-VN").format(new Date(`${value}T00:00:00`)); }
function formatMoney(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function clampWidth(value: number, fallback: number) { return Math.max(110, Math.min(480, Number.isFinite(value) ? value : fallback)); }
function statusLabel(status: Visit["status"]) { return status === "DRAFT" ? "Nháp" : status === "CONFIRMED" ? "Đã chốt" : "Đã hủy"; }
function patientLabel(patient: PatientOption | null) { return patient ? `${patient.patientCode} · ${patient.fullName}${patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}` : ""; }
function emptyClinicalFields(): ClinicalFields { return { reasonForVisit: "", symptoms: "", examFindings: "", diagnosis: "", conclusion: "", recommendation: "", serviceFeeVnd: 0 }; }
function totalFor(visit: Visit) { return visit.totalAmountVnd ?? visit.serviceFeeVnd + visit.prescription.totalAmountVnd; }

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

  function openCreate() { createFlowRef.current += 1; detailRequestRef.current += 1; setEditingVisit(null); setCreateRequestKey(crypto.randomUUID()); setSelectedPatient(null); setPatientSearch(""); setPatientOptions([]); setPatientDropdownOpen(false); setPatientSearchError(""); setVisitDate(clinicTodayIso()); setClinicalFields(emptyClinicalFields()); setModalError(""); setServiceFeeError(""); setDetailError(""); setDetailLoading(false); setDetailOpen(false); setModalOpen(true); }
  function openEdit(item: Visit) { if (item.status !== "DRAFT") return; createFlowRef.current += 1; detailRequestRef.current += 1; setEditingVisit(item); setCreateRequestKey(""); setSelectedPatient(item.patient); setPatientSearch(""); setPatientOptions([]); setPatientDropdownOpen(false); setPatientSearchError(""); setVisitDate(item.visitDate); setClinicalFields({ reasonForVisit: item.reasonForVisit, symptoms: item.symptoms, examFindings: item.examFindings, diagnosis: item.diagnosis, conclusion: item.conclusion, recommendation: item.recommendation, serviceFeeVnd: item.serviceFeeVnd }); setModalError(""); setServiceFeeError(""); setDetailError(""); setDetailLoading(false); setDetailOpen(false); setModalOpen(true); }
  function handlePatientFocus(event: FocusEvent<HTMLInputElement>) { setPatientDropdownOpen(true); if (selectedPatient && !patientSearch) window.setTimeout(() => event.currentTarget.select(), 0); }
  function handlePatientChange(value: string) { setPatientSearch(value); setPatientOptions([]); setPatientSearchError(""); setPatientDropdownOpen(true); setModalError(""); }
  function handlePatientBlur(event: FocusEvent<HTMLInputElement>) { const next = event.relatedTarget; if (next instanceof HTMLElement && next.closest("[data-patient-picker]")) return; window.setTimeout(() => { const active = document.activeElement; if (!(active instanceof HTMLElement) || !active.closest("[data-patient-picker]")) setPatientDropdownOpen(false); }, 0); }
  function handlePatientOptionKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) { if (!patientOptions.length) return; if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") { event.preventDefault(); const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? patientOptions.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + patientOptions.length) % patientOptions.length; patientOptionRefs.current[nextIndex]?.focus(); } if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setPatientDropdownOpen(false); patientInputRef.current?.focus(); } }
  function selectPatient(patient: PatientOption) { setSelectedPatient(patient); setPatientSearch(""); setPatientOptions([]); setPatientSearchError(""); setPatientDropdownOpen(false); setModalError(""); }
  function updateClinicalField(field: keyof ClinicalFields, value: string | number) { setClinicalFields((current) => ({ ...current, [field]: value })); }
  function updateServiceFee(value: string) { const parsed = value === "" ? 0 : Number(value); updateClinicalField("serviceFeeVnd", parsed); setServiceFeeError(Number.isInteger(parsed) && parsed >= 0 && parsed % 1000 === 0 ? "" : "Phí dịch vụ phải là số nguyên không âm, tăng theo bước 1.000 VND."); }
  function openDetail(item: Visit) {
    const requestId = ++detailRequestRef.current;
    detailTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedVisit(item);
    setDetailError("");
    setDetailLoading(true);
    setModalOpen(false);
    setEditingVisit(null);
    setDetailOpen(true);
    window.setTimeout(() => detailCloseRef.current?.focus(), 0);
    void fetch(`/api/clinical/visits/${encodeURIComponent(item.id)}`).then(async (response) => {
      const body = await response.json() as { item?: Visit; error?: { message?: string } };
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể tải chi tiết lượt khám.");
      if (requestId === detailRequestRef.current) setSelectedVisit(body.item);
    }).catch((error: unknown) => { if (requestId === detailRequestRef.current) setDetailError(error instanceof Error ? error.message : "Không thể tải chi tiết lượt khám."); }).finally(() => { if (requestId === detailRequestRef.current) setDetailLoading(false); });
  }
  const closeCreate = useCallback(() => { if (saving) return; setModalOpen(false); setEditingVisit(null); setModalError(""); setServiceFeeError(""); window.setTimeout(() => openCreateRef.current?.focus(), 0); }, [saving]);
  const closeDetail = useCallback(() => { detailRequestRef.current += 1; setDetailOpen(false); setDetailLoading(false); window.setTimeout(() => (detailTriggerRef.current ?? openCreateRef.current)?.focus(), 0); }, []);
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
      setSelectedVisit(body.item); setModalOpen(false); setEditingVisit(null); setDetailError(""); setDetailLoading(false); setDetailOpen(true); await load(1, submittedSearch);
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
    {detailOpen && selectedVisit ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDetail(); }}><section className="medicine-modal visit-modal visit-detail-modal" role="dialog" aria-modal="true" aria-labelledby="visit-detail-title"><div className="panel-heading"><div><p className="eyebrow">CHI TIẾT LƯỢT KHÁM</p><h2 id="visit-detail-title">{selectedVisit.patient.fullName}</h2><p className="muted">{selectedVisit.patient.patientCode} · Ngày khám {formatDate(selectedVisit.visitDate)}</p></div><button ref={detailCloseRef} type="button" className="modal-close" aria-label="Đóng chi tiết lượt khám" onClick={closeDetail}>×</button></div>{detailLoading ? <div className="table-empty" role="status">Đang tải nội dung lượt khám…</div> : detailError ? <p className="modal-error" role="alert">{detailError}</p> : <><div className="visit-detail-summary"><span className={`status-badge ${selectedVisit.status === "DRAFT" ? "is-warning" : selectedVisit.status === "CONFIRMED" ? "is-active" : "is-neutral"}`}>{statusLabel(selectedVisit.status)}</span><span className="field-hint">Toa thuốc: {selectedVisit.prescription.status === "DRAFT" ? "Nháp" : selectedVisit.prescription.status}</span></div><fieldset className="form-group visit-detail-fields"><legend>Nội dung khám</legend><div className="visit-readonly-grid"><div><span className="field-label">Lý do khám</span><p className="visit-detail-value">{selectedVisit.reasonForVisit || "Chưa nhập"}</p></div><div><span className="field-label">Triệu chứng</span><p className="visit-detail-value">{selectedVisit.symptoms || "Chưa nhập"}</p></div><div><span className="field-label">Dấu hiệu khám</span><p className="visit-detail-value">{selectedVisit.examFindings || "Chưa nhập"}</p></div><div><span className="field-label">Chẩn đoán</span><p className="visit-detail-value">{selectedVisit.diagnosis || "Chưa nhập"}</p></div><div><span className="field-label">Kết luận</span><p className="visit-detail-value">{selectedVisit.conclusion || "Chưa nhập"}</p></div><div><span className="field-label">Khuyến nghị</span><p className="visit-detail-value">{selectedVisit.recommendation || "Chưa nhập"}</p></div></div></fieldset><div className="visit-section-grid"><article className="visit-section-card"><div><span className="visit-section-icon" aria-hidden="true">Rx</span><h3>Toa thuốc</h3></div><p>Toa được giữ đúng lượt khám; dòng thuốc sẽ được nhập ở slice kế tiếp.</p><span className="status-badge is-neutral">{selectedVisit.prescription.status === "DRAFT" ? "Nháp" : selectedVisit.prescription.status} · {selectedVisit.prescription.id.slice(0, 8)}</span><strong>{formatMoney(selectedVisit.prescription.totalAmountVnd)} ₫</strong></article><article className="visit-section-card"><div><span className="visit-section-icon" aria-hidden="true">₫</span><h3>Phí dịch vụ</h3></div><strong className="visit-total">{formatMoney(selectedVisit.serviceFeeVnd)} ₫</strong><p>Phí do bác sĩ nhập, theo bước 1.000 VND.</p></article><article className="visit-section-card"><div><span className="visit-section-icon" aria-hidden="true">Σ</span><h3>Tổng tiền phiếu</h3></div><strong className="visit-total">{formatMoney(totalFor(selectedVisit))} ₫</strong><p>Phí dịch vụ + tổng toa thuốc.</p></article><article className="visit-section-card"><div><span className="visit-section-icon" aria-hidden="true">▣</span><h3>Phiếu in</h3></div><p>Preview và in phiếu sẽ được triển khai ở Story 3.7.</p><button type="button" className="secondary-button compact-button" disabled>Chưa khả dụng</button></article></div><div className="form-actions"><button type="button" className="secondary-button" onClick={closeDetail}>Đóng</button>{selectedVisit.status === "DRAFT" ? <button type="button" className="primary-button" onClick={() => openEdit(selectedVisit)}>Chỉnh sửa</button> : null}</div></>}</section></div> : null}
    {modalOpen ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCreate(); }}><section className="medicine-modal visit-modal" role="dialog" aria-modal="true" aria-labelledby="visit-form-title"><div className="panel-heading"><div><p className="eyebrow">{editingVisit ? "CHỈNH SỬA" : "THÊM MỚI"}</p><h2 id="visit-form-title">{editingVisit ? "Chỉnh sửa nội dung khám" : "Tạo phiếu khám nháp"}</h2><p className="muted">Bệnh nhân và ngày khám thuộc cùng một lượt; nội dung có thể tiếp tục hoàn thiện trước khi chốt.</p></div><button ref={modalCloseRef} type="button" className="modal-close" aria-label="Đóng popup lượt khám" onClick={closeCreate}>×</button></div>{modalError ? <p className="modal-error" role="alert">{modalError}</p> : null}<form className="patient-form" onSubmit={submitVisit} noValidate><fieldset className="form-group"><legend>Thông tin lượt khám</legend><div className="form-group-grid visit-form-grid"><div className="patient-field"><label className="field-label" htmlFor="visit-patient-search">Bệnh nhân <span className="required-mark" aria-hidden="true">*</span></label><div className="patient-input-shell" data-patient-picker><input ref={patientInputRef} id="visit-patient-search" autoFocus value={patientSearch || patientLabel(selectedPatient)} onFocus={handlePatientFocus} onBlur={handlePatientBlur} onChange={(event) => handlePatientChange(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setPatientDropdownOpen(false); } if (event.key === "ArrowDown" && patientDropdownOpen && patientOptions.length > 0) { event.preventDefault(); firstPatientOptionRef.current?.focus(); } }} placeholder="Tìm tên, mã hồ sơ hoặc số điện thoại" role="combobox" aria-required="true" aria-autocomplete="list" aria-expanded={patientDropdownOpen} aria-controls="visit-patient-options" />{patientDropdownOpen ? <div id="visit-patient-options" className="patient-dropdown" role="listbox" aria-label="Kết quả tìm bệnh nhân">{patientSearchError ? <div className="patient-dropdown-state" role="alert">{patientSearchError}</div> : patientSearchLoading ? <div className="patient-dropdown-state" role="status">Đang tìm hồ sơ…</div> : patientOptions.length ? patientOptions.map((patient, index) => <button ref={(element) => { patientOptionRefs.current[index] = element; if (index === 0) firstPatientOptionRef.current = element; }} type="button" role="option" aria-selected={selectedPatient?.id === patient.id} key={patient.id} className={`patient-option${selectedPatient?.id === patient.id ? " is-selected" : ""}`} onMouseDown={(event) => event.preventDefault()} onKeyDown={(event) => handlePatientOptionKeyDown(event, index)} onClick={() => selectPatient(patient)}><span><strong>{patient.fullName}</strong><small>{patient.patientCode}{patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}</small></span><span aria-hidden="true">{selectedPatient?.id === patient.id ? "✓" : ""}</span></button>) : <div className="patient-dropdown-state">{patientSearch ? "Không tìm thấy hồ sơ phù hợp." : "Nhập từ khóa để tìm bệnh nhân."}</div>}</div> : null}</div></div><label><span className="field-label">Ngày khám <span className="required-mark" aria-hidden="true">*</span></span><input type="date" value={visitDate} required onChange={(event) => setVisitDate(event.target.value)} /></label></div></fieldset><fieldset className="form-group"><legend>Nội dung khám</legend><div className="form-group-grid visit-form-grid clinical-form-grid"><label><span className="field-label">Lý do khám</span><textarea rows={2} value={clinicalFields.reasonForVisit} maxLength={5000} onChange={(event) => updateClinicalField("reasonForVisit", event.target.value)} /></label><label><span className="field-label">Triệu chứng</span><textarea rows={2} value={clinicalFields.symptoms} maxLength={5000} onChange={(event) => updateClinicalField("symptoms", event.target.value)} /></label><label><span className="field-label">Dấu hiệu khám</span><textarea rows={3} value={clinicalFields.examFindings} maxLength={5000} onChange={(event) => updateClinicalField("examFindings", event.target.value)} /></label><label><span className="field-label">Chẩn đoán</span><textarea rows={3} value={clinicalFields.diagnosis} maxLength={5000} onChange={(event) => updateClinicalField("diagnosis", event.target.value)} /></label><label><span className="field-label">Kết luận</span><textarea rows={3} value={clinicalFields.conclusion} maxLength={5000} onChange={(event) => updateClinicalField("conclusion", event.target.value)} /></label><label><span className="field-label">Khuyến nghị</span><textarea rows={3} value={clinicalFields.recommendation} maxLength={5000} onChange={(event) => updateClinicalField("recommendation", event.target.value)} /></label><label className="service-fee-field"><span className="field-label">Phí dịch vụ (VND)</span><input type="number" min={0} step={1000} value={clinicalFields.serviceFeeVnd} aria-invalid={serviceFeeError ? "true" : "false"} aria-describedby="service-fee-help service-fee-error" onChange={(event) => updateServiceFee(event.target.value)} /><span id="service-fee-help" className="field-hint">Số nguyên, tăng/giảm theo bước 1.000 VND.</span>{serviceFeeError ? <span id="service-fee-error" className="field-error" role="alert">{serviceFeeError}</span> : null}</label></div></fieldset><div className="form-actions"><button type="submit" className="primary-button" disabled={saving || !selectedPatient || Boolean(patientSearch.trim())}>{saving ? "Đang lưu…" : editingVisit ? "Lưu nội dung nháp" : "Lưu phiếu khám nháp"}</button><button type="button" className="secondary-button" onClick={closeCreate}>Hủy</button></div></form></section></div> : null}
  </div>;
}
