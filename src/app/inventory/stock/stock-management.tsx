"use client";

import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

type LocationOption = { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
type ProductStockItem = { scope: "product"; id: string; medicineId: string; qtyOnHand: number; updatedAt: string; medicine: { id: string; name: string; unitBase: "Hộp" | "Cái" | "Vỉ"; active: boolean }; status: { medicineActive: boolean } };
type LocationStockItem = { scope: "location"; id: string; medicineId: string; lotId: string; locationId: string; qtyOnHand: number; updatedAt: string; medicine: { id: string; name: string; unitBase: "Hộp" | "Cái" | "Vỉ"; active: boolean }; lot: { id: string; lotNumber: string; expiredDate: string | null }; location: LocationOption; status: { medicineActive: boolean; locationActive: boolean } };
type StockItem = ProductStockItem | LocationStockItem;
type CardEntry = { id: string; type: "NHAP" | "XUAT" | "DIEU_CHINH" | "CHUYEN_VI_TRI" | "HUY" | "TRA_NHA_CUNG_CAP"; medicineId: string; lotId: string; locationId: string; qtyDelta: number; reason: string | null; isReversal: boolean; performedBy: string; performedAt: string; lot: { id: string; lotNumber: string; expiredDate: string | null }; location: LocationOption };
type StockCard = { scope: "product" | "location"; stock: StockItem; items: CardEntry[]; page: number; pageSize: number; total: number; totalPages: number };
type View = "product" | "location";
type Column = string;

const productColumns = ["medicine", "quantity", "unit", "status", "actions"];
const locationColumns = ["medicine", "lot", "expiry", "location", "unit", "quantity", "status", "actions"];
const cardColumns = ["time", "type", "lot", "location", "quantity", "performer"];
const labels: Record<string, string> = { medicine: "Thuốc", lot: "Số lô", expiry: "Hạn dùng", location: "Vị trí", unit: "Đơn vị cơ sở", quantity: "Số lượng", status: "Trạng thái", actions: "Thao tác", time: "Thời gian", type: "Loại biến động", performer: "Tên" };
const productDefaultWidths: Record<string, number> = { medicine: 300, quantity: 150, unit: 150, status: 230, actions: 120 };
const locationDefaultWidths: Record<string, number> = { medicine: 220, lot: 150, expiry: 130, location: 180, unit: 130, quantity: 110, status: 190, actions: 110 };
const cardDefaultWidths: Record<string, number> = { time: 180, type: 150, lot: 190, location: 180, quantity: 140, performer: 180 };

function readPreference<T>(key: string, fallback: T): T { if (typeof window === "undefined") return fallback; try { const value = window.localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; } }
function writePreference(key: string, value: unknown) { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Không làm mất thao tác khi trình duyệt chặn storage. */ } }
function clampWidth(value: number, fallback: number) { return Math.max(96, Math.min(480, Number.isFinite(value) ? value : fallback)); }
function formatDate(value: string | null) { return value ? new Date(value).toLocaleDateString("vi-VN") : "—"; }
function formatDateTime(value: string) { return new Date(value).toLocaleString("vi-VN"); }
function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function movementLabel(type: CardEntry["type"], isReversal: boolean, qtyDelta: number) { if (isReversal) return type === "CHUYEN_VI_TRI" ? "Hoàn tác chuyển vị trí" : type === "HUY" ? "Hoàn tác hủy thuốc" : "Hoàn tác trả nhà cung cấp"; return type === "NHAP" ? "Nhập (+)" : type === "XUAT" ? "Xuất (-)" : type === "DIEU_CHINH" ? "Điều chỉnh (+/-)" : type === "CHUYEN_VI_TRI" ? `Chuyển vị trí (${qtyDelta > 0 ? "+" : "-"})` : type === "HUY" ? "Hủy thuốc (-)" : "Trả nhà cung cấp (-)"; }
function movementClass(type: CardEntry["type"], isReversal: boolean, qtyDelta: number) { if (isReversal) return "is-adjustment"; if (type === "DIEU_CHINH") return "is-adjustment"; return qtyDelta > 0 ? "is-active" : "is-inactive"; }
function productStatusLabels(item: ProductStockItem) { return item.status.medicineActive ? [] : ["Thuốc ngừng dùng"]; }
function locationStatusLabels(item: LocationStockItem) { const result: string[] = []; if (!item.status.medicineActive) result.push("Thuốc ngừng dùng"); if (!item.status.locationActive) result.push("Vị trí ngừng dùng"); return result; }

