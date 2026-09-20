"use client";

import { Fragment, useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from "react";

type LocationOption = { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
type CountRow = { scope: "location"; id: string; medicineId: string; lotId: string; locationId: string; qtyOnHand: number; updatedAt: string; medicine: { id: string; name: string; unitBase: "Hộp" | "Cái" | "Vỉ"; active: boolean }; lot: { id: string; lotNumber: string; expiredDate: string | null }; location: LocationOption; status: { medicineActive: boolean; locationActive: boolean } };
type Selection = { row: CountRow; actualQty: string };
type PreviewItem = { locationId: string; medicineId: string; lotId: string; systemQty: number; actualQty: number; delta: number; needsAdjustment: boolean };
type PreviewResult = { action: "PREVIEW"; reason: string; items: PreviewItem[] };
const countColumns = ["select", "medicine", "lot", "expiry", "location", "system", "actual", "delta"];
const countLabels: Record<string, string> = { select: "Chọn", medicine: "Thuốc", lot: "Số lô", expiry: "Hạn dùng", location: "Vị trí", system: "Tồn hệ thống", actual: "Số thực tế", delta: "Chênh lệch" };
const countDefaultWidths: Record<string, number> = { select: 76, medicine: 240, lot: 150, expiry: 130, location: 180, system: 140, actual: 150, delta: 140 };

function keyOf(row: Pick<CountRow, "locationId" | "medicineId" | "lotId">) { return `${row.locationId}:${row.medicineId}:${row.lotId}`; }
function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function formatDate(value: string | null) { return value ? new Date(value).toLocaleDateString("vi-VN") : "—"; }
function signed(value: number) { return `${value > 0 ? "+" : ""}${formatNumber(value)}`; }
function readPreference<T>(key: string, fallback: T): T { if (typeof window === "undefined") return fallback; try { const value = window.localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; } }
function writePreference(key: string, value: unknown) { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Không làm mất thao tác khi trình duyệt chặn storage. */ } }
function clampWidth(value: number, fallback: number) { return Math.max(96, Math.min(480, Number.isFinite(value) ? value : fallback)); }

function useTablePreferences() {
  const [order, setOrder] = useState(countColumns);
  const [widths, setWidths] = useState(countDefaultWidths);
  const [dragged, setDragged] = useState<string | null>(null);
  const widthsRef = useRef(widths);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedOrder = readPreference<unknown>("thclinic.inventory-count.order", null);
      if (Array.isArray(savedOrder) && savedOrder.length === countColumns.length && new Set(savedOrder).size === countColumns.length && savedOrder.every((column) => countColumns.includes(String(column)))) setOrder(savedOrder.map(String));
      const savedWidths = readPreference<Partial<Record<string, number>> | null>("thclinic.inventory-count.widths", {});
      const nextWidths = Object.fromEntries(
        countColumns.map((column) => [column, clampWidth(Number(savedWidths?.[column]), countDefaultWidths[column])]),
      );
      setWidths(nextWidths);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => { widthsRef.current = widths; }, [widths]);
  function reorder(target: string) { if (!dragged || dragged === target) return; const next = [...order]; const from = next.indexOf(dragged); const to = next.indexOf(target); next.splice(from, 1); next.splice(to, 0, dragged); setOrder(next); writePreference("thclinic.inventory-count.order", next); setDragged(null); }
  function resize(event: ReactPointerEvent<HTMLSpanElement>, column: string) { event.preventDefault(); event.stopPropagation(); const startX = event.clientX; const startWidth = widthsRef.current[column]; const move = (moveEvent: globalThis.PointerEvent) => { const next = { ...widthsRef.current, [column]: clampWidth(startWidth + moveEvent.clientX - startX, countDefaultWidths[column]) }; widthsRef.current = next; setWidths(next); }; const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); writePreference("thclinic.inventory-count.widths", widthsRef.current); }; window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); }
  return { order, widths, dragged, setDragged, reorder, resize };
}

function ColumnHeader({ column, preferences }: { column: string; preferences: ReturnType<typeof useTablePreferences> }) {
  return <th draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; preferences.setDragged(column); }} onDragEnd={() => preferences.setDragged(null)} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={() => preferences.reorder(column)} className={preferences.dragged === column ? "is-dragging" : ""} title="Kéo để đổi vị trí cột">{countLabels[column]}<span className="column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${countLabels[column]}`} onPointerDown={(event) => preferences.resize(event, column)} /></th>;
}

