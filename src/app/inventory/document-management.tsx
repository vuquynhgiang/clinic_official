"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";

export type DocumentKind = "COUNT" | "TRANSFER" | "DISPATCH";
export type StockOption = { id: string; locationId: string; medicineId: string; lotId: string; qtyOnHand: number; medicine: { id: string; name: string; unitBase: string }; lot: { id: string; lotNumber: string; expiredDate: string | null }; location: { id: string; code: string; level: number } };
export type DocumentLine = { id: string; locationId?: string; sourceLocationId?: string; destinationLocationId?: string; medicineId: string; lotId: string; expectedQty?: number; actualQty?: number; quantity: number; medicine: { id: string; name: string; unitBase: string }; lot: { id: string; lotNumber: string; expiredDate: string | null }; location?: { id: string; code: string; level: number }; sourceLocation?: { id: string; code: string; level: number }; destinationLocation?: { id: string; code: string; level: number } };
export type DocumentItem = { id: string; code: string; date: string; reason: string; status: "DRAFT" | "CONFIRMED" | "CLOSED" | "CANCELLED"; dispatchType?: "HUY" | "TRA_NHA_CUNG_CAP"; supplierName?: string | null; lines: DocumentLine[] };
export type LocationOption = { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };

const statusLabels = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CLOSED: "Đã khóa", CANCELLED: "Đã hủy" } as const;
const defaultColumns: Record<DocumentKind, string[]> = { COUNT: ["code", "date", "reason", "lines", "status", "actions"], TRANSFER: ["code", "date", "reason", "lines", "status", "actions"], DISPATCH: ["code", "date", "type", "reason", "lines", "status", "actions"] };
const labels: Record<string, string> = { code: "Mã phiếu", date: "Ngày tạo", type: "Loại xuất", reason: "Lý do", lines: "Số dòng", status: "Trạng thái", actions: "Thao tác" };
const widths = { code: 160, date: 120, type: 160, reason: 280, lines: 100, status: 140, actions: 180 };

function formatDate(value: string) { return new Date(value).toLocaleDateString("vi-VN"); }
function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function clinicToday() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()); }
function codeOf(item: DocumentItem) { return item.code; }
function statusClass(status: DocumentItem["status"]) { return status === "CONFIRMED" ? "is-active" : status === "CANCELLED" || status === "CLOSED" ? "is-inactive" : ""; }
function readPreference(key: string, fallback: string[]) { try { const value = JSON.parse(window.localStorage.getItem(key) ?? "null") as unknown; return Array.isArray(value) && value.length === fallback.length && new Set(value).size === fallback.length && value.every((item) => fallback.includes(String(item))) ? value.map(String) : fallback; } catch { return fallback; } }

function lineKey(line: Pick<DocumentLine, "locationId" | "sourceLocationId" | "medicineId" | "lotId">) { return `${line.locationId ?? line.sourceLocationId}:${line.medicineId}:${line.lotId}`; }

function normalizeItem(kind: DocumentKind, item: DocumentItem): DocumentItem { return { ...item, lines: item.lines.map((line) => ({ ...line, quantity: line.quantity ?? line.actualQty ?? 0, actualQty: line.actualQty ?? line.expectedQty ?? 0, expectedQty: line.expectedQty ?? 0, locationId: kind === "DISPATCH" ? line.locationId : line.locationId, sourceLocationId: line.sourceLocationId })) }; }

