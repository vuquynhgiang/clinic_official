"use client";

import { Fragment, useEffect, useMemo, useState, useSyncExternalStore, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";

type LocationOption = { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
type ReportItem = { id: string; medicineId: string; medicineName: string; unitBase: "Hộp" | "Cái" | "Vỉ"; medicineActive: boolean; lotId: string; lotNumber: string; expiryDate: string | null; daysUntilExpiry: number | null; locationId: string; locationCode: string; locationActive: boolean; qtyOnHand: number; status: "ACTIVE" | "INACTIVE" | "LOW_STOCK" | "EXPIRING" | "EXPIRED" | "ZERO_STOCK"; updatedAt: string };
type ReportResult = { clinicDate: string; generatedAt: string; filters: { medicineId?: string; lotId?: string; location?: string; locationId?: string; status: string; from?: string; to?: string }; items: ReportItem[]; totalRows: number; totalQty: number; page: number; pageSize: number; totalPages: number; selectors: { medicines: Array<{ id: string; name: string; unitBase: ReportItem["unitBase"] }>; lots: Array<{ id: string; lotNumber: string; medicineId: string }>; locations: LocationOption[] } };
type Column = "medicine" | "lot" | "expiry" | "location" | "quantity" | "status" | "updatedAt" | "actions";

const columns: Column[] = ["medicine", "lot", "expiry", "location", "quantity", "status", "updatedAt", "actions"];
const labels: Record<Column, string> = { medicine: "Thuốc", lot: "Số lô", expiry: "Hạn dùng", location: "Vị trí", quantity: "Số lượng", status: "Trạng thái", updatedAt: "Cập nhật", actions: "Thao tác" };
const defaultWidths: Record<Column, number> = { medicine: 240, lot: 150, expiry: 140, location: 170, quantity: 120, status: 150, updatedAt: 180, actions: 110 };

const CLINIC_TIME_ZONE = "Asia/Ho_Chi_Minh";
function formatDate(value: string | null) { return value ? new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short" }).format(new Date(`${value}T00:00:00.000Z`)) : "—"; }
function formatTimestamp(value: string) { return new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function statusLabel(status: ReportItem["status"]) { return { ACTIVE: "Đang dùng", INACTIVE: "Không hoạt động", LOW_STOCK: "Dưới ngưỡng", EXPIRING: "Sắp hết hạn", EXPIRED: "Quá hạn", ZERO_STOCK: "Hết tồn" }[status]; }
function statusClass(status: ReportItem["status"]) { return { ACTIVE: "is-active", INACTIVE: "is-inactive", LOW_STOCK: "is-warning", EXPIRING: "is-warning", EXPIRED: "is-danger", ZERO_STOCK: "is-neutral" }[status]; }
function queryString(filters: Record<string, string | undefined>) { const params = new URLSearchParams(); Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); }); return params.toString(); }

let tablePreferenceSnapshot: string | null = null;
function getTablePreferenceSnapshot() { if (tablePreferenceSnapshot === null) { try { tablePreferenceSnapshot = typeof window === "undefined" ? "" : window.localStorage.getItem("thclinic.reports.stock.table") ?? ""; } catch { tablePreferenceSnapshot = ""; } } return tablePreferenceSnapshot; }
function subscribeTablePreference(callback: () => void) { window.addEventListener("storage", callback); return () => window.removeEventListener("storage", callback); }
function useTablePreferences() {
  const stored = useSyncExternalStore(subscribeTablePreference, getTablePreferenceSnapshot, () => "");
  const saved = useMemo(() => { try { const value = stored ? JSON.parse(stored) as { order?: Column[]; widths?: Partial<Record<Column, number>> } : {}; const validOrder = value.order && value.order.length === columns.length && new Set(value.order).size === columns.length && value.order.every((column) => columns.includes(column)); const widths = Object.fromEntries(columns.map((column) => { const candidate = Number(value.widths?.[column]); return [column, Number.isFinite(candidate) ? Math.max(96, Math.min(480, candidate)) : defaultWidths[column]]; })); return { order: validOrder ? value.order! : columns, widths }; } catch { return { order: columns, widths: defaultWidths }; } }, [stored]);
  const [customOrder, setCustomOrder] = useState<Column[] | null>(null);
  const [customWidths, setCustomWidths] = useState<Partial<Record<Column, number>> | null>(null);
  const order = customOrder ?? saved.order;
  const widths = useMemo(() => ({ ...saved.widths, ...customWidths }), [customWidths, saved.widths]);
  useEffect(() => { try { window.localStorage.setItem("thclinic.reports.stock.table", JSON.stringify({ order, widths })); } catch { /* Preference hỏng không được chặn báo cáo. */ } }, [order, widths]);
  function move(source: Column, target: Column) { if (source === target) return; setCustomOrder((current) => { const next = [...(current ?? order)]; const from = next.indexOf(source); const to = next.indexOf(target); next.splice(from, 1); next.splice(to, 0, source); return next; }); }
  function setWidth(column: Column, value: number) { setCustomWidths((current) => ({ ...(current ?? {}), [column]: Math.max(96, Math.min(480, value)) })); }
  function startResize(event: ReactPointerEvent<HTMLSpanElement>, column: Column) { event.stopPropagation(); const startX = event.clientX; const startWidth = widths[column] ?? defaultWidths[column]; const movePointer = (next: PointerEvent) => setWidth(column, startWidth + next.clientX - startX); const stopPointer = () => { window.removeEventListener("pointermove", movePointer); window.removeEventListener("pointerup", stopPointer); }; window.addEventListener("pointermove", movePointer); window.addEventListener("pointerup", stopPointer); }
  return { order, widths, move, startResize };
}

export function StockReportManagement({ initial, initialError = "" }: { initial: ReportResult | null; initialError?: string }) {
  const [result, setResult] = useState(initial);
  const [medicineId, setMedicineId] = useState(initial?.filters.medicineId ?? "");
  const [lotId, setLotId] = useState(initial?.filters.lotId ?? "");
  const [location, setLocation] = useState(initial?.filters.location ?? "");
  const [status, setStatus] = useState(initial?.filters.status ?? "ALL");
  const [from, setFrom] = useState(initial?.filters.from ?? "");
  const [to, setTo] = useState(initial?.filters.to ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);
  const [exporting, setExporting] = useState(false);
  const preferences = useTablePreferences();
  const csvHref = useMemo(() => `/api/inventory/reports/stock?${queryString({ medicineId, lotId, location, status, from, to, page: "1", pageSize: "100", format: "csv" })}`, [from, location, lotId, medicineId, status, to]);

  async function load(page = 1) {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/inventory/reports/stock?${queryString({ medicineId, lotId, location, status, from, to, page: String(page), pageSize: "20" })}`);
      const body = await response.json() as ReportResult & { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải báo cáo tồn kho.");
      setResult(body);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể tải báo cáo tồn kho."); }
    finally { setLoading(false); }
  }

  async function retryInitialQuery() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/inventory/reports/stock");
      const body = await response.json() as ReportResult & { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải báo cáo tồn kho.");
      setResult(body);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể tải báo cáo tồn kho."); }
    finally { setLoading(false); }
  }

  async function exportCsv() {
    setExporting(true); setError("");
    try {
      const response = await fetch(csvHref);
      if (!response.ok) {
        const body = await response.json() as { error?: { message?: string } };
        throw new Error(body.error?.message ?? "Không thể xuất CSV báo cáo tồn kho.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `thclinic-stock-${result?.clinicDate ?? "report"}.csv`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể xuất CSV báo cáo tồn kho."); }
    finally { setExporting(false); }
  }

  function renderCell(item: ReportItem, column: Column) {
    if (column === "medicine") return <td><strong>{item.medicineName}</strong><small>{item.unitBase}</small></td>;
    if (column === "lot") return <td>{item.lotNumber}</td>;
    if (column === "expiry") return <td>{formatDate(item.expiryDate)}{item.daysUntilExpiry !== null ? <small>{item.daysUntilExpiry < 0 ? `Đã quá ${Math.abs(item.daysUntilExpiry)} ngày` : item.daysUntilExpiry === 0 ? "Hết hạn hôm nay" : `Còn ${item.daysUntilExpiry} ngày`}</small> : null}</td>;
    if (column === "location") return <td><strong>{item.locationCode}</strong><small>{item.locationActive ? "Đang hoạt động" : "Đã ngừng dùng"}</small></td>;
    if (column === "quantity") return <td>{item.qtyOnHand}</td>;
    if (column === "status") return <td><span className={`status-badge ${statusClass(item.status)}`}>{statusLabel(item.status)}</span></td>;
    if (column === "actions") return <td><Link className="icon-action" href={`/inventory/stock?medicineId=${item.medicineId}&lotId=${item.lotId}&locationId=${item.locationId}&openCard=1`} aria-label={`Mở tồn ${item.medicineName}, lô ${item.lotNumber}, vị trí ${item.locationCode}`} title="Mở tồn và thẻ kho">↗</Link></td>;
    return <td>{formatTimestamp(item.updatedAt)}</td>;
  }

  function onDrop(event: DragEvent<HTMLTableCellElement>, target: Column) { const source = event.dataTransfer.getData("text/plain") as Column; if (columns.includes(source) && columns.includes(target)) preferences.move(source, target); }

  if (!result) return <div className="inventory-workspace report-page"><div className="workspace-toolbar"><div><p className="eyebrow">BÁO CÁO TỒN KHO</p><h1>Tồn hiện tại và thẻ kho</h1><p className="field-hint">Không thể tải dữ liệu báo cáo.</p></div></div><p className="inline-error" role="alert">{error || "Không thể tải báo cáo tồn kho."}</p><button type="button" className="primary-button" onClick={() => void retryInitialQuery()} disabled={loading}>{loading ? "Đang thử lại…" : "Thử lại"}</button></div>;

  return <div className="inventory-workspace report-page">
    <div className="workspace-toolbar"><div><p className="eyebrow">BÁO CÁO TỒN KHO</p><h1>Tồn hiện tại và thẻ kho</h1><p className="field-hint">Ngày phòng khám: {formatDate(result.clinicDate)} · Tạo lúc {formatTimestamp(result.generatedAt)}</p></div><button type="button" className="primary-button" onClick={() => void exportCsv()} disabled={exporting}>{exporting ? "Đang xuất…" : "Xuất CSV"}</button></div>
    <section className="medicine-table-panel report-filter-panel"><div className="table-filters report-filters"><label>Thuốc<select value={medicineId} onChange={(event) => setMedicineId(event.target.value)}><option value="">Tất cả thuốc</option>{result.selectors.medicines.map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name}</option>)}</select></label><label>Lô thuốc<select value={lotId} onChange={(event) => setLotId(event.target.value)}><option value="">Tất cả lô</option>{result.selectors.lots.map((lot) => <option key={lot.id} value={lot.id}>{lot.lotNumber}</option>)}</select></label><label>Vị trí / mã quét<input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="LOC:<id> hoặc UUID" /></label><label>Trạng thái<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="ALL">Tất cả</option><option value="ACTIVE">Đang dùng</option><option value="LOW_STOCK">Dưới ngưỡng</option><option value="EXPIRING">Sắp hết hạn</option><option value="EXPIRED">Quá hạn</option><option value="ZERO_STOCK">Hết tồn</option><option value="INACTIVE">Không hoạt động</option></select></label><label>Từ ngày<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>Đến ngày<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><button type="button" className="primary-button" onClick={() => void load(1)} disabled={loading}>{loading ? "Đang tải…" : "Lọc báo cáo"}</button></div></section>
    {error ? <p className="inline-error" role="alert">{error}</p> : null}
    <section className="medicine-table-panel"><div className="report-total-bar"><span>{result.totalRows} dòng tồn</span><strong>Tổng tồn: {result.totalQty}</strong><span>Điều kiện lọc được ghi trong file CSV</span></div><div className="table-wrap"><table><colgroup>{preferences.order.map((column) => <col key={column} style={{ width: preferences.widths[column] }} />)}</colgroup><thead><tr>{preferences.order.map((column) => <th key={column} draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", column)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => onDrop(event, column)}>{labels[column]}<span className="column-resize-hint" role="separator" tabIndex={0} onPointerDown={(event) => preferences.startResize(event, column)}>⋮</span></th>)}</tr></thead><tbody>{result.items.map((item) => <tr key={item.id}>{preferences.order.map((column) => <Fragment key={column}>{renderCell(item, column)}</Fragment>)}</tr>)}</tbody></table>{result.items.length === 0 ? <div className="table-empty"><strong>Không có dòng tồn phù hợp</strong><span>Thử đổi bộ lọc hoặc quét lại mã vị trí đang hoạt động.</span></div> : null}<p className="table-hint">Kéo tiêu đề để đổi vị trí cột; kéo mép phải để chỉnh độ rộng. Bấm biểu tượng để mở tồn và thẻ kho.</p><div className="table-pagination"><span>Hiển thị {result.items.length} / {result.totalRows} dòng</span><div><button type="button" className="secondary-button compact-button" onClick={() => void load(result.page - 1)} disabled={result.page <= 1 || loading}>Trước</button><span className="page-indicator">Trang {result.page} / {result.totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void load(result.page + 1)} disabled={result.page >= result.totalPages || loading}>Sau</button></div></div></div></section>
  </div>;
}
