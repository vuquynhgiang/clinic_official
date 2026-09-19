"use client";

import { FormEvent, Fragment, useSyncExternalStore, useState } from "react";
import { useRouter } from "next/navigation";
import { calculateDefaultSalePrice } from "@/server/medicine/domain/medicine-command";
import { defaultMedicineColumns, parseMedicineColumnOrder, reorderMedicineColumns, type MedicineColumnKey } from "./medicine-table-columns";

type Medicine = { id: string; barcode: string | null; name: string; unitBase: "Hộp" | "Cái" | "Vỉ"; description: string | null; priceVnd: number; purchasePriceVnd: number; conversionUnit: number; reorderThreshold: number; active: boolean };
type FormState = { barcode: string; name: string; unitBase: Medicine["unitBase"]; description: string; priceVnd: string; purchasePriceVnd: string; conversionUnit: string; reorderThreshold: string };
const columnLabels: Record<MedicineColumnKey, string> = { name: "Tên thuốc", unit: "Đơn vị", conversion: "Đơn vị quy đổi", purchase: "Giá mua", sale: "Giá bán", reorder: "Ngưỡng tồn", status: "Trạng thái", actions: "Thao tác" };
const columnStorageKey = "thclinic.medicine-catalog.columns";
const emptyForm: FormState = { barcode: "", name: "", unitBase: "Hộp", description: "", priceVnd: "0", purchasePriceVnd: "0", conversionUnit: "1", reorderThreshold: "0" };

