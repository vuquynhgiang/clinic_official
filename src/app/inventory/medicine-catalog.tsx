"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

type Medicine = { id: string; name: string; unitBase: string; description: string | null; priceVnd: number; reorderThreshold: number; active: boolean };
type FormState = { name: string; unitBase: string; description: string; priceVnd: string; reorderThreshold: string };
const emptyForm: FormState = { name: "", unitBase: "", description: "", priceVnd: "0", reorderThreshold: "0" };

function formatVnd(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }

export function MedicineCatalog({ initialItems }: { initialItems: Medicine[] }) {
  const router = useRouter();
  const [items, setItems] = useState<Medicine[]>(initialItems);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState("all");
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    const params = new URLSearchParams({ active, pageSize: "100" });
    if (search.trim()) params.set("search", search.trim());
    const response = await fetch(`/api/medicines?${params}`);
    if (response.status === 401) { router.push("/login"); return; }
    const body = await response.json() as { items?: Medicine[]; error?: { message?: string } };
    if (!response.ok) setError(body.error?.message ?? "Không thể tải danh mục thuốc.");
    else { setItems(body.items ?? []); setError(""); }
    setLoading(false);
  }

  function edit(item: Medicine) {
    setEditingId(item.id);
    setForm({ name: item.name, unitBase: item.unitBase, description: item.description ?? "", priceVnd: String(item.priceVnd), reorderThreshold: String(item.reorderThreshold) });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function resetForm() { setEditingId(null); setForm(emptyForm); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError("");
    const payload = { name: form.name, unitBase: form.unitBase, description: form.description || null, priceVnd: Number(form.priceVnd), reorderThreshold: Number(form.reorderThreshold) };
    const response = await fetch("/api/medicines", { method: editingId ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(editingId ? { ...payload, id: editingId } : payload) });
    const body = await response.json() as { error?: { message?: string } };
    if (!response.ok) setError(body.error?.message ?? "Không thể lưu thuốc.");
    else { resetForm(); await load(); }
    setSaving(false);
  }

  async function deactivate(item: Medicine) {
    if (!window.confirm(`Ngừng sử dụng thuốc “${item.name}”? Thuốc vẫn giữ trong lịch sử.`)) return;
    const response = await fetch("/api/medicines", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: item.id, active: false }) });
    if (!response.ok) { const body = await response.json() as { error?: { message?: string } }; setError(body.error?.message ?? "Không thể ngừng sử dụng thuốc."); return; }
    await load();
  }

  return <div className="medicine-page">
    <div className="section-heading"><div><p className="eyebrow">THUỐC & KHO</p><h1>Danh mục thuốc</h1><p className="muted">Quản lý thuốc dùng cho nhập kho, kê toa và cảnh báo tồn.</p></div><span className="coming-badge">{items.length} thuốc hiển thị</span></div>
    <section className="medicine-form-panel" aria-labelledby="medicine-form-title"><div className="panel-heading"><div><p className="eyebrow">{editingId ? "CẬP NHẬT" : "THÊM MỚI"}</p><h2 id="medicine-form-title">{editingId ? "Sửa thông tin thuốc" : "Thêm thuốc vào danh mục"}</h2></div>{editingId ? <button type="button" className="text-button" onClick={resetForm}>Hủy chỉnh sửa</button> : null}</div><form className="medicine-form" onSubmit={submit}><label>Tên thuốc<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required maxLength={200} /></label><label>Đơn vị cơ sở<input value={form.unitBase} onChange={(event) => setForm({ ...form, unitBase: event.target.value })} placeholder="Ví dụ: viên, chai" required maxLength={50} /></label><label>Giá bán (VND)<input type="number" min="0" step="1" value={form.priceVnd} onChange={(event) => setForm({ ...form, priceVnd: event.target.value })} required /></label><label>Ngưỡng tồn<input type="number" min="0" step="1" value={form.reorderThreshold} onChange={(event) => setForm({ ...form, reorderThreshold: event.target.value })} required /></label><label className="field-wide">Hoạt chất / mô tả<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={2000} rows={2} /></label><div className="form-actions field-wide"><button type="submit" disabled={saving}>{saving ? "Đang lưu…" : editingId ? "Lưu thay đổi" : "Thêm thuốc"}</button>{!editingId ? <button type="button" className="secondary-button" onClick={resetForm}>Xóa form</button> : null}</div></form></section>
    {error ? <p className="inline-error" role="alert">{error}</p> : null}
    <section className="medicine-table-panel" aria-labelledby="medicine-list-title"><div className="table-toolbar"><div><p className="eyebrow">DANH SÁCH</p><h2 id="medicine-list-title">Thuốc đang quản lý</h2></div><div className="table-filters"><label className="sr-only" htmlFor="medicine-search">Tìm thuốc</label><input id="medicine-search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void load(); }} placeholder="Tìm theo tên thuốc" /><select aria-label="Lọc trạng thái" value={active} onChange={(event) => setActive(event.target.value)}><option value="all">Tất cả</option><option value="active">Đang dùng</option><option value="inactive">Ngừng dùng</option></select><button type="button" className="secondary-button compact-button" onClick={() => void load()}>Tìm kiếm</button></div></div>{loading ? <div className="table-empty">Đang tải danh mục thuốc…</div> : items.length === 0 ? <div className="table-empty"><strong>Chưa có thuốc phù hợp</strong><span>Thử đổi bộ lọc hoặc thêm thuốc mới ở phía trên.</span></div> : <div className="table-wrap"><table><thead><tr><th>Tên thuốc</th><th>Đơn vị</th><th>Giá bán</th><th>Ngưỡng tồn</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><strong>{item.name}</strong>{item.description ? <small>{item.description}</small> : null}</td><td>{item.unitBase}</td><td>{formatVnd(item.priceVnd)} ₫</td><td>{item.reorderThreshold}</td><td><span className={`status-badge ${item.active ? "is-active" : "is-inactive"}`}>{item.active ? "Đang dùng" : "Ngừng dùng"}</span></td><td className="row-actions"><button type="button" className="text-button" onClick={() => edit(item)}>Sửa</button>{item.active ? <button type="button" className="text-button danger-button" onClick={() => void deactivate(item)}>Ngừng dùng</button> : null}</td></tr>)}</tbody></table></div>}</section>
  </div>;
}
