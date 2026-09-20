"use client";

import { FormEvent, Fragment, useEffect, useRef, useSyncExternalStore, useState, type DragEvent, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { calculateDefaultSalePrice } from "@/server/medicine/domain/medicine-command";
import { defaultMedicineColumns, parseMedicineColumnOrder, reorderMedicineColumns, type MedicineColumnKey } from "./medicine-table-columns";

type Medicine = { id: string; barcode: string | null; name: string; medicineType: "Thuốc uống" | "Thuốc tiêm" | "Dụng cụ y tế"; unitBase: "Hộp" | "Cái" | "Vỉ"; description: string | null; priceVnd: number; purchasePriceVnd: number; conversionUnit: number; reorderThreshold: number; active: boolean };
type MedicineSpecification = { id: string; medicineId: string; barcode: string | null; unitBase: Medicine["unitBase"]; conversionUnit: number; effectiveFrom: string; effectiveTo: string | null };
type FormState = { barcode: string; name: string; medicineType: Medicine["medicineType"]; unitBase: Medicine["unitBase"]; description: string; priceVnd: string; purchasePriceVnd: string; conversionUnit: string; reorderThreshold: string };
const columnLabels: Record<MedicineColumnKey, string> = { barcode: "Mã thuốc", name: "Tên thuốc", type: "Loại", unit: "Đơn vị", conversion: "Đơn vị quy đổi", purchase: "Giá mua", sale: "Giá bán", reorder: "Ngưỡng tồn", status: "Trạng thái", actions: "Thao tác" };
const columnStorageKey = "thclinic.medicine-catalog.columns";
const columnWidthStorageKey = "thclinic.medicine-catalog.column-widths";
const defaultColumnWidths: Record<MedicineColumnKey, number> = { barcode: 150, name: 180, type: 130, unit: 100, conversion: 150, purchase: 120, sale: 120, reorder: 110, status: 120, actions: 120 };
const emptyForm: FormState = { barcode: "", name: "", medicineType: "Thuốc uống", unitBase: "Hộp", description: "", priceVnd: "0", purchasePriceVnd: "0", conversionUnit: "1", reorderThreshold: "0" };
let columnsSnapshot = defaultMedicineColumns;
let columnsSnapshotRaw: string | null = null;
let columnWidthsSnapshot = defaultColumnWidths;
let columnWidthsSnapshotRaw: string | null = null;

function formatVnd(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function clampColumnWidth(value: unknown, fallback: number) { return typeof value === "number" && Number.isFinite(value) ? Math.max(96, Math.min(480, value)) : fallback; }
function readColumns() { if (typeof window === "undefined") return defaultMedicineColumns; const raw = window.localStorage.getItem(columnStorageKey); if (raw === columnsSnapshotRaw) return columnsSnapshot; columnsSnapshotRaw = raw; columnsSnapshot = parseMedicineColumnOrder(raw); return columnsSnapshot; }
function subscribeColumns(callback: () => void) { window.addEventListener("thclinic-columns-change", callback); return () => window.removeEventListener("thclinic-columns-change", callback); }
function readColumnWidths(): Record<MedicineColumnKey, number> { if (typeof window === "undefined") return defaultColumnWidths; const raw = window.localStorage.getItem(columnWidthStorageKey); if (raw === columnWidthsSnapshotRaw) return columnWidthsSnapshot; columnWidthsSnapshotRaw = raw; try { const parsed = JSON.parse(raw ?? "null") as Partial<Record<MedicineColumnKey, number>> | null; columnWidthsSnapshot = Object.fromEntries(Object.keys(defaultColumnWidths).map((key) => [key, clampColumnWidth(parsed?.[key as MedicineColumnKey], defaultColumnWidths[key as MedicineColumnKey])])) as Record<MedicineColumnKey, number>; } catch { columnWidthsSnapshot = defaultColumnWidths; } return columnWidthsSnapshot; }
function subscribeColumnWidths(callback: () => void) { window.addEventListener("thclinic-column-widths-change", callback); return () => window.removeEventListener("thclinic-column-widths-change", callback); }

export function MedicineCatalog({ initialItems, initialTotal, initialTotalPages }: { initialItems: Medicine[]; initialTotal: number; initialTotalPages: number }) {
  const router = useRouter();
  const columns = useSyncExternalStore(subscribeColumns, readColumns, () => defaultMedicineColumns);
  const savedColumnWidths = useSyncExternalStore(subscribeColumnWidths, readColumnWidths, () => defaultColumnWidths);
  const [items, setItems] = useState<Medicine[]>(initialItems);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [specifications, setSpecifications] = useState<MedicineSpecification[]>([]);
  const [saleTouched, setSaleTouched] = useState(false);
  const [draggedColumn, setDraggedColumn] = useState<MedicineColumnKey | null>(null);
  const [liveColumnWidths, setLiveColumnWidths] = useState<Record<MedicineColumnKey, number> | null>(null);
  const [resizingColumn, setResizingColumn] = useState<{ column: MedicineColumnKey; startX: number; startWidth: number } | null>(null);
  const latestRequestRef = useRef(0);
  const latestSpecificationRequestRef = useRef(0);
  const columnWidths = liveColumnWidths ?? savedColumnWidths;
  const columnWidthsRef = useRef(columnWidths);
  useEffect(() => { columnWidthsRef.current = columnWidths; }, [columnWidths]);
  useEffect(() => {
    if (!resizingColumn) return;
    const resize = resizingColumn;
    function move(event: globalThis.PointerEvent) { const nextWidth = Math.max(96, Math.min(480, resize.startWidth + event.clientX - resize.startX)); const nextWidths = { ...columnWidthsRef.current, [resize.column]: nextWidth }; columnWidthsRef.current = nextWidths; setLiveColumnWidths(nextWidths); }
    function stop() { window.localStorage.setItem(columnWidthStorageKey, JSON.stringify(columnWidthsRef.current)); window.dispatchEvent(new Event("thclinic-column-widths-change")); setLiveColumnWidths(null); setResizingColumn(null); }
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); window.addEventListener("pointercancel", stop); window.addEventListener("blur", stop);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); window.removeEventListener("blur", stop); };
  }, [resizingColumn]);

  async function load(targetPage = page) {
    const requestId = ++latestRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ active, page: String(targetPage), pageSize: "10" });
      if (search.trim()) params.set("search", search.trim());
      const response = await fetch(`/api/medicines?${params}`);
      if (requestId !== latestRequestRef.current) return;
      if (response.status === 401) { router.push("/login"); return; }
      const body = await response.json() as { items?: Medicine[]; page?: number; total?: number; totalPages?: number; error?: { message?: string } };
      if (!response.ok) setError(body.error?.message ?? "Không thể tải danh mục thuốc.");
      else {
        const resolvedTotalPages = Math.max(1, body.totalPages ?? 1);
        if (targetPage > resolvedTotalPages) { await load(resolvedTotalPages); return; }
        setItems(body.items ?? []); setPage(Math.min(body.page ?? targetPage, resolvedTotalPages)); setTotal(body.total ?? 0); setTotalPages(resolvedTotalPages); setError("");
      }
    } catch { setError("Không thể kết nối để tải danh mục thuốc."); }
    finally { if (requestId === latestRequestRef.current) setLoading(false); }
  }

  function openCreate() { setEditingId(null); setSpecifications([]); setForm(emptyForm); setSaleTouched(false); setError(""); setModalOpen(true); }
  async function loadSpecifications(id: string) { const requestId = ++latestSpecificationRequestRef.current; try { const response = await fetch(`/api/medicines/specifications?medicineId=${encodeURIComponent(id)}`); const body = await response.json() as { items?: MedicineSpecification[] }; if (requestId === latestSpecificationRequestRef.current && response.ok) setSpecifications(body.items ?? []); } catch { if (requestId === latestSpecificationRequestRef.current) setSpecifications([]); } }
  function edit(item: Medicine) { setEditingId(item.id); void loadSpecifications(item.id); setForm({ barcode: item.barcode ?? "", name: item.name, medicineType: item.medicineType, unitBase: item.unitBase, description: item.description ?? "", priceVnd: String(item.priceVnd), purchasePriceVnd: String(item.purchasePriceVnd), conversionUnit: String(item.conversionUnit), reorderThreshold: String(item.reorderThreshold) }); setSaleTouched(true); setError(""); setModalOpen(true); }
  function resetForm() { setEditingId(null); setForm(emptyForm); setSaleTouched(false); setModalOpen(false); }
  function updatePurchasePrice(value: string) { setForm((current) => ({ ...current, purchasePriceVnd: value, priceVnd: saleTouched ? current.priceVnd : String(calculateDefaultSalePrice(Number(value) || 0)) })); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError("");
    const payload = { barcode: form.barcode || null, name: form.name, medicineType: form.medicineType, unitBase: form.unitBase, description: form.description || null, priceVnd: Number(form.priceVnd), purchasePriceVnd: Number(form.purchasePriceVnd), conversionUnit: Number(form.conversionUnit), reorderThreshold: Number(form.reorderThreshold) };
    try {
      const response = await fetch("/api/medicines", { method: editingId ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(editingId ? { ...payload, id: editingId } : payload) });
      const body = await response.json() as { error?: { message?: string } };
      if (!response.ok) setError(body.error?.message ?? "Không thể lưu thuốc.");
      else { resetForm(); await load(); }
    } catch { setError("Không thể kết nối để lưu thuốc."); }
    finally { setSaving(false); }
  }

  async function deactivate(item: Medicine) {
    if (!window.confirm(`Ngừng sử dụng thuốc “${item.name}”? Thuốc vẫn giữ trong lịch sử.`)) return;
    try {
      const response = await fetch("/api/medicines", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: item.id, active: false }) });
      if (!response.ok) { const body = await response.json() as { error?: { message?: string } }; setError(body.error?.message ?? "Không thể ngừng sử dụng thuốc."); return; }
      await load();
    } catch { setError("Không thể kết nối để ngừng sử dụng thuốc."); }
  }

  function reorderColumn(target: MedicineColumnKey) {
    if (!draggedColumn || draggedColumn === target) return;
    const next = reorderMedicineColumns(columns, draggedColumn, target);
    try { window.localStorage.setItem(columnStorageKey, JSON.stringify(next)); window.dispatchEvent(new Event("thclinic-columns-change")); setDraggedColumn(null); }
    catch { setError("Không thể lưu thứ tự cột trên trình duyệt này."); }
  }

  function startColumnDrag(event: DragEvent<HTMLTableCellElement>, column: MedicineColumnKey) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", column);
    setDraggedColumn(column);
  }

  function startColumnResize(event: PointerEvent<HTMLSpanElement>, column: MedicineColumnKey) {
    event.preventDefault(); event.stopPropagation();
    setLiveColumnWidths({ ...columnWidths });
    setResizingColumn({ column, startX: event.clientX, startWidth: columnWidths[column] });
  }

  function adjustColumnWidth(column: MedicineColumnKey, delta: number) {
    const nextWidths = { ...columnWidths, [column]: clampColumnWidth(columnWidths[column] + delta, defaultColumnWidths[column]) };
    window.localStorage.setItem(columnWidthStorageKey, JSON.stringify(nextWidths));
    window.dispatchEvent(new Event("thclinic-column-widths-change"));
  }

  function renderPagination() { return <div className="table-pagination" aria-label="Phân trang danh sách thuốc"><span>Hiển thị {items.length} / {total} thuốc</span><div><button type="button" className="secondary-button compact-button" onClick={() => void load(page - 1)} disabled={page <= 1 || loading}>Trước</button><span className="page-indicator">Trang {page} / {totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void load(page + 1)} disabled={page >= totalPages || loading}>Sau</button></div></div>; }

  function renderCell(item: Medicine, column: MedicineColumnKey) {
    if (column === "barcode") return <td>{item.barcode ?? "—"}</td>;
    if (column === "name") return <td><strong>{item.name}</strong>{item.description ? <small>{item.description}</small> : null}</td>;
    if (column === "type") return <td>{item.medicineType}</td>;
    if (column === "unit") return <td>{item.unitBase}</td>;
    if (column === "conversion") return <td>1 {item.unitBase} = {item.conversionUnit} cái</td>;
    if (column === "purchase") return <td>{formatVnd(item.purchasePriceVnd)} ₫</td>;
    if (column === "sale") return <td>{formatVnd(item.priceVnd)} ₫</td>;
    if (column === "reorder") return <td>{item.reorderThreshold}</td>;
    if (column === "status") return <td><span className={`status-badge ${item.active ? "is-active" : "is-inactive"}`}>{item.active ? "Đang dùng" : "Ngừng dùng"}</span></td>;
    return <td className="row-actions"><button type="button" className="icon-button" aria-label={`Sửa ${item.name}`} title={`Sửa ${item.name}`} onClick={() => edit(item)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m4 16.5-.7 3.7 3.7-.7L18.5 8a2.1 2.1 0 0 0-3-3L4 16.5Z"/><path d="m14 6 4 4M13 20h7"/></svg></button>{item.active ? <button type="button" className="icon-button danger-button" aria-label={`Ngừng dùng ${item.name}`} title={`Ngừng dùng ${item.name}`} onClick={() => void deactivate(item)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v8M6.7 6.7a7.5 7.5 0 1 0 10.6 0"/></svg></button> : null}</td>;
  }

  return <div className="medicine-page">
    {error && !modalOpen ? <p className="inline-error" role="alert">{error}</p> : null}
    {modalOpen ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) resetForm(); }}><section className="medicine-modal" role="dialog" aria-modal="true" aria-labelledby="medicine-form-title" tabIndex={-1} onKeyDown={(event) => { if (event.key === "Escape") resetForm(); }}><div className="panel-heading"><div><p className="eyebrow">{editingId ? "CẬP NHẬT" : "THÊM MỚI"}</p><h2 id="medicine-form-title">{editingId ? "Sửa thông tin thuốc" : "Thêm thuốc vào danh mục"}</h2></div><button type="button" className="modal-close" aria-label="Đóng" onClick={resetForm}>×</button></div>{error ? <p className="modal-error" role="alert">{error}</p> : null}<form className="medicine-form" onSubmit={submit}><fieldset className="form-group"><legend>Thông tin chung</legend><div className="form-group-grid"><label>Mã thuốc<input value={form.barcode} onChange={(event) => setForm({ ...form, barcode: event.target.value })} maxLength={100} placeholder="Quét barcode hoặc nhập tay" /></label><label>Tên thuốc<input autoFocus value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required maxLength={200} /></label><label>Loại<select value={form.medicineType} onChange={(event) => setForm({ ...form, medicineType: event.target.value as Medicine["medicineType"] })}><option>Thuốc uống</option><option>Thuốc tiêm</option><option>Dụng cụ y tế</option></select></label><label className="field-wide">Hoạt chất / Mô tả<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={2000} rows={2} /></label><label>Đơn vị cơ sở<select value={form.unitBase} onChange={(event) => setForm({ ...form, unitBase: event.target.value as Medicine["unitBase"], conversionUnit: event.target.value === "Cái" ? "1" : form.conversionUnit })}><option>Hộp</option><option>Cái</option><option>Vỉ</option></select></label><label>Đơn vị quy đổi<input type="number" min="1" step="1" value={form.conversionUnit} disabled={form.unitBase === "Cái"} onChange={(event) => setForm({ ...form, conversionUnit: event.target.value })} /></label></div></fieldset><fieldset className="form-group"><legend>Thông tin giá</legend><div className="form-group-grid"><label>Giá mua (VND)<input type="number" min="0" step="1000" value={form.purchasePriceVnd} onChange={(event) => updatePurchasePrice(event.target.value)} required /></label><label>Giá bán (VND)<input type="number" min="0" step="1" value={form.priceVnd} onChange={(event) => { setSaleTouched(true); setForm({ ...form, priceVnd: event.target.value }); }} required /></label></div></fieldset><fieldset className="form-group"><legend>Thông tin kho</legend><div className="form-group-grid"><label>Ngưỡng tồn<input type="number" min="0" step="1" value={form.reorderThreshold} onChange={(event) => setForm({ ...form, reorderThreshold: event.target.value })} required /></label></div></fieldset>{editingId && specifications.length > 0 ? <fieldset className="form-group"><legend>Lịch sử quy cách</legend><div className="specification-history">{specifications.map((specification) => <div key={specification.id} className="specification-row"><span>{specification.barcode ?? "Không có barcode"}</span><span>{specification.unitBase} × {specification.conversionUnit}</span><span>{new Date(specification.effectiveFrom).toLocaleDateString("vi-VN")} – {specification.effectiveTo ? new Date(specification.effectiveTo).toLocaleDateString("vi-VN") : "Đang hiệu lực"}</span></div>)}</div></fieldset> : null}<div className="form-actions"><button type="submit" disabled={saving}>{saving ? "Đang lưu…" : editingId ? "Lưu thay đổi" : "Thêm thuốc"}</button><button type="button" className="secondary-button" onClick={resetForm}>Hủy</button></div></form></section></div> : null}
    <div className="medicine-page-actions"><span className="coming-badge">{total} thuốc đang quản lý</span><button type="button" className="primary-button" onClick={openCreate}>Thêm mới</button></div>
    <section className="medicine-table-panel" aria-labelledby="medicine-list-title"><div className="table-toolbar"><div><p className="eyebrow">DANH SÁCH</p><h2 id="medicine-list-title">Thuốc đang quản lý</h2></div><div className="table-filters"><label className="sr-only" htmlFor="medicine-search">Tìm thuốc</label><input id="medicine-search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void load(1); }} placeholder="Tìm theo tên thuốc" /><select aria-label="Lọc trạng thái" value={active} onChange={(event) => setActive(event.target.value)}><option value="all">Tất cả</option><option value="active">Đang dùng</option><option value="inactive">Ngừng dùng</option></select><button type="button" className="search-button" onClick={() => void load(1)}>Tìm kiếm</button></div></div>{loading ? <div className="table-empty">Đang tải danh mục thuốc…</div> : items.length === 0 ? <div className="table-empty"><strong>Chưa có thuốc phù hợp</strong><span>Thử đổi bộ lọc hoặc thêm thuốc mới.</span>{renderPagination()}</div> : <div className="table-wrap"><table><colgroup>{columns.map((column) => <col key={column} style={{ width: columnWidths[column] }} />)}</colgroup><thead><tr>{columns.map((column) => <th key={column} draggable onDragStart={(event) => startColumnDrag(event, column)} onDragEnd={() => setDraggedColumn(null)} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={() => reorderColumn(column)} className={draggedColumn === column ? "is-dragging" : ""} title="Kéo để đổi vị trí cột">{columnLabels[column]}<span className="column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${columnLabels[column]}`} aria-valuemin={96} aria-valuemax={480} aria-valuenow={columnWidths[column]} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); adjustColumnWidth(column, event.key === "ArrowRight" ? 16 : -16); } }} onPointerDown={(event) => startColumnResize(event, column)} /></th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id}>{columns.map((column) => <Fragment key={column}>{renderCell(item, column)}</Fragment>)}</tr>)}</tbody></table><p className="table-hint">Kéo tiêu đề để đổi vị trí; kéo mép phải tiêu đề để chỉnh độ rộng.</p>{renderPagination()}</div>}</section>
  </div>;
}
