"use client";

import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from "react";
import { defaultPatientColumns, parsePatientColumnOrder, reorderPatientColumns, type PatientColumnKey } from "./patient-table-columns";

type Patient = { id: string; patientCode: string; fullName: string; gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định"; birthDate: string | null; birthYear: number | null; phoneRaw: string | null; address: string | null; notes: string | null; active: boolean; createdAt: string; updatedAt: string };
type Candidate = Pick<Patient, "id" | "patientCode" | "fullName" | "gender" | "birthDate" | "birthYear" | "phoneRaw">;
type FormState = { fullName: string; gender: Patient["gender"]; birthDate: string; birthYear: string; phoneRaw: string; address: string; notes: string };
type ErrorBody = { error?: { code?: string; message?: string; candidates?: Candidate[] } };

const columnLabels: Record<PatientColumnKey, string> = { patientCode: "Mã hồ sơ", fullName: "Họ tên", phoneRaw: "Điện thoại", gender: "Giới tính", birth: "Ngày/năm sinh", status: "Trạng thái", actions: "Thao tác" };
const columnStorageKey = "thclinic.patient-list.columns";
const columnWidthStorageKey = "thclinic.patient-list.column-widths";
const defaultColumnWidths: Record<PatientColumnKey, number> = { patientCode: 160, fullName: 240, phoneRaw: 160, gender: 150, birth: 160, status: 120, actions: 100 };
const emptyForm: FormState = { fullName: "", gender: "Chưa xác định", birthDate: "", birthYear: "", phoneRaw: "", address: "", notes: "" };
let columnsSnapshot = defaultPatientColumns;
let columnsSnapshotRaw: string | null = null;
let widthsSnapshot = defaultColumnWidths;
let widthsSnapshotRaw: string | null = null;

function clampWidth(value: unknown, fallback: number) { return typeof value === "number" && Number.isFinite(value) ? Math.max(96, Math.min(480, value)) : fallback; }
function readColumns() { if (typeof window === "undefined") return defaultPatientColumns; const raw = window.localStorage.getItem(columnStorageKey); if (raw === columnsSnapshotRaw) return columnsSnapshot; columnsSnapshotRaw = raw; columnsSnapshot = parsePatientColumnOrder(raw); return columnsSnapshot; }
function subscribeColumns(callback: () => void) { window.addEventListener("thclinic-patient-columns-change", callback); return () => window.removeEventListener("thclinic-patient-columns-change", callback); }
function readWidths() { if (typeof window === "undefined") return defaultColumnWidths; const raw = window.localStorage.getItem(columnWidthStorageKey); if (raw === widthsSnapshotRaw) return widthsSnapshot; widthsSnapshotRaw = raw; try { const parsed = JSON.parse(raw ?? "null") as Partial<Record<PatientColumnKey, number>> | null; widthsSnapshot = Object.fromEntries(Object.keys(defaultColumnWidths).map((key) => [key, clampWidth(parsed?.[key as PatientColumnKey], defaultColumnWidths[key as PatientColumnKey])])) as Record<PatientColumnKey, number>; } catch { widthsSnapshot = defaultColumnWidths; } return widthsSnapshot; }
function subscribeWidths(callback: () => void) { window.addEventListener("thclinic-patient-widths-change", callback); return () => window.removeEventListener("thclinic-patient-widths-change", callback); }
function formatBirth(patient: Patient | Candidate) { if (patient.birthDate) return new Date(patient.birthDate).toLocaleDateString("vi-VN"); return patient.birthYear ? String(patient.birthYear) : "Chưa cập nhật"; }
function formatCandidate(candidate: Candidate) { return `${candidate.fullName} · ${candidate.patientCode}${candidate.phoneRaw ? ` · ${candidate.phoneRaw}` : ""}`; }
function clinicTodayIso() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()); }
function formFromPatient(patient: Patient): FormState { return { fullName: patient.fullName, gender: patient.gender, birthDate: patient.birthDate ? new Date(patient.birthDate).toISOString().slice(0, 10) : "", birthYear: patient.birthYear ? String(patient.birthYear) : "", phoneRaw: patient.phoneRaw ?? "", address: patient.address ?? "", notes: patient.notes ?? "" }; }