function formatVnd(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function readColumns() { if (typeof window === "undefined") return defaultMedicineColumns; return parseMedicineColumnOrder(window.localStorage.getItem(columnStorageKey)); }
function subscribeColumns(callback: () => void) { window.addEventListener("thclinic-columns-change", callback); return () => window.removeEventListener("thclinic-columns-change", callback); }

export function MedicineCatalog({ initialItems }: { initialItems: Medicine[] }) {
  const router = useRouter();
  const columns = useSyncExternalStore(subscribeColumns, readColumns, () => defaultMedicineColumns);
  const [items, setItems] = useState<Medicine[]>(initialItems);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState("all");
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saleTouched, setSaleTouched] = useState(false);
  const [draggedColumn, setDraggedColumn] = useState<MedicineColumnKey | null>(null);

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ active, pageSize: "100" });
      if (search.trim()) params.set("search", search.trim());
      const response = await fetch(`/api/medicines?${params}`);
      if (response.status === 401) { setLoading(false); router.push("/login"); return; }
      const body = await response.json() as { items?: Medicine[]; error?: { message?: string } };
      if (!response.ok) setError(body.error?.message ?? "Không thể tải danh mục thuốc.");
      else { setItems(body.items ?? []); setError(""); }
    } catch { setError("Không thể kết nối để tải danh mục thuốc."); }
    finally { setLoading(false); }
  }

  function openCreate() { setEditingId(null); setForm(emptyForm); setSaleTouched(false); setError(""); setModalOpen(true); }
  function edit(item: Medicine) { setEditingId(item.id); setForm({ barcode: item.barcode ?? "", name: item.name, unitBase: item.unitBase, description: item.description ?? "", priceVnd: String(item.priceVnd), purchasePriceVnd: String(item.purchasePriceVnd), conversionUnit: String(item.conversionUnit), reorderThreshold: String(item.reorderThreshold) }); setSaleTouched(true); setError(""); setModalOpen(true); }
  function resetForm() { setEditingId(null); setForm(emptyForm); setSaleTouched(false); setModalOpen(false); }
  function updatePurchasePrice(value: string) { setForm((current) => ({ ...current, purchasePriceVnd: value, priceVnd: saleTouched ? current.priceVnd : String(calculateDefaultSalePrice(Number(value) || 0)) })); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError("");
    const payload = { barcode: form.barcode || null, name: form.name, unitBase: form.unitBase, description: form.description || null, priceVnd: Number(form.priceVnd), purchasePriceVnd: Number(form.purchasePriceVnd), conversionUnit: Number(form.conversionUnit), reorderThreshold: Number(form.reorderThreshold) };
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

  function renderCell(item: Medicine, column: MedicineColumnKey) {
    if (column === "name") return <td><strong>{item.name}</strong>{item.description ? <small>{item.description}</small> : null}</td>;
    if (column === "unit") return <td>{item.unitBase}</td>;
    if (column === "conversion") return <td>1 {item.unitBase} = {item.conversionUnit} cái</td>;
    if (column === "purchase") return <td>{formatVnd(item.purchasePriceVnd)} ₫</td>;
    if (column === "sale") return <td>{formatVnd(item.priceVnd)} ₫</td>;
    if (column === "reorder") return <td>{item.reorderThreshold}</td>;
    if (column === "status") return <td><span className={`status-badge ${item.active ? "is-active" : "is-inactive"}`}>{item.active ? "Đang dùng" : "Ngừng dùng"}</span></td>;
    return <td className="row-actions"><button type="button" className="text-button" onClick={() => edit(item)}>Sửa</button>{item.active ? <button type="button" className="text-button danger-button" onClick={() => void deactivate(item)}>Ngừng dùng</button> : null}</td>;
  }

  return <div className="medicine-page">
    <div className="section-heading"><div><p className="eyebrow">THUỐC & KHO</p><h1>Danh mục thuốc</h1><p className="muted">Quản lý thuốc dùng cho nhập kho, kê toa và cảnh báo tồn.</p></div><div className="heading-actions"><span className="coming-badge">{items.length} thuốc hiển thị</span><button type="button" className="primary-button" onClick={openCreate}>Thêm mới</button></div></div>
    {error ? <p className="inline-error" role="alert">{error}</p> : null}
    {modalOpen ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) resetForm(); }}><section className="medicine-modal" role="dialog" aria-modal="true" aria-labelledby="medicine-form-title" tabIndex={-1} onKeyDown={(event) => { if (event.key === "Escape") resetForm(); }}><div className="panel-heading"><div><p className="eyebrow">{editingId ? "CẬP NHẬT" : "THÊM MỚI"}</p><h2 id="medicine-form-title">{editingId ? "Sửa thông tin thuốc" : "Thêm thuốc vào danh mục"}</h2></div><button type="button" className="modal-close" aria-label="Đóng" onClick={resetForm}>×</button></div><form className="medicine-form" onSubmit={submit}><fieldset className="form-group"><legend>Thông tin chung</legend><div className="form-group-grid"><label>Mã thuốc<input value={form.barcode} onChange={(event) => setForm({ ...form, barcode: event.target.value })} maxLength={100} placeholder="Quét barcode hoặc nhập tay" /></label><label>Tên thuốc<input autoFocus value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required maxLength={200} /></label><label className="field-wide">Hoạt chất / Mô tả<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={2000} rows={2} /></label><label>Đơn vị cơ sở<select value={form.unitBase} onChange={(event) => setForm({ ...form, unitBase: event.target.value as Medicine["unitBase"], conversionUnit: event.target.value === "Cái" ? "1" : form.conversionUnit })}><option>Hộp</option><option>Cái</option><option>Vỉ</option></select></label><label>Đơn vị quy đổi<input type="number" min="1" step="1" value={form.conversionUnit} disabled={form.unitBase === "Cái"} onChange={(event) => setForm({ ...form, conversionUnit: event.target.value })} /></label></div></fieldset><fieldset className="form-group"><legend>Thông tin giá</legend><div className="form-group-grid"><label>Giá mua (VND)<input type="number" min="0" step="1000" value={form.purchasePriceVnd} onChange={(event) => updatePurchasePrice(event.target.value)} required /></label><label>Giá bán (VND)<input type="number" min="0" step="1" value={form.priceVnd} onChange={(event) => { setSaleTouched(true); setForm({ ...form, priceVnd: event.target.value }); }} required /></label></div></fieldset><fieldset className="form-group"><legend>Thông tin kho</legend><div className="form-group-grid"><label>Ngưỡng tồn<input type="number" min="0" step="1" value={form.reorderThreshold} onChange={(event) => setForm({ ...form, reorderThreshold: event.target.value })} required /></label></div></fieldset><div className="form-actions"><button type="submit" disabled={saving}>{saving ? "Đang lưu…" : editingId ? "Lưu thay đổi" : "Thêm thuốc"}</button><button type="button" className="secondary-button" onClick={resetForm}>Hủy</button></div></form></section></div> : null}
    <section className="medicine-table-panel" aria-labelledby="medicine-list-title"><div className="table-toolbar"><div><p className="eyebrow">DANH SÁCH</p><h2 id="medicine-list-title">Thuốc đang quản lý</h2></div><div className="table-filters"><label className="sr-only" htmlFor="medicine-search">Tìm thuốc</label><input id="medicine-search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void load(); }} placeholder="Tìm theo tên thuốc" /><select aria-label="Lọc trạng thái" value={active} onChange={(event) => setActive(event.target.value)}><option value="all">Tất cả</option><option value="active">Đang dùng</option><option value="inactive">Ngừng dùng</option></select><button type="button" className="secondary-button compact-button" onClick={() => void load()}>Tìm kiếm</button></div></div>{loading ? <div className="table-empty">Đang tải danh mục thuốc…</div> : items.length === 0 ? <div className="table-empty"><strong>Chưa có thuốc phù hợp</strong><span>Thử đổi bộ lọc hoặc thêm thuốc mới.</span></div> : <div className="table-wrap"><table><thead><tr>{columns.map((column) => <th key={column} draggable onDragStart={() => setDraggedColumn(column)} onDragOver={(event) => event.preventDefault()} onDrop={() => reorderColumn(column)} className={draggedColumn === column ? "is-dragging" : ""}>{columnLabels[column]}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id}>{columns.map((column) => <Fragment key={column}>{renderCell(item, column)}</Fragment>)}</tr>)}</tbody></table><p className="table-hint">Kéo thả tiêu đề cột để đổi vị trí.</p></div>}</section>
  </div>;
}