function useTablePreferences(storageKey: string, columns: string[], defaults: Record<string, number>) {
  const [order, setOrder] = useState(columns);
  const [widths, setWidths] = useState(defaults);
  const [dragged, setDragged] = useState<string | null>(null);
  const widthsRef = useRef(widths);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedOrder = readPreference<unknown>(`${storageKey}.order`, null);
      if (Array.isArray(savedOrder) && savedOrder.length === columns.length && new Set(savedOrder).size === columns.length && savedOrder.every((column) => columns.includes(String(column)))) setOrder(savedOrder.map(String));
      const savedWidths = readPreference<Partial<Record<string, number>> | null>(`${storageKey}.widths`, {});
      const persistedWidths = savedWidths ?? {};
      setWidths(Object.fromEntries(columns.map((column) => [column, clampWidth(Number(persistedWidths[column]), defaults[column])])));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [columns, defaults, storageKey]);
  useEffect(() => { widthsRef.current = widths; }, [widths]);
  function reorder(target: string) { if (!dragged || dragged === target) return; const next = [...order]; const from = next.indexOf(dragged); const to = next.indexOf(target); next.splice(from, 1); next.splice(to, 0, dragged); setOrder(next); writePreference(`${storageKey}.order`, next); setDragged(null); }
  function resize(event: ReactPointerEvent<HTMLSpanElement>, column: string) { event.preventDefault(); event.stopPropagation(); const startX = event.clientX; const startWidth = widthsRef.current[column]; const move = (moveEvent: globalThis.PointerEvent) => { const next = { ...widthsRef.current, [column]: clampWidth(startWidth + moveEvent.clientX - startX, defaults[column]) }; widthsRef.current = next; setWidths(next); }; const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); writePreference(`${storageKey}.widths`, widthsRef.current); }; window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); }
  return { order, widths, dragged, setDragged, reorder, resize };
}

function ColumnHeader({ column, preferences }: { column: Column; preferences: ReturnType<typeof useTablePreferences> }) {
  return <th draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; preferences.setDragged(column); }} onDragEnd={() => preferences.setDragged(null)} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={() => preferences.reorder(column)} className={preferences.dragged === column ? "is-dragging" : ""} title="Kéo để đổi vị trí cột">{labels[column]}<span className="column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${labels[column]}`} onPointerDown={(event) => preferences.resize(event, column)} /></th>;
}

