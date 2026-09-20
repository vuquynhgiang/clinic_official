"use client";

import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

type StockItem = {
  id: string;
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyOnHand: number;
  updatedAt: string;
  medicine: { id: string; name: string; unitBase: "Hộp" | "Cái" | "Vỉ"; active: boolean };
  lot: { id: string; lotNumber: string; expiredDate: string | null };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
  status: { medicineActive: boolean; locationActive: boolean };
};
type CardEntry = { id: string; type: "NHAP" | "XUAT"; medicineId: string; lotId: string; locationId: string; qtyDelta: number; performedBy: string; performedAt: string };
type StockCard = { stock: StockItem; items: CardEntry[]; page: number; pageSize: number; total: number; totalPages: number };
type Column = "medicine" | "lot" | "expiry" | "location" | "unit" | "quantity" | "status" | "actions";

const columns: Column[] = ["medicine", "lot", "expiry", "location", "unit", "quantity", "status", "actions"];
const labels: Record<Column, string> = { medicine: "Thuốc", lot: "Số lô", expiry: "Hạn dùng", location: "Vị trí", unit: "Đơn vị cơ sở", quantity: "Số lượng", status: "Trạng thái", actions: "Thao tác" };
const defaultWidths: Record<Column, number> = { medicine: 220, lot: 150, expiry: 130, location: 180, unit: 130, quantity: 110, status: 190, actions: 120 };
const storagePrefix = "thclinic.stock.list";

function readPreference<T>(key: string, fallback: T): T { if (typeof window === "undefined") return fallback; try { const value = window.localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; } }
function writePreference(key: string, value: unknown) { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Không làm mất thao tác khi trình duyệt chặn storage. */ } }
function clampWidth(value: number, fallback: number) { return Math.max(96, Math.min(480, Number.isFinite(value) ? value : fallback)); }
function formatDate(value: string | null) { return value ? new Date(value).toLocaleDateString("vi-VN") : "—"; }
function formatDateTime(value: string) { return new Date(value).toLocaleString("vi-VN"); }
function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function statusLabel(item: StockItem) { const labels: string[] = []; if (!item.status.medicineActive) labels.push("Thuốc ngừng dùng"); if (!item.status.locationActive) labels.push("Vị trí ngừng dùng"); return labels; }