export function InventoryDocumentManagement({ kind, initialItems, initialTotal, initialTotalPages, stockOptions, locations }: { kind: DocumentKind; initialItems: DocumentItem[]; initialTotal: number; initialTotalPages: number; stockOptions: StockOption[]; locations: LocationOption[] }) {
  const route = kind === "COUNT" ? "count" : kind === "TRANSFER" ? "transfers" : "dispatch";
  const title = kind === "COUNT" ? "Kiểm kê" : kind === "TRANSFER" ? "Chuyển kho" : "Xuất kho";
  const columns = defaultColumns[kind];
  const [items, setItems] = useState(initialItems.map((item) => normalizeItem(kind, item)));
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(Math.max(1, initialTotalPages));
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState(columns);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() => Object.fromEntries(columns.map((column) => [column, widths[column as keyof typeof widths] ?? 140])));
  const columnWidthsRef = useRef(columnWidths);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const modalCloseRef = useRef<HTMLButtonElement>(null);
  const confirmKeysRef = useRef(new Map<string, string>());
  const createKeyRef = useRef<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState(clinicToday);
  const [reason, setReason] = useState("");
  const [dispatchType, setDispatchType] = useState<"HUY" | "TRA_NHA_CUNG_CAP">("HUY");
  const [supplierName, setSupplierName] = useState("");
  const [draftLines, setDraftLines] = useState<DocumentLine[]>([]);
  const [stockId, setStockId] = useState(stockOptions[0]?.id ?? "");
  const [destinationId, setDestinationId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setOrder(readPreference(`thclinic.inventory-documents.${route}.order`, columns));
      try {
        const saved = JSON.parse(window.localStorage.getItem(`thclinic.inventory-documents.${route}.widths`) ?? "null") as Record<string, number> | null;
        const next = Object.fromEntries(columns.map((column) => [column, Math.max(96, Math.min(480, Number(saved?.[column]) || widths[column as keyof typeof widths] || 140))]));
        columnWidthsRef.current = next;
        setColumnWidths(next);
      } catch { /* Preference is optional. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [columns, route]);

  useEffect(() => {
    if (!open) return;
    modalCloseRef.current?.focus();
    function closeOnEscape(event: KeyboardEvent) { if (event.key === "Escape") setOpen(false); }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  async function load(targetPage = page) {
    try {
      const query = new URLSearchParams({ page: String(targetPage), pageSize: "20" });
      if (search.trim()) query.set("search", search.trim());
      const response = await fetch(`/api/inventory/${route}?${query.toString()}`);
      const body = await response.json() as { items?: DocumentItem[]; page?: number; total?: number; totalPages?: number; error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải danh sách phiếu.");
      setItems((body.items ?? []).map((item) => normalizeItem(kind, item))); setPage(body.page ?? targetPage); setTotal(body.total ?? 0); setTotalPages(Math.max(1, body.totalPages ?? 1)); setListError("");
    } catch (caught) { setListError(caught instanceof Error ? caught.message : "Không thể tải danh sách phiếu."); }
  }

  function resetForm() { createKeyRef.current = globalThis.crypto.randomUUID(); setEditingId(null); setDate(clinicToday()); setReason(""); setDispatchType("HUY"); setSupplierName(""); setDraftLines([]); setStockId(stockOptions[0]?.id ?? ""); setDestinationId(""); setQuantity("1"); setError(""); setOpen(true); }
  function edit(item: DocumentItem) { createKeyRef.current = null; setEditingId(item.id); setDate(item.date.slice(0, 10)); setReason(item.reason); setDispatchType(item.dispatchType ?? "HUY"); setSupplierName(item.supplierName ?? ""); setDraftLines(item.lines.map((line) => ({ ...line }))); setError(""); setOpen(true); }
  function selectedStock() { return stockOptions.find((item) => item.id === stockId); }
  function addLine() {
    const stock = selectedStock();
    const parsedQuantity = Number(quantity);
    const invalidQuantity = !Number.isInteger(parsedQuantity) || (kind === "COUNT" ? parsedQuantity < 0 : parsedQuantity <= 0);
    if (!stock || invalidQuantity) { setError(kind === "COUNT" ? "Chọn dòng tồn và nhập số thực tế là số nguyên không âm." : "Chọn dòng tồn và nhập số lượng nguyên dương."); return; }
    if (kind === "COUNT") {
      if (draftLines.some((line) => lineKey(line) === lineKey(stock))) { setError("Không được thêm trùng dòng tồn."); return; }
      setDraftLines((current) => [...current, { id: `new-${stock.id}`, locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId, expectedQty: stock.qtyOnHand, actualQty: stock.qtyOnHand, quantity: stock.qtyOnHand, medicine: stock.medicine, lot: stock.lot, location: stock.location }]);
    } else if (kind === "TRANSFER") {
      if (!destinationId || destinationId === stock.locationId) { setError("Chọn vị trí đích khác vị trí nguồn."); return; }
      if (draftLines.some((line) => lineKey(line) === lineKey(stock))) { setError("Không được thêm trùng dòng tồn nguồn."); return; }
      setDraftLines((current) => [...current, { id: `new-${stock.id}-${destinationId}`, sourceLocationId: stock.locationId, destinationLocationId: destinationId, medicineId: stock.medicineId, lotId: stock.lotId, quantity: parsedQuantity, medicine: stock.medicine, lot: stock.lot, sourceLocation: stock.location, destinationLocation: locations.find((location) => location.id === destinationId) }]);
    } else {
      if (draftLines.some((line) => lineKey(line) === lineKey(stock))) { setError("Không được thêm trùng dòng xuất."); return; }
      setDraftLines((current) => [...current, { id: `new-${stock.id}`, locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId, quantity: parsedQuantity, medicine: stock.medicine, lot: stock.lot, location: stock.location }]);
    }
    setError("");
  }
  function updateLine(index: number, value: number) { setDraftLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, actualQty: value, quantity: value } : line)); }
  function removeLine(index: number) { setDraftLines((current) => current.filter((_, lineIndex) => lineIndex !== index)); }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason.trim() || draftLines.length === 0) { setError("Cần nhập lý do và ít nhất một detail."); return; }
    const lines = draftLines.map((line) => kind === "COUNT" ? { locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, actualQty: Number(line.actualQty) } : kind === "TRANSFER" ? { sourceLocationId: line.sourceLocationId, destinationLocationId: line.destinationLocationId, medicineId: line.medicineId, lotId: line.lotId, quantity: Number(line.quantity) } : { locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, quantity: Number(line.quantity) });
    const payload = kind === "DISPATCH" ? { date, dispatchType, supplierName, reason, lines } : { date, reason, lines };
    try { const headers: Record<string, string> = { "content-type": "application/json" }; if (!editingId) { createKeyRef.current ??= globalThis.crypto.randomUUID(); headers["Idempotency-Key"] = createKeyRef.current; } const response = await fetch(editingId ? `/api/inventory/${route}/${editingId}` : `/api/inventory/${route}`, { method: editingId ? "PATCH" : "POST", headers, body: JSON.stringify(payload) }); const body = await response.json() as { error?: { message?: string } }; if (!response.ok) throw new Error(body.error?.message ?? "Không thể lưu phiếu."); setOpen(false); await load(editingId ? page : 1); } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể lưu phiếu."); }
  }

  async function transition(item: DocumentItem, action: "confirm" | "cancel") {
    if (action === "cancel" && !window.confirm(`Hủy phiếu ${codeOf(item)}? Phiếu nháp hủy sẽ không tạo ledger.`)) return;
    if (action === "confirm" && !window.confirm(`Xác nhận phiếu ${codeOf(item)} với ${item.lines.length} dòng? Sau khi xác nhận phiếu sẽ bị khóa và ghi nhận tồn kho.`)) return;
    setBusyId(item.id); setListError("");
    try { const idempotencyKey = action === "confirm" ? (confirmKeysRef.current.get(item.id) ?? globalThis.crypto.randomUUID()) : undefined; if (idempotencyKey) confirmKeysRef.current.set(item.id, idempotencyKey); const response = await fetch(`/api/inventory/${route}/${item.id}/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: action === "confirm" ? JSON.stringify({ idempotencyKey }) : undefined }); const body = await response.json() as { error?: { message?: string } }; if (!response.ok) throw new Error(body.error?.message ?? "Không thể xử lý phiếu."); if (action === "confirm") confirmKeysRef.current.delete(item.id); await load(page); } catch (caught) { setListError(caught instanceof Error ? caught.message : "Không thể xử lý phiếu."); } finally { setBusyId(null); }
  }

  function move(column: string) { if (!order.includes(column)) return; const current = (order.length ? order : columns).slice(); const target = current.indexOf(column); const source = current.indexOf((window as Window & { __draggedColumn?: string }).__draggedColumn ?? ""); if (source < 0 || source === target) return; const [moved] = current.splice(source, 1); current.splice(target, 0, moved); setOrder(current); try { window.localStorage.setItem(`thclinic.inventory-documents.${route}.order`, JSON.stringify(current)); } catch { /* Preference is optional. */ } }
  function resize(event: React.PointerEvent<HTMLSpanElement>, column: string) { event.preventDefault(); event.stopPropagation(); const startX = event.clientX; const startWidth = columnWidthsRef.current[column] ?? 140; let latest = columnWidthsRef.current; const movePointer = (next: PointerEvent) => { latest = { ...latest, [column]: Math.max(96, Math.min(480, startWidth + next.clientX - startX)) }; columnWidthsRef.current = latest; setColumnWidths(latest); }; const stopPointer = () => { window.removeEventListener("pointermove", movePointer); window.removeEventListener("pointerup", stopPointer); try { window.localStorage.setItem(`thclinic.inventory-documents.${route}.widths`, JSON.stringify(latest)); } catch { /* Preference is optional. */ } }; window.addEventListener("pointermove", movePointer); window.addEventListener("pointerup", stopPointer); }
  const visibleItems = useMemo(() => items.filter((item) => `${item.code} ${item.reason} ${item.lines.map((line) => line.medicine.name).join(" ")}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [items, search]);
  const lineCountText = (item: DocumentItem) => `${item.lines.length} dòng`;

  function renderCell(item: DocumentItem, column: string) { if (column === "code") return <td><strong>{codeOf(item)}</strong></td>; if (column === "date") return <td>{formatDate(item.date)}</td>; if (column === "type") return <td>{item.dispatchType === "HUY" ? "Hủy thuốc" : "Trả nhà cung cấp"}</td>; if (column === "reason") return <td>{item.reason}{item.supplierName ? <small>Nhà cung cấp: {item.supplierName}</small> : null}</td>; if (column === "lines") return <td>{lineCountText(item)}</td>; if (column === "status") return <td><span className={`status-badge ${statusClass(item.status)}`}>{statusLabels[item.status]}</span></td>; return <td className="row-actions">{item.status === "DRAFT" ? <><button type="button" className="icon-button" aria-label={`Sửa ${codeOf(item)}`} title="Sửa phiếu nháp" onClick={(event) => { event.stopPropagation(); edit(item); }}>✎</button><button type="button" className="icon-button" aria-label={`Xác nhận ${codeOf(item)}`} title="Xác nhận phiếu" onClick={(event) => { event.stopPropagation(); void transition(item, "confirm"); }} disabled={busyId === item.id}>✓</button><button type="button" className="icon-button danger-button" aria-label={`Hủy ${codeOf(item)}`} title="Hủy phiếu nháp" onClick={(event) => { event.stopPropagation(); void transition(item, "cancel"); }} disabled={busyId === item.id}>×</button></> : <span className="table-hint">Đã khóa</span>}</td>; }
  function renderDetail(item: DocumentItem) { return <tr className="receipt-expanded-row"><td colSpan={columns.length}><div className="table-wrap"><table><thead><tr><th>Thuốc</th><th>Lô</th><th>Vị trí / đích</th><th>Số lượng</th><th>Chi tiết</th></tr></thead><tbody>{item.lines.map((line) => <tr key={line.id}><td><strong>{line.medicine.name}</strong><small>{line.medicine.unitBase}</small></td><td>{line.lot.lotNumber}<small>{line.lot.expiredDate ? formatDate(line.lot.expiredDate) : "Không hạn"}</small></td><td>{kind === "TRANSFER" ? `${line.sourceLocation?.code ?? "—"} → ${line.destinationLocation?.code ?? "—"}` : line.location?.code ?? "—"}</td><td>{kind === "COUNT" ? <><span>Hệ thống {formatNumber(line.expectedQty ?? 0)}</span><small>Thực tế {formatNumber(line.actualQty ?? 0)} · Δ {formatNumber((line.actualQty ?? 0) - (line.expectedQty ?? 0))}</small></> : formatNumber(line.quantity)}</td><td>{kind === "COUNT" ? `Chênh lệch ${formatNumber((line.actualQty ?? 0) - (line.expectedQty ?? 0))}` : "—"}</td></tr>)}</tbody></table></div></td></tr>; }

  return <div className="inventory-workspace document-workspace">
    <div className="workspace-toolbar"><div><p className="eyebrow">QUẢN LÝ KHO</p><h1>{title}</h1><p className="field-hint">Phiếu nháp được chỉnh sửa hoặc hủy; phiếu đã xác nhận giữ nguyên lịch sử ledger.</p></div><button type="button" className="primary-button" onClick={resetForm}>Thêm mới</button></div>
    <section className="medicine-table-panel"><div className="table-toolbar"><div><h2>Danh sách phiếu {title.toLocaleLowerCase()}</h2></div><div className="table-filters"><label className="sr-only" htmlFor={`${route}-search`}>Tìm phiếu</label><input id={`${route}-search`} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Tìm mã phiếu, lý do, thuốc" /><button type="button" className="search-button" onClick={() => void load(1)}>Tìm kiếm</button></div></div>{listError ? <p className="inline-error" role="alert">{listError}</p> : null}{visibleItems.length ? <div className="table-wrap"><table><colgroup>{order.map((column) => <col key={column} style={{ width: columnWidths[column] ?? 140 }} />)}</colgroup><thead><tr>{order.map((column) => <th key={column} draggable onDragStart={() => { (window as Window & { __draggedColumn?: string }).__draggedColumn = column; }} onDragOver={(event) => event.preventDefault()} onDrop={() => move(column)}>{labels[column]}<span className="column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${labels[column]}`} onPointerDown={(event) => resize(event, column)} /></th>)}</tr></thead><tbody>{visibleItems.map((item) => <Fragment key={item.id}><tr tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setExpandedId((current) => current === item.id ? null : item.id); } }} onClick={() => setExpandedId((current) => current === item.id ? null : item.id)} aria-expanded={expandedId === item.id}>{order.map((column) => <Fragment key={column}>{renderCell(item, column)}</Fragment>)}</tr>{expandedId === item.id ? renderDetail(item) : null}</Fragment>)}</tbody></table><p className="table-hint">Bấm dòng để mở detail; kéo tiêu đề để đổi vị trí cột; kéo mép phải để đổi độ rộng; cấu hình được lưu theo workspace.</p><div className="table-pagination"><span>Hiển thị {visibleItems.length} / {total} phiếu</span><div><button type="button" className="secondary-button compact-button" onClick={() => void load(page - 1)} disabled={page <= 1}>Trước</button><span className="page-indicator">Trang {page} / {totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void load(page + 1)} disabled={page >= totalPages}>Sau</button></div></div></div> : <div className="table-empty"><strong>{items.length ? "Không có phiếu phù hợp." : `Chưa có phiếu ${title.toLocaleLowerCase()}.`}</strong></div>}</section>
    {open ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}><section className="medicine-modal document-modal" role="dialog" aria-modal="true" aria-labelledby={`${route}-form-title`}><div className="panel-heading"><div><p className="eyebrow">{editingId ? "CẬP NHẬT" : "THÊM MỚI"}</p><h2 id={`${route}-form-title`}>{editingId ? `Sửa phiếu ${title.toLocaleLowerCase()}` : `Thêm phiếu ${title.toLocaleLowerCase()}`}</h2></div><button ref={modalCloseRef} type="button" className="modal-close" aria-label="Đóng" onClick={() => setOpen(false)}>×</button></div>{error ? <p className="modal-error" role="alert">{error}</p> : null}<form className="medicine-form" onSubmit={save}><fieldset className="form-group"><legend>Thông tin phiếu</legend><div className="form-group-grid"><label>Ngày tạo<input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></label>{kind === "DISPATCH" ? <label>Loại xuất<select value={dispatchType} onChange={(event) => setDispatchType(event.target.value as "HUY" | "TRA_NHA_CUNG_CAP")}><option value="HUY">Hủy thuốc</option><option value="TRA_NHA_CUNG_CAP">Trả nhà cung cấp</option></select></label> : null}{kind === "DISPATCH" && dispatchType === "TRA_NHA_CUNG_CAP" ? <label>Tên nhà cung cấp<input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} required /></label> : null}<label className="field-wide">Lý do<textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} maxLength={2000} required /></label></div></fieldset><fieldset className="form-group"><legend>Detail {kind === "COUNT" ? "tồn kho" : "thuốc"}</legend>{kind !== "COUNT" || draftLines.length === 0 ? <div className="form-group-grid"><label className="field-wide">Dòng tồn nguồn<select value={stockId} onChange={(event) => setStockId(event.target.value)}><option value="">Chọn thuốc · lô · vị trí</option>{stockOptions.map((stock) => <option key={stock.id} value={stock.id}>{stock.medicine.name} · lô {stock.lot.lotNumber} · {stock.location.code} · tồn {formatNumber(stock.qtyOnHand)}</option>)}</select></label>{kind === "TRANSFER" ? <label>Vị trí đích<select value={destinationId} onChange={(event) => setDestinationId(event.target.value)}><option value="">Chọn vị trí đích</option>{locations.map((location) => <option key={location.id} value={location.id}>Tầng {location.level} · {location.code}</option>)}</select></label> : null}<label>Số lượng<input type="number" min={kind === "COUNT" ? 0 : 1} step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label><button type="button" className="secondary-button" onClick={addLine}>Thêm detail</button></div> : <div className="form-group-grid"><label className="field-wide">Chọn thêm dòng tồn<select value={stockId} onChange={(event) => setStockId(event.target.value)}><option value="">Chọn thuốc · lô · vị trí</option>{stockOptions.map((stock) => <option key={stock.id} value={stock.id}>{stock.medicine.name} · lô {stock.lot.lotNumber} · {stock.location.code}</option>)}</select></label><button type="button" className="secondary-button" onClick={addLine}>Thêm dòng kiểm kê</button></div>}{draftLines.length ? <div className="table-wrap document-detail-editor"><table><thead><tr><th>Thuốc</th><th>Lô / vị trí</th><th>{kind === "COUNT" ? "Số thực tế" : "Số lượng"}</th><th>Thao tác</th></tr></thead><tbody>{draftLines.map((line, index) => <tr key={line.id}><td>{line.medicine.name}<small>{line.medicine.unitBase}</small></td><td>{line.lot.lotNumber} · {line.location?.code ?? line.sourceLocation?.code ?? "—"}</td><td>{kind === "COUNT" ? <input type="number" min="0" step="1" value={line.actualQty ?? 0} onChange={(event) => updateLine(index, Number(event.target.value))} aria-label={`Số thực tế ${line.medicine.name}`} /> : formatNumber(line.quantity)}</td><td><button type="button" className="icon-button danger-button" aria-label={`Xóa detail ${line.medicine.name}`} title="Xóa detail" onClick={() => removeLine(index)}>×</button></td></tr>)}</tbody></table></div> : <p className="table-empty">Chưa có detail. Chọn dòng tồn để thêm.</p>}{kind === "COUNT" && draftLines.length ? <div className="document-preview"><strong>Preview chênh lệch</strong>{draftLines.map((line) => <span key={line.id}>{line.medicine.name}: {formatNumber((line.actualQty ?? 0) - (line.expectedQty ?? 0))}</span>)}</div> : null}</fieldset><div className="form-actions"><button type="submit" className="primary-button" disabled={!draftLines.length}>{editingId ? "Lưu thay đổi" : "Lưu phiếu nháp"}</button><button type="button" className="secondary-button" onClick={() => setOpen(false)}>Hủy</button></div></form></section></div> : null}
  </div>;
}