export function CountManagement({ initialItems, initialTotal, initialTotalPages, locations }: { initialItems: CountRow[]; initialTotal: number; initialTotalPages: number; locations: LocationOption[] }) {
  const [items, setItems] = useState(initialItems);
  const [locationId, setLocationId] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [selected, setSelected] = useState<Record<string, Selection>>({});
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const loadRequestRef = useRef(0);
  const previewRequestRef = useRef(0);
  const preferences = useTablePreferences();

  function invalidatePreview() {
    previewRequestRef.current += 1;
    setPreview(null); setIdempotencyKey(""); setSuccess("");
  }

  function resetCountSelection() {
    setSelected({});
    invalidatePreview();
  }

  async function load(targetPage: number, targetSearch = search, targetLocationId = locationId) {
    const requestId = ++loadRequestRef.current;
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams({ view: "location", page: String(targetPage), pageSize: "100" });
      if (targetSearch.trim()) params.set("search", targetSearch.trim());
      if (targetLocationId) params.set("locationId", targetLocationId);
      const response = await fetch(`/api/inventory/stock?${params}`);
      const body = await response.json() as { items?: CountRow[]; page?: number; total?: number; totalPages?: number; error?: { message?: string } };
      if (requestId !== loadRequestRef.current) return;
      if (!response.ok) { setError(body.error?.message ?? "Không thể tải dòng tồn kho."); return; }
      setItems(body.items ?? []); setPage(body.page ?? targetPage); setTotal(body.total ?? 0); setTotalPages(Math.max(1, body.totalPages ?? 1));
    } catch { if (requestId === loadRequestRef.current) setError("Không thể kết nối để tải dòng tồn kho."); } finally { if (requestId === loadRequestRef.current) setLoading(false); }
  }

  function updateSelection(row: CountRow, checked: boolean) {
    const key = keyOf(row);
    setSelected((current) => {
      const next = { ...current };
      if (checked) next[key] = { row, actualQty: String(row.qtyOnHand) };
      else delete next[key];
      return next;
    });
    invalidatePreview();
  }

  function updateActual(row: CountRow, actualQty: string) {
    const key = keyOf(row);
    setSelected((current) => ({ ...current, [key]: { row, actualQty } }));
    invalidatePreview();
  }

  function handleReasonChange(event: ChangeEvent<HTMLTextAreaElement>) { setReason(event.target.value); invalidatePreview(); }

  function renderCountCell(row: CountRow, selectedItem: Selection | undefined, previewItem: PreviewItem | undefined, isPreview: boolean, actual: string | number, column: string) {
    if (column === "select") return <td><input type="checkbox" checked={Boolean(selectedItem) || isPreview} disabled={isPreview} onChange={(event) => updateSelection(row, event.target.checked)} aria-label={`Chọn ${row.medicine.name}, lô ${row.lot.lotNumber}`} /></td>;
    if (column === "medicine") return <td><strong>{row.medicine.name}</strong><small>{row.medicine.unitBase}</small></td>;
    if (column === "lot") return <td>{row.lot.lotNumber}</td>;
    if (column === "expiry") return <td>{formatDate(row.lot.expiredDate)}</td>;
    if (column === "location") return <td><strong>Tầng {row.location.level}</strong><small>{row.location.code}</small></td>;
    if (column === "system") return <td>{formatNumber(previewItem?.systemQty ?? row.qtyOnHand)}</td>;
    if (column === "actual") return <td>{isPreview ? formatNumber(Number(actual)) : <input className="count-actual-input" type="number" min="0" step="1" value={selectedItem?.actualQty ?? ""} disabled={!selectedItem} onChange={(event) => updateActual(row, event.target.value)} aria-label={`Số thực tế của ${row.medicine.name}, lô ${row.lot.lotNumber}`} />}</td>;
    return <td className={previewItem?.delta ? "count-delta" : undefined}>{previewItem ? signed(previewItem.delta) : selectedItem ? signed(Number(selectedItem.actualQty || row.qtyOnHand) - row.qtyOnHand) : "—"}</td>;
  }

  function buildItems() {
    const entries = Object.values(selected);
    if (entries.length === 0) throw new Error("Chọn ít nhất một dòng tồn kho để kiểm kê.");
    if (!reason.trim()) throw new Error("Vui lòng nhập lý do điều chỉnh.");
    return entries.map(({ row, actualQty }) => {
      if (!/^\d+$/.test(actualQty) || Number(actualQty) < 0 || Number(actualQty) > 2_147_483_647) throw new Error(`Số thực tế của ${row.medicine.name} phải là số nguyên không âm.`);
      return { locationId: row.locationId, medicineId: row.medicineId, lotId: row.lotId, actualQty: Number(actualQty) };
    });
  }

  async function previewAdjustment() {
    if (submitting) return;
    const requestId = ++previewRequestRef.current;
    setError(""); setSuccess("");
    try {
      const itemsPayload = buildItems();
      const nextKey = globalThis.crypto.randomUUID();
      const response = await fetch("/api/inventory/adjustments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "PREVIEW", idempotencyKey: nextKey, reason: reason.trim(), items: itemsPayload }) });
      const body = await response.json() as PreviewResult & { error?: { message?: string } };
      if (requestId !== previewRequestRef.current) return;
      if (!response.ok) { setError(body.error?.message ?? "Không thể preview điều chỉnh tồn kho."); return; }
      setIdempotencyKey(nextKey); setPreview(body);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể preview điều chỉnh tồn kho."); }
  }

  async function confirmAdjustment() {
    if (!preview || submitting) return;
    setSubmitting(true); setError(""); setSuccess("");
    try {
      const itemsPayload = preview.items.map((item) => ({ ...item, actualQty: item.actualQty, expectedQtyOnHand: item.systemQty }));
      const response = await fetch("/api/inventory/adjustments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "CONFIRM", idempotencyKey, reason: reason.trim(), items: itemsPayload }) });
      const body = await response.json() as { replayed?: boolean; ledgers?: Array<unknown>; error?: { code?: string; message?: string } };
      if (!response.ok) {
        if (body.error?.code === "STALE_STOCK") {
          setSelected({}); setPreview(null); setIdempotencyKey("");
          await load(page);
          setError("Số dư đã thay đổi trong lúc xác nhận; dữ liệu đã được tải lại, vui lòng kiểm kê và preview lại.");
        } else setError(body.error?.message ?? "Không thể xác nhận điều chỉnh tồn kho.");
        return;
      }
      setSuccess(body.replayed ? "Lệnh kiểm kê đã được xác nhận trước đó; hệ thống không tạo ledger trùng." : `Đã ghi nhận ${body.ledgers?.length ?? 0} điều chỉnh tồn kho.`);
      setSelected({}); setPreview(null); setIdempotencyKey("");
      await load(page);
    } catch { setError("Không thể kết nối để xác nhận điều chỉnh tồn kho."); } finally { setSubmitting(false); }
  }

  const selectedCount = Object.keys(selected).length;
  const previewByKey = new Map((preview?.items ?? []).map((item) => [keyOf(item), item]));
  const rows = preview ? preview.items : items.map((row) => ({ ...row, actualQty: Number(selected[keyOf(row)]?.actualQty ?? row.qtyOnHand), systemQty: row.qtyOnHand, delta: Number(selected[keyOf(row)]?.actualQty ?? row.qtyOnHand) - row.qtyOnHand, needsAdjustment: Number(selected[keyOf(row)]?.actualQty ?? row.qtyOnHand) !== row.qtyOnHand }));

  return <div className="stock-page count-page">
    <div className="section-heading stock-heading"><div><p className="eyebrow">QUẢN LÝ KHO</p><h1>Kiểm kê</h1><p className="muted">Chọn dòng tồn, nhập số thực tế và xem chênh lệch trước khi xác nhận điều chỉnh.</p></div><span className="coming-badge">{total} dòng tồn</span></div>
    {error ? <p className="inline-error" role="alert">{error}</p> : null}
    {success ? <p className="inline-success" role="status">{success}</p> : null}
    <section className="medicine-table-panel" aria-labelledby="count-list-title">
      <div className="table-toolbar"><div><p className="eyebrow">SỐ ĐẾM THỰC TẾ</p><h2 id="count-list-title">Dòng tồn cần kiểm kê</h2></div><div className="table-filters"><label className="sr-only" htmlFor="count-search">Tìm dòng tồn</label><input id="count-search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { resetCountSelection(); void load(1); } }} placeholder="Tìm thuốc, số lô, tầng" /><label className="sr-only" htmlFor="count-location">Lọc vị trí</label><select id="count-location" value={locationId} onChange={(event) => { resetCountSelection(); setLocationId(event.target.value); void load(1, search, event.target.value); }}><option value="">Tất cả vị trí</option>{locations.map((location) => <option key={location.id} value={location.id}>Tầng {location.level} · {location.code}</option>)}</select><button type="button" className="search-button" onClick={() => { resetCountSelection(); void load(1); }}>Tìm kiếm</button></div></div>
      {loading ? <div className="table-empty">Đang tải dòng tồn…</div> : <div className="table-wrap"><table className="count-table"><colgroup>{preferences.order.map((column) => <col key={column} style={{ width: preferences.widths[column] }} />)}</colgroup><thead><tr>{preferences.order.map((column) => <ColumnHeader key={column} column={column} preferences={preferences} />)}</tr></thead><tbody>{rows.map((raw) => { const key = keyOf(raw); const row = items.find((item) => keyOf(item) === key) ?? selected[key]?.row; const isPreview = Boolean(preview); if (!row) return null; const selectedItem = selected[key]; const previewItem = previewByKey.get(key); const actual = previewItem?.actualQty ?? selectedItem?.actualQty ?? String(row.qtyOnHand); return <tr key={key} className={previewItem?.needsAdjustment ? "count-row-adjustment" : undefined}>{preferences.order.map((column) => <Fragment key={column}>{renderCountCell(row, selectedItem, previewItem, isPreview, actual, column)}</Fragment>)}</tr>; })}</tbody></table>{items.length === 0 ? <div className="table-empty"><strong>Không có dòng tồn phù hợp</strong><span>Thử đổi bộ lọc để xem dữ liệu khác.</span></div> : null}<div className="table-pagination"><span>Đã chọn {selectedCount} / {total} dòng</span><div><button type="button" className="secondary-button compact-button" onClick={() => void load(page - 1)} disabled={page <= 1 || loading || Boolean(preview)}>Trước</button><span className="page-indicator">Trang {page} / {totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void load(page + 1)} disabled={page >= totalPages || loading || Boolean(preview)}>Sau</button></div></div></div>}
      <p className="table-hint">Chỉ dòng đã chọn mới cho nhập số thực tế. Chênh lệch được tính theo đơn vị cơ sở; chênh lệch bằng 0 không tạo ledger.</p>
    </section>
    <section className="medicine-form-panel count-form-panel" aria-labelledby="count-review-title"><div className="panel-heading"><div><p className="eyebrow">XÁC NHẬN</p><h2 id="count-review-title">Lý do và preview</h2></div><span className="field-hint">Bắt buộc lý do điều chỉnh</span></div><label className="count-reason-label" htmlFor="count-reason">Lý do kiểm kê<textarea id="count-reason" value={reason} onChange={handleReasonChange} rows={3} placeholder="Ví dụ: Kiểm kê cuối tháng tại kho chính" maxLength={2000} /></label>{preview ? <div className="count-preview" role="region" aria-label="Preview điều chỉnh tồn kho"><p className="table-hint">Đã tính theo số dư hiện tại. Nếu số dư thay đổi trước khi xác nhận, hệ thống sẽ yêu cầu preview lại.</p><div className="count-preview-summary"><strong>{preview.items.filter((item) => item.needsAdjustment).length} dòng có chênh lệch</strong><span>{preview.items.length} dòng được chọn</span></div><button type="button" className="primary-button" onClick={() => void confirmAdjustment()} disabled={submitting}>{submitting ? "Đang xác nhận…" : "Xác nhận điều chỉnh"}</button></div> : <button type="button" className="primary-button" onClick={() => void previewAdjustment()} disabled={selectedCount === 0 || submitting}>{submitting ? "Đang xử lý…" : "Xem preview chênh lệch"}</button>}</section>
  </div>;
}