export function PatientsWorkspace({ initialItems, initialTotal, initialTotalPages, initialSelectedPatient }: { initialItems: Patient[]; initialTotal: number; initialTotalPages: number; initialSelectedPatient?: Patient | null }) {
  const router = useRouter();
  const columns = useSyncExternalStore(subscribeColumns, readColumns, () => defaultPatientColumns);
  const savedWidths = useSyncExternalStore(subscribeWidths, readWidths, () => defaultColumnWidths);
  const [items, setItems] = useState(initialItems);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(Boolean(initialSelectedPatient));
  const [editing, setEditing] = useState<Patient | null>(initialSelectedPatient ?? null);
  const [form, setForm] = useState<FormState>(() => initialSelectedPatient ? formFromPatient(initialSelectedPatient) : emptyForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const fieldRefs = useRef<Partial<Record<keyof FormState, HTMLInputElement | null>>>({});
  const [draggedColumn, setDraggedColumn] = useState<PatientColumnKey | null>(null);
  const [liveWidths, setLiveWidths] = useState<Record<PatientColumnKey, number> | null>(null);
  const [resizing, setResizing] = useState<{ column: PatientColumnKey; startX: number; startWidth: number } | null>(null);
  const requestRef = useRef(0);
  const widths = liveWidths ?? savedWidths;
  const widthsRef = useRef(widths);
  useEffect(() => { widthsRef.current = widths; }, [widths]);

  useEffect(() => {
    if (!resizing) return;
    const state = resizing;
    function move(event: globalThis.PointerEvent) { const next = { ...widthsRef.current, [state.column]: clampWidth(state.startWidth + event.clientX - state.startX, defaultColumnWidths[state.column]) }; widthsRef.current = next; setLiveWidths(next); }
    function stop() { window.localStorage.setItem(columnWidthStorageKey, JSON.stringify(widthsRef.current)); window.dispatchEvent(new Event("thclinic-patient-widths-change")); setLiveWidths(null); setResizing(null); }
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); window.addEventListener("pointercancel", stop); window.addEventListener("blur", stop);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); window.removeEventListener("blur", stop); };
  }, [resizing]);

  const load = useCallback(async (targetPage = page, targetSearch = submittedSearch) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(targetPage), pageSize: "10" });
      if (targetSearch.trim()) params.set("search", targetSearch.trim());
      const response = await fetch(`/api/clinical/patients?${params}`);
      if (requestId !== requestRef.current) return;
      if (response.status === 401) { router.push("/login"); return; }
      const body = await response.json() as { items?: Patient[]; page?: number; total?: number; totalPages?: number; error?: { message?: string } };
      if (!response.ok) setError(body.error?.message ?? "Không thể tải hồ sơ bệnh nhân.");
      else { const resolvedPages = Math.max(1, body.totalPages ?? 1); setItems(body.items ?? []); setPage(Math.min(body.page ?? targetPage, resolvedPages)); setTotal(body.total ?? 0); setTotalPages(resolvedPages); setError(""); }
    } catch { if (requestId === requestRef.current) setError("Không thể kết nối để tải hồ sơ bệnh nhân."); }
    finally { if (requestId === requestRef.current) setLoading(false); }
  }, [page, router, submittedSearch]);

  useEffect(() => {
    if (search === submittedSearch) return;
    const timer = window.setTimeout(() => { setSubmittedSearch(search); void load(1, search); }, 350);
    return () => window.clearTimeout(timer);
  }, [load, search, submittedSearch]);

  function openCreate() { lastTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setEditing(null); setForm(emptyForm); setFieldErrors({}); setError(""); setCandidates([]); setConfirmDuplicate(false); setIdempotencyKey(crypto.randomUUID()); setModalOpen(true); }
  function openEdit(patient: Patient) { lastTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setEditing(patient); setForm(formFromPatient(patient)); setFieldErrors({}); setError(""); setCandidates([]); setConfirmDuplicate(false); setIdempotencyKey(""); setModalOpen(true); }
  function closeModal() {
    if (saving) return;
    setModalOpen(false);
    setError("");
    setFieldErrors({});
    setCandidates([]);
    setConfirmDuplicate(false);
    window.setTimeout(() => lastTriggerRef.current?.focus(), 0);
  }
  function validate() {
    const next: Record<string, string> = {};
    if (!form.fullName.trim()) next.fullName = "Họ tên là bắt buộc.";
    if (form.birthDate && form.birthYear) { next.birthDate = "Chỉ nhập ngày sinh hoặc năm sinh."; next.birthYear = "Chỉ nhập ngày sinh hoặc năm sinh."; }
    if (form.birthDate && form.birthDate > clinicTodayIso()) next.birthDate = "Ngày sinh không được ở tương lai.";
    if (form.birthYear && (!/^\d{4}$/.test(form.birthYear) || Number(form.birthYear) < 1900 || Number(form.birthYear) > Number(clinicTodayIso().slice(0, 4)))) next.birthYear = "Năm sinh không hợp lệ.";
    setFieldErrors(next);
    const firstError = Object.keys(next)[0] as keyof FormState | undefined;
    if (firstError) window.setTimeout(() => fieldRefs.current[firstError]?.focus(), 0);
    return Object.keys(next).length === 0;
  }
  function payload() { return { fullName: form.fullName, gender: form.gender, birthDate: form.birthDate || null, birthYear: form.birthYear || null, phoneRaw: form.phoneRaw || null, address: form.address || null, notes: form.notes || null, ...(confirmDuplicate ? { confirmDuplicate: true } : {}) }; }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validate()) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(editing ? `/api/clinical/patients/${editing.id}` : "/api/clinical/patients", { method: editing ? "PATCH" : "POST", headers: { "content-type": "application/json", ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}) }, body: JSON.stringify(payload()) });
      const body = await response.json() as ErrorBody;
      if (!response.ok) {
        if (body.error?.code === "DUPLICATE_CANDIDATES" || (body.error?.code === "CONFLICT" && body.error.candidates?.length)) { setCandidates(body.error.candidates ?? []); setConfirmDuplicate(false); setError(body.error.message ?? "Thông tin hồ sơ có xung đột."); }
        else if (body.error?.code === "VALIDATION_ERROR") setError(body.error.message ?? "Dữ liệu chưa hợp lệ.");
        else setError(body.error?.message ?? "Không thể lưu hồ sơ bệnh nhân.");
      } else { setModalOpen(false); setCandidates([]); setConfirmDuplicate(false); await load(page, submittedSearch); }
    } catch { setError("Không thể kết nối để lưu hồ sơ bệnh nhân."); }
    finally { setSaving(false); }
  }
  function reorderColumn(target: PatientColumnKey) { if (!draggedColumn || draggedColumn === target) return; const next = reorderPatientColumns(columns, draggedColumn, target); window.localStorage.setItem(columnStorageKey, JSON.stringify(next)); window.dispatchEvent(new Event("thclinic-patient-columns-change")); setDraggedColumn(null); }
  function startColumnDrag(event: DragEvent<HTMLTableCellElement>, column: PatientColumnKey) { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", column); setDraggedColumn(column); }
  function startResize(event: PointerEvent<HTMLSpanElement>, column: PatientColumnKey) { event.preventDefault(); event.stopPropagation(); setLiveWidths({ ...widths }); setResizing({ column, startX: event.clientX, startWidth: widths[column] }); }
  function keyboardResize(column: PatientColumnKey, delta: number) { const next = { ...widths, [column]: clampWidth(widths[column] + delta, defaultColumnWidths[column]) }; window.localStorage.setItem(columnWidthStorageKey, JSON.stringify(next)); window.dispatchEvent(new Event("thclinic-patient-widths-change")); }
  function handleModalKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") { closeModal(); return; }
    if (event.key !== "Tab") return;
    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]"));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  function renderPagination() { return <div className="table-pagination" aria-label="Phân trang hồ sơ bệnh nhân"><span>Hiển thị {items.length} / {total} hồ sơ</span><div><button type="button" className="secondary-button compact-button" disabled={page <= 1 || loading} onClick={() => void load(page - 1)}>Trước</button><span className="page-indicator">Trang {page} / {totalPages}</span><button type="button" className="secondary-button compact-button" disabled={page >= totalPages || loading} onClick={() => void load(page + 1)}>Sau</button></div></div>; }
  function renderCell(patient: Patient, column: PatientColumnKey) {
    if (column === "patientCode") return <td className="code-cell">{patient.patientCode}</td>;
    if (column === "fullName") return <td><strong>{patient.fullName}</strong>{patient.address ? <small>{patient.address}</small> : null}</td>;
    if (column === "phoneRaw") return <td>{patient.phoneRaw ?? "—"}</td>;
    if (column === "gender") return <td>{patient.gender}</td>;
    if (column === "birth") return <td>{formatBirth(patient)}</td>;
    if (column === "status") return <td><span className="status-badge is-active">Đang theo dõi</span></td>;
    return <td className="row-actions"><button type="button" className="icon-button" aria-label={`Sửa hồ sơ ${patient.fullName}`} title={`Sửa hồ sơ ${patient.fullName}`} onClick={() => openEdit(patient)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m4 16.5-.7 3.7 3.7-.7L18.5 8a2.1 2.1 0 0 0-3-3L4 16.5Z"/><path d="m14 6 4 4M13 20h7"/></svg></button></td>;
  }
  function updateForm(key: keyof FormState, value: string) { setForm((current) => ({ ...current, [key]: value })); setFieldErrors((current) => ({ ...current, [key]: "" })); setCandidates([]); setConfirmDuplicate(false); }

  return <div className="patient-page">
    {error && !modalOpen ? <p className="inline-error" role="alert">{error}</p> : null}
    <div className="workspace-toolbar patient-toolbar"><div><p className="eyebrow">HỒ SƠ</p><h1>Bệnh nhân</h1></div><button type="button" className="primary-button" onClick={openCreate}>Thêm mới</button></div>
    <section className="patient-table-panel" aria-labelledby="patient-list-title">
      <div className="table-toolbar"><div><h2 id="patient-list-title">Danh sách hồ sơ</h2><p className="muted">Tìm theo mã hồ sơ, tên hoặc số điện thoại để chọn đúng người trước khi khám.</p></div><form className="patient-search" onSubmit={(event) => { event.preventDefault(); setSubmittedSearch(search); void load(1, search); }}><label className="sr-only" htmlFor="patient-search">Tìm bệnh nhân</label><input id="patient-search" value={search} maxLength={200} onChange={(event) => setSearch(event.target.value)} placeholder="Mã hồ sơ, tên hoặc số điện thoại" /><button type="submit" className="search-button">Tìm kiếm</button></form></div>
      {loading ? <div className="table-empty" role="status">Đang tải hồ sơ bệnh nhân…</div> : items.length === 0 ? <div className="table-empty"><strong>{search ? "Không tìm thấy hồ sơ phù hợp" : "Chưa có hồ sơ bệnh nhân"}</strong><span>{search ? "Kiểm tra lại mã, tên hoặc số điện thoại." : "Tạo hồ sơ đầu tiên để bắt đầu tiếp nhận."}</span><button type="button" className="primary-button compact-button" onClick={openCreate}>Thêm hồ sơ mới</button>{renderPagination()}</div> : <div className="table-wrap"><table className="patient-table"><colgroup>{columns.map((column) => <col key={column} style={{ width: widths[column] }} />)}</colgroup><thead><tr>{columns.map((column) => <th key={column} draggable onDragStart={(event) => startColumnDrag(event, column)} onDragEnd={() => setDraggedColumn(null)} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={() => reorderColumn(column)} className={draggedColumn === column ? "is-dragging" : ""} title="Kéo để đổi vị trí cột">{columnLabels[column]}<span className="column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${columnLabels[column]}`} aria-valuemin={96} aria-valuemax={480} aria-valuenow={widths[column]} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); keyboardResize(column, event.key === "ArrowRight" ? 16 : -16); } }} onPointerDown={(event) => startResize(event, column)} /></th>)}</tr></thead><tbody>{items.map((patient) => <tr key={patient.id}>{columns.map((column) => <Fragment key={`${patient.id}-${column}`}>{renderCell(patient, column)}</Fragment>)}</tr>)}</tbody></table><p className="table-hint">Kéo tiêu đề để đổi vị trí; kéo mép phải tiêu đề để chỉnh độ rộng.</p>{renderPagination()}</div>}
    </section>
    {modalOpen ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}><section className="patient-modal" role="dialog" aria-modal="true" aria-labelledby="patient-form-title" tabIndex={-1} onKeyDown={handleModalKeyDown}><div className="panel-heading"><div><p className="eyebrow">{editing ? "CẬP NHẬT" : "THÊM MỚI"}</p><h2 id="patient-form-title">{editing ? "Sửa hồ sơ bệnh nhân" : "Tạo hồ sơ bệnh nhân"}</h2></div><button type="button" className="modal-close" aria-label="Đóng" onClick={closeModal}>×</button></div>{error ? <p className="modal-error" role="alert">{error}</p> : null}{candidates.length > 0 ? <div className="duplicate-warning" role="alert"><strong>{editing ? "Thông tin cập nhật trùng hồ sơ khác" : "Phát hiện hồ sơ có khả năng trùng"}</strong><p>Kiểm tra các hồ sơ dưới đây. Hệ thống không tự merge.</p><ul>{candidates.map((candidate) => <li key={candidate.id}><span>{formatCandidate(candidate)} · {candidate.gender} · {formatBirth(candidate)}</span><a className="text-button" href={`/patients?patientId=${encodeURIComponent(candidate.id)}`} target="_blank" rel="noreferrer">Mở hồ sơ</a></li>)}</ul>{editing ? null : <button type="button" className="secondary-button" disabled={saving} onClick={() => { setConfirmDuplicate(true); setCandidates([]); setError(""); }}>Tôi xác nhận vẫn tạo hồ sơ mới</button>}</div> : null}<form className="patient-form" onSubmit={submit} noValidate><fieldset className="form-group"><legend>Thông tin nhận diện</legend><div className="form-group-grid"><label>Mã hồ sơ<input value={editing?.patientCode ?? "Backend cấp khi lưu"} readOnly aria-readonly="true" /></label><label>Họ tên <span aria-hidden="true">*</span><input ref={(node) => { fieldRefs.current.fullName = node; }} autoFocus value={form.fullName} maxLength={200} aria-invalid={Boolean(fieldErrors.fullName)} aria-describedby={fieldErrors.fullName ? "patient-full-name-error" : undefined} onChange={(event) => updateForm("fullName", event.target.value)} />{fieldErrors.fullName ? <small id="patient-full-name-error" className="field-error">{fieldErrors.fullName}</small> : null}</label><label>Giới tính<select value={form.gender} onChange={(event) => updateForm("gender", event.target.value)}><option>Nam</option><option>Nữ</option><option>Khác</option><option>Chưa xác định</option></select></label><label>Số điện thoại <span className="field-hint">(giữ nguyên giá trị nhập)</span><input value={form.phoneRaw} maxLength={50} onChange={(event) => updateForm("phoneRaw", event.target.value)} placeholder="Ví dụ: +84 912 345 678" /></label><label>Ngày sinh<input ref={(node) => { fieldRefs.current.birthDate = node; }} type="date" value={form.birthDate} aria-invalid={Boolean(fieldErrors.birthDate)} aria-describedby={fieldErrors.birthDate ? "patient-birth-date-error" : undefined} onChange={(event) => { updateForm("birthDate", event.target.value); if (event.target.value) updateForm("birthYear", ""); }} />{fieldErrors.birthDate ? <small id="patient-birth-date-error" className="field-error">{fieldErrors.birthDate}</small> : null}</label><label>Năm sinh<input ref={(node) => { fieldRefs.current.birthYear = node; }} type="number" min="1900" max={Number(clinicTodayIso().slice(0, 4))} value={form.birthYear} aria-invalid={Boolean(fieldErrors.birthYear)} aria-describedby={fieldErrors.birthYear ? "patient-birth-year-error" : undefined} onChange={(event) => { updateForm("birthYear", event.target.value); if (event.target.value) updateForm("birthDate", ""); }} />{fieldErrors.birthYear ? <small id="patient-birth-year-error" className="field-error">{fieldErrors.birthYear}</small> : null}</label></div></fieldset><fieldset className="form-group"><legend>Thông tin bổ sung</legend><div className="form-group-grid"><label className="field-wide">Địa chỉ<textarea rows={2} maxLength={2000} value={form.address} onChange={(event) => updateForm("address", event.target.value)} /></label><label className="field-wide">Ghi chú<textarea rows={3} maxLength={4000} value={form.notes} onChange={(event) => updateForm("notes", event.target.value)} /></label></div></fieldset><div className="form-actions"><button type="submit" disabled={saving}>{saving ? "Đang lưu…" : editing ? "Lưu thay đổi" : confirmDuplicate ? "Xác nhận tạo hồ sơ" : "Tạo hồ sơ"}</button><button type="button" className="secondary-button" onClick={closeModal}>Hủy</button></div></form></section></div> : null}
  </div>;
}