export function StockManagement({ initialItems, initialView = "product", initialSearch = "", initialOpenCard = false, initialLocationId = "", initialTotal, initialTotalPages, locations }: { initialItems: StockItem[]; initialView?: View; initialSearch?: string; initialOpenCard?: boolean; initialLocationId?: string; initialTotal: number; initialTotalPages: number; locations: LocationOption[] }) {
  const [view, setView] = useState<View>(initialView);
  const [items, setItems] = useState<StockItem[]>(initialItems);
  const [search, setSearch] = useState(initialSearch);
  const [locationId, setLocationId] = useState(initialLocationId);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<StockItem | null>(null);
  const [card, setCard] = useState<StockCard | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [cardError, setCardError] = useState("");
  const productPreferences = useTablePreferences("thclinic.stock.product", productColumns, productDefaultWidths);
  const locationPreferences = useTablePreferences("thclinic.stock.location", locationColumns, locationDefaultWidths);
  const cardPreferences = useTablePreferences("thclinic.stock.card", cardColumns, cardDefaultWidths);
  const cardRequestRef = useRef(0);
  const stockRequestRef = useRef(0);

  async function load(targetView: View, targetPage: number, targetSearch = search, targetLocationId = locationId) {
    const requestId = ++stockRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ view: targetView, page: String(targetPage), pageSize: "10" });
      if (targetSearch.trim()) params.set("search", targetSearch.trim());
      if (targetView === "location" && targetLocationId) params.set("locationId", targetLocationId);
      const response = await fetch(`/api/inventory/stock?${params}`);
      const body = await response.json() as { items?: StockItem[]; page?: number; total?: number; totalPages?: number; error?: { message?: string } };
      if (requestId !== stockRequestRef.current) return;
      if (!response.ok) { setError(body.error?.message ?? "Không thể tải tồn kho."); return; }
      const resolvedTotalPages = Math.max(1, body.totalPages ?? 1);
      if (targetPage > resolvedTotalPages) { await load(targetView, resolvedTotalPages, targetSearch, targetLocationId); return; }
      setItems(body.items ?? []); setPage(body.page ?? targetPage); setTotal(body.total ?? 0); setTotalPages(resolvedTotalPages); setError("");
    } catch { if (requestId === stockRequestRef.current) setError("Không thể kết nối để tải tồn kho."); }
    finally { if (requestId === stockRequestRef.current) setLoading(false); }
  }

  async function openProductCard(item: ProductStockItem, targetPage = 1) {
    if (targetPage === 1 && selected?.medicineId === item.medicineId && (card || cardLoading)) { closeCard(); return; }
    const requestId = ++cardRequestRef.current;
    setSelected(item); if (targetPage === 1) setCard(null); setCardError(""); setCardLoading(true);
    try {
      const params = new URLSearchParams({ medicineId: item.medicineId, page: String(targetPage), pageSize: "20" });
      const response = await fetch(`/api/inventory/stock/card?${params}`);
      const body = await response.json() as StockCard & { error?: { message?: string } };
      if (requestId !== cardRequestRef.current) return;
      if (!response.ok) { setCardError(body.error?.message ?? "Không thể tải thẻ kho."); return; }
      setCard(body); setCardError("");
    } catch { if (requestId === cardRequestRef.current) setCardError("Không thể kết nối để tải thẻ kho."); }
    finally { if (requestId === cardRequestRef.current) setCardLoading(false); }
  }

  async function openLocationCard(item: LocationStockItem, targetPage = 1) {
    if (targetPage === 1 && selected?.id === item.id && (card || cardLoading)) { closeCard(); return; }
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

  function closeCard() { cardRequestRef.current += 1; setSelected(null); setCard(null); setCardError(""); setCardLoading(false); }
  function selectView(nextView: View) { if (nextView === view) return; closeCard(); setView(nextView); setPage(1); void load(nextView, 1, search, nextView === "location" ? locationId : ""); }
  function selectLocation(nextLocationId: string) { setLocationId(nextLocationId); setPage(1); void load("location", 1, search, nextLocationId); }
  function selectWithKeyboard(event: KeyboardEvent<HTMLTableRowElement>, item: ProductStockItem) { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void openProductCard(item); } }
  function renderPagination() { return <div className="table-pagination"><span>Hiển thị {items.length} / {total} dòng</span><div><button type="button" className="secondary-button compact-button" onClick={() => void load(view, page - 1)} disabled={page <= 1 || loading}>Trước</button><span className="page-indicator">Trang {page} / {totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void load(view, page + 1)} disabled={page >= totalPages || loading}>Sau</button></div></div>; }
  function renderProductCell(item: ProductStockItem, column: Column) { if (column === "medicine") return <td><strong>{item.medicine.name}</strong>{!item.medicine.active ? <small>Thuốc ngừng dùng</small> : null}</td>; if (column === "quantity") return <td><strong>{formatNumber(item.qtyOnHand)}</strong></td>; if (column === "unit") return <td>{item.medicine.unitBase}</td>; if (column === "status") return <td>{productStatusLabels(item).length ? <span className="status-badge is-inactive">Thuốc ngừng dùng</span> : <span className="status-badge is-active">Đang dùng</span>}</td>; return <td className="row-actions"><button type="button" className="icon-button" aria-label={`${selected?.medicineId === item.medicineId && (card || cardLoading) ? "Đóng" : "Xem"} thẻ kho ${item.medicine.name}`} title={selected?.medicineId === item.medicineId && (card || cardLoading) ? "Đóng thẻ kho" : "Xem thẻ kho"} onClick={(event) => { event.stopPropagation(); void openProductCard(item); }}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v14H4z" /><path d="M8 9h8M8 13h8M8 17h4" /></svg></button></td>; }
  function renderLocationCell(item: LocationStockItem, column: Column) { if (column === "medicine") return <td><strong>{item.medicine.name}</strong>{!item.medicine.active ? <small>Thuốc ngừng dùng</small> : null}</td>; if (column === "lot") return <td>{item.lot.lotNumber}</td>; if (column === "expiry") return <td>{formatDate(item.lot.expiredDate)}</td>; if (column === "location") return <td><strong>Tầng {item.location.level}</strong><small>{item.location.code}</small></td>; if (column === "unit") return <td>{item.medicine.unitBase}</td>; if (column === "quantity") return <td><strong>{formatNumber(item.qtyOnHand)}</strong></td>; if (column === "actions") return <td className="row-actions"><button type="button" className="icon-button" aria-label={`${selected?.id === item.id && (card || cardLoading) ? "Đóng" : "Xem"} thẻ kho ${item.medicine.name} ${item.lot.lotNumber}`} title={selected?.id === item.id && (card || cardLoading) ? "Đóng thẻ kho" : "Xem thẻ kho"} onClick={(event) => { event.stopPropagation(); void openLocationCard(item); }}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v14H4z" /><path d="M8 9h8M8 13h8M8 17h4" /></svg></button></td>; const statuses = locationStatusLabels(item); return <td>{statuses.length ? statuses.map((label) => <span key={label} className="status-badge is-inactive">{label}</span>) : <span className="status-badge is-active">Đang dùng</span>}</td>; }
  function renderCardCell(item: StockItem, entry: CardEntry, column: Column) { if (column === "time") return <td>{formatDateTime(entry.performedAt)}</td>; if (column === "type") return <td><span className={`status-badge ${movementClass(entry.type, entry.isReversal, entry.qtyDelta)}`}>{movementLabel(entry.type, entry.isReversal, entry.qtyDelta)}</span>{entry.reason ? <small>Lý do: {entry.reason}</small> : null}</td>; if (column === "lot") return <td><strong>{entry.lot.lotNumber}</strong><small>{formatDate(entry.lot.expiredDate)}</small></td>; if (column === "location") return <td><strong>Tầng {entry.location.level}</strong><small>{entry.location.code}</small></td>; if (column === "quantity") return <td>{entry.qtyDelta > 0 ? "+" : ""}{formatNumber(entry.qtyDelta)} {item.medicine.unitBase}</td>; return <td>{entry.performedBy}</td>; }
  function renderProductCard(item: ProductStockItem) { return <tr className="stock-card-inline-row"><td colSpan={productPreferences.order.length}><div className="stock-card-inline" role="region" aria-label={`Lịch sử xuất nhập ${item.medicine.name}`}>{cardLoading ? <div className="table-empty">Đang tải lịch sử {item.medicine.name}…</div> : cardError ? <p className="inline-error" role="alert">Không thể tải lịch sử {item.medicine.name}. {cardError}</p> : card ? card.items.length === 0 ? <div className="table-empty"><strong>Chưa có bút toán</strong><span>{item.medicine.name} chưa có lịch sử biến động trong ledger.</span></div> : <div className="table-wrap"><table className="stock-card-table"><caption className="sr-only">Lịch sử xuất nhập {item.medicine.name}</caption><colgroup>{cardPreferences.order.map((column) => <col key={column} style={{ width: cardPreferences.widths[column] }} />)}</colgroup><thead><tr>{cardPreferences.order.map((column) => <ColumnHeader key={column} column={column} preferences={cardPreferences} />)}</tr></thead><tbody>{card.items.map((entry) => <tr key={entry.id}>{cardPreferences.order.map((column) => <Fragment key={column}>{renderCardCell(item, entry, column)}</Fragment>)}</tr>)}</tbody></table><p className="table-hint">Thẻ kho chỉ đọc ledger append-only của toàn bộ thuốc.</p>{card.totalPages > 1 ? <div className="table-pagination"><span>Hiển thị {card.items.length} / {card.total} bút toán</span><div><button type="button" className="secondary-button compact-button" onClick={() => void openProductCard(item, card.page - 1)} disabled={card.page <= 1 || cardLoading}>Trước</button><span className="page-indicator">Trang {card.page} / {card.totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void openProductCard(item, card.page + 1)} disabled={card.page >= card.totalPages || cardLoading}>Sau</button></div></div> : null}</div> : null}</div></td></tr>; }
  function renderLocationCard(item: LocationStockItem) { return <tr className="stock-card-inline-row"><td colSpan={locationPreferences.order.length}><div className="stock-card-inline" role="region" aria-label={`Lịch sử xuất nhập ${item.medicine.name}, lô ${item.lot.lotNumber}, ${item.location.code}`}>{cardLoading ? <div className="table-empty">Đang tải lịch sử…</div> : cardError ? <p className="inline-error" role="alert">Không thể tải lịch sử. {cardError}</p> : card ? card.items.length === 0 ? <div className="table-empty"><strong>Chưa có bút toán</strong><span>Chưa có lịch sử biến động cho dòng tồn này.</span></div> : <div className="table-wrap"><table className="stock-card-table"><caption className="sr-only">Lịch sử xuất nhập</caption><colgroup>{cardPreferences.order.map((column) => <col key={column} style={{ width: cardPreferences.widths[column] }} />)}</colgroup><thead><tr>{cardPreferences.order.map((column) => <ColumnHeader key={column} column={column} preferences={cardPreferences} />)}</tr></thead><tbody>{card.items.map((entry) => <tr key={entry.id}>{cardPreferences.order.map((column) => <Fragment key={column}>{renderCardCell(item, entry, column)}</Fragment>)}</tr>)}</tbody></table><p className="table-hint">Thẻ kho chỉ đọc ledger append-only của dòng tồn này.</p>{card.totalPages > 1 ? <div className="table-pagination"><span>Hiển thị {card.items.length} / {card.total} bút toán</span><div><button type="button" className="secondary-button compact-button" onClick={() => void openLocationCard(item, card.page - 1)} disabled={card.page <= 1 || cardLoading}>Trước</button><span className="page-indicator">Trang {card.page} / {card.totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void openLocationCard(item, card.page + 1)} disabled={card.page >= card.totalPages || cardLoading}>Sau</button></div></div> : null}</div> : null}</div></td></tr>; }

  useEffect(() => {
    if (!initialOpenCard) return;
    const timer = window.setTimeout(() => {
      if (initialView === "location") {
        const item = initialItems.find((candidate): candidate is LocationStockItem => candidate.scope === "location");
        if (item) void openLocationCard(item);
      } else {
        const item = initialItems.find((candidate): candidate is ProductStockItem => candidate.scope === "product");
        if (item) void openProductCard(item);
      }
    }, 0);
    // Deep-link auto-open chỉ chạy một lần khi màn hình được mount.
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const preferences = view === "product" ? productPreferences : locationPreferences;
  return <div className="stock-page">
    {error ? <p className="inline-error" role="alert">{error}</p> : null}
    <section className="medicine-table-panel" aria-labelledby="stock-list-title">
      <div className="stock-tabs" role="tablist" aria-label="Phạm vi tồn kho"><button type="button" role="tab" aria-selected={view === "product"} className={`stock-tab${view === "product" ? " is-active" : ""}`} onClick={() => selectView("product")}>Tồn theo sản phẩm</button><button type="button" role="tab" aria-selected={view === "location"} className={`stock-tab${view === "location" ? " is-active" : ""}`} onClick={() => selectView("location")}>Tồn theo vị trí</button></div>
      <div className="table-toolbar"><div><p className="eyebrow">{view === "product" ? "TỔNG HỢP SẢN PHẨM" : "CHI TIẾT VỊ TRÍ"}</p><h2 id="stock-list-title">{view === "product" ? "Tổng tồn theo thuốc" : "Số dư theo lô và vị trí"}</h2></div><div className="table-filters"><label className="sr-only" htmlFor="stock-search">Tìm tồn kho</label><input id="stock-search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void load(view, 1); }} placeholder={view === "product" ? "Tìm theo tên thuốc" : "Tìm thuốc, số lô, tầng"} />{view === "location" ? <><label className="sr-only" htmlFor="stock-location">Lọc vị trí</label><select id="stock-location" value={locationId} onChange={(event) => selectLocation(event.target.value)}><option value="">Tất cả vị trí</option>{locations.map((location) => <option key={location.id} value={location.id}>Tầng {location.level} · {location.code}{location.active ? "" : " · Ngừng dùng"}</option>)}</select></> : null}<button type="button" className="search-button" onClick={() => void load(view, 1)}>Tìm kiếm</button></div></div>
      {loading ? <div className="table-empty">Đang tải tồn kho…</div> : items.length === 0 ? <div className="table-empty"><strong>Không có dòng tồn phù hợp</strong><span>Thử đổi bộ lọc để xem dữ liệu khác.</span>{renderPagination()}</div> : <div className="table-wrap"><table><colgroup>{preferences.order.map((column) => <col key={column} style={{ width: preferences.widths[column] }} />)}</colgroup><thead><tr>{preferences.order.map((column) => <ColumnHeader key={column} column={column} preferences={preferences} />)}</tr></thead><tbody>{view === "product" ? items.map((rawItem) => { const item = rawItem as ProductStockItem; return <Fragment key={item.id}><tr tabIndex={0} aria-selected={selected?.id === item.id} aria-expanded={selected?.id === item.id && Boolean(card || cardLoading)} className={selected?.id === item.id ? "is-selected" : ""} onClick={() => void openProductCard(item)} onKeyDown={(event) => selectWithKeyboard(event, item)}>{preferences.order.map((column) => <Fragment key={column}>{renderProductCell(item, column)}</Fragment>)}</tr>{selected?.id === item.id ? renderProductCard(item) : null}</Fragment>; }) : items.map((rawItem) => { const item = rawItem as LocationStockItem; return <Fragment key={item.id}><tr>{preferences.order.map((column) => <Fragment key={column}>{renderLocationCell(item, column)}</Fragment>)}</tr>{selected?.id === item.id ? renderLocationCard(item) : null}</Fragment>; })}</tbody></table><p className="table-hint">{view === "product" ? "Chọn dòng hoặc nút thẻ kho để mở/đóng lịch sử toàn bộ sản phẩm." : "Chọn biểu tượng thẻ kho để mở/đóng lịch sử dòng tồn."}</p>{renderPagination()}</div>}
    </section>
  </div>;
}