export function StockManagement({ initialItems, initialTotal, initialTotalPages }: { initialItems: StockItem[]; initialTotal: number; initialTotalPages: number }) {
  const [items, setItems] = useState(initialItems);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<StockItem | null>(null);
  const [card, setCard] = useState<StockCard | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [cardError, setCardError] = useState("");
  const [columnOrder, setColumnOrder] = useState<Column[]>(columns);
  const [columnWidths, setColumnWidths] = useState(defaultWidths);
  const [draggedColumn, setDraggedColumn] = useState<Column | null>(null);
  const widthsRef = useRef(columnWidths);
  const cardRequestRef = useRef(0);
  const stockRequestRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedOrder = readPreference<unknown>(`${storagePrefix}.order`, null);
      if (Array.isArray(savedOrder) && savedOrder.length === columns.length && new Set(savedOrder).size === columns.length && savedOrder.every((column) => columns.includes(column as Column))) setColumnOrder(savedOrder as Column[]);
      const savedWidths = readPreference<Partial<Record<Column, number>> | null>(`${storagePrefix}.widths`, {});
      const persistedWidths = savedWidths ?? {};
      setColumnWidths(Object.fromEntries(columns.map((column) => [column, clampWidth(Number(persistedWidths[column]), defaultWidths[column])])) as Record<Column, number>);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => { widthsRef.current = columnWidths; }, [columnWidths]);

  async function load(targetPage: number, targetSearch = search) {
    const requestId = ++stockRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(targetPage), pageSize: "10" });
      if (targetSearch.trim()) params.set("search", targetSearch.trim());
      const response = await fetch(`/api/inventory/stock?${params}`);
      const body = await response.json() as { items?: StockItem[]; page?: number; total?: number; totalPages?: number; error?: { message?: string } };
      if (requestId !== stockRequestRef.current) return;
      if (!response.ok) { setError(body.error?.message ?? "Không thể tải tồn kho."); return; }
      const resolvedTotalPages = Math.max(1, body.totalPages ?? 1);
      if (targetPage > resolvedTotalPages) { await load(resolvedTotalPages, targetSearch); return; }
      setItems(body.items ?? []); setPage(body.page ?? targetPage); setTotal(body.total ?? 0); setTotalPages(resolvedTotalPages); setError("");
    } catch { setError("Không thể kết nối để tải tồn kho."); }
    finally { setLoading(false); }
  }

  async function openCard(item: StockItem, targetPage = 1) {
    const requestId = ++cardRequestRef.current;
    setSelected(item); if (targetPage === 1) setCard(null); setCardError(""); setCardLoading(true);
    try {
      const params = new URLSearchParams({ medicineId: item.medicineId, lotId: item.lotId, locationId: item.locationId, page: String(targetPage), pageSize: "20" });
      const response = await fetch(`/api/inventory/stock/card?${params}`);
      const body = await response.json() as StockCard & { error?: { message?: string } };
      if (requestId !== cardRequestRef.current) return;
      if (!response.ok) { setCardError(body.error?.message ?? "Không thể tải thẻ kho."); return; }
      setCard(body); setCardError("");
    } catch { if (requestId === cardRequestRef.current) setCardError("Không thể kết nối để tải thẻ kho."); }
    finally { if (requestId === cardRequestRef.current) setCardLoading(false); }
  }

  function closeCard() { setSelected(null); setCard(null); setCardError(""); }
  function reorderColumn(target: Column) { if (!draggedColumn || draggedColumn === target) return; const next = [...columnOrder]; const from = next.indexOf(draggedColumn); const to = next.indexOf(target); next.splice(from, 1); next.splice(to, 0, draggedColumn); setColumnOrder(next); writePreference(`${storagePrefix}.order`, next); setDraggedColumn(null); }
  function resizeColumn(event: ReactPointerEvent<HTMLSpanElement>, column: Column) { event.preventDefault(); event.stopPropagation(); const startX = event.clientX; const startWidth = widthsRef.current[column]; const move = (moveEvent: globalThis.PointerEvent) => { const next = { ...widthsRef.current, [column]: clampWidth(startWidth + moveEvent.clientX - startX, defaultWidths[column]) }; widthsRef.current = next; setColumnWidths(next); }; const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); writePreference(`${storagePrefix}.widths`, widthsRef.current); }; window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); }
  function selectWithKeyboard(event: KeyboardEvent<HTMLTableRowElement>, item: StockItem) { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void openCard(item); } }
  function renderPagination() { return <div className="table-pagination"><span>Hiển thị {items.length} / {total} dòng tồn</span><div><button type="button" className="secondary-button compact-button" onClick={() => void load(page - 1)} disabled={page <= 1 || loading}>Trước</button><span className="page-indicator">Trang {page} / {totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void load(page + 1)} disabled={page >= totalPages || loading}>Sau</button></div></div>; }
  function renderCell(item: StockItem, column: Column) {
    if (column === "medicine") return <td><strong>{item.medicine.name}</strong>{!item.medicine.active ? <small>Thuốc ngừng dùng</small> : null}</td>;
    if (column === "lot") return <td>{item.lot.lotNumber}</td>;
    if (column === "expiry") return <td>{formatDate(item.lot.expiredDate)}</td>;
    if (column === "location") return <td><strong>Tầng {item.location.level}</strong><small>{item.location.code}</small></td>;
    if (column === "unit") return <td>{item.medicine.unitBase}</td>;
    if (column === "quantity") return <td><strong>{formatNumber(item.qtyOnHand)}</strong></td>;
    if (column === "status") return <td>{statusLabel(item).length ? statusLabel(item).map((label) => <span key={label} className="status-badge is-inactive">{label}</span>) : <span className="status-badge is-active">Đang dùng</span>}</td>;
    return <td className="row-actions"><button type="button" className="icon-button" aria-label={`Xem thẻ kho ${item.medicine.name}, lô ${item.lot.lotNumber}`} title="Xem thẻ kho" onClick={(event) => { event.stopPropagation(); void openCard(item); }}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v14H4z" /><path d="M8 9h8M8 13h8M8 17h4" /></svg></button></td>;
  }

  return <div className="stock-page">
    {error ? <p className="inline-error" role="alert">{error}</p> : null}
    <div className="section-heading stock-heading"><div><p className="eyebrow">QUẢN LÝ KHO</p><h1>Tồn kho</h1><p className="muted">Theo dõi số dư theo thuốc, số lô và tầng; chọn một dòng để mở thẻ kho.</p></div><span className="coming-badge">{total} dòng tồn</span></div>
    <section className="medicine-table-panel" aria-labelledby="stock-list-title"><div className="table-toolbar"><div><p className="eyebrow">TỒN HIỆN TẠI</p><h2 id="stock-list-title">Số dư theo vị trí</h2></div><div className="table-filters"><label className="sr-only" htmlFor="stock-search">Tìm tồn kho</label><input id="stock-search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void load(1); }} placeholder="Tìm thuốc, số lô, tầng" /><button type="button" className="search-button" onClick={() => void load(1)}>Tìm kiếm</button></div></div>
      {loading ? <div className="table-empty">Đang tải tồn kho…</div> : items.length === 0 ? <div className="table-empty"><strong>Không có dòng tồn phù hợp</strong><span>Thử đổi bộ lọc để xem dữ liệu khác.</span>{renderPagination()}</div> : <div className="table-wrap"><table><colgroup>{columnOrder.map((column) => <col key={column} style={{ width: columnWidths[column] }} />)}</colgroup><thead><tr>{columnOrder.map((column) => <th key={column} draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; setDraggedColumn(column); }} onDragEnd={() => setDraggedColumn(null)} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={() => reorderColumn(column)} className={draggedColumn === column ? "is-dragging" : ""} title="Kéo để đổi vị trí cột">{labels[column]}<span className="column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${labels[column]}`} onPointerDown={(event) => resizeColumn(event, column)} /></th>)}</tr></thead><tbody>{items.map((item) => <Fragment key={item.id}><tr tabIndex={0} aria-selected={selected?.id === item.id} className={selected?.id === item.id ? "is-selected" : ""} onClick={() => void openCard(item)} onKeyDown={(event) => selectWithKeyboard(event, item)}>{columnOrder.map((column) => <Fragment key={column}>{renderCell(item, column)}</Fragment>)}</tr></Fragment>)}</tbody></table><p className="table-hint">Chọn dòng để mở thẻ kho; kéo tiêu đề để đổi vị trí cột; kéo mép phải để chỉnh độ rộng.</p>{renderPagination()}</div>}
    </section>
    {selected ? <section className="medicine-table-panel stock-card-panel" aria-labelledby="stock-card-title"><div className="panel-heading"><div><p className="eyebrow">THẺ KHO</p><h2 id="stock-card-title">{selected.medicine.name} · Lô {selected.lot.lotNumber}</h2><p className="table-hint">Tầng {selected.location.level} · {selected.location.code} · Số dư hiện tại: {formatNumber(card?.stock.qtyOnHand ?? selected.qtyOnHand)} {selected.medicine.unitBase}</p></div><button type="button" className="secondary-button" onClick={closeCard}>Đóng</button></div>{cardLoading ? <div className="table-empty">Đang tải thẻ kho…</div> : cardError ? <p className="inline-error" role="alert">{cardError}</p> : card ? <><div className="stock-card-context">{statusLabel(card.stock).map((label) => <span key={label} className="status-badge is-inactive">{label}</span>)}{statusLabel(card.stock).length === 0 ? <span className="status-badge is-active">Thuốc và vị trí đang dùng</span> : null}</div>{card.items.length === 0 ? <div className="table-empty"><strong>Chưa có bút toán</strong><span>Dòng tồn này chưa có lịch sử biến động trong ledger.</span></div> : <div className="table-wrap"><table className="stock-card-table"><thead><tr><th>Thời gian</th><th>Loại biến động</th><th>Số lượng thay đổi</th><th>Người thực hiện</th></tr></thead><tbody>{card.items.map((entry) => <tr key={entry.id}><td>{formatDateTime(entry.performedAt)}</td><td><span className={`status-badge ${entry.type === "NHAP" ? "is-active" : "is-inactive"}`}>{entry.type === "NHAP" ? "Nhập" : "Xuất"}</span></td><td>{entry.qtyDelta > 0 ? "+" : ""}{formatNumber(entry.qtyDelta)} {selected.medicine.unitBase}</td><td>{entry.performedBy}</td></tr>)}</tbody></table><p className="table-hint">Thẻ kho chỉ đọc lịch sử append-only của đúng thuốc, lô và vị trí đã chọn.</p>{card.totalPages > 1 ? <div className="table-pagination"><span>Hiển thị {card.items.length} / {card.total} bút toán</span><div><button type="button" className="secondary-button compact-button" onClick={() => void openCard(selected, card.page - 1)} disabled={card.page <= 1 || cardLoading}>Trước</button><span className="page-indicator">Trang {card.page} / {card.totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void openCard(selected, card.page + 1)} disabled={card.page >= card.totalPages || cardLoading}>Sau</button></div></div> : null}</div>}</> : null}</section> : null}
  </div>;
}
