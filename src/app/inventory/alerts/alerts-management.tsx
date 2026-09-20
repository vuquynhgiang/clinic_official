"use client";

import Link from "next/link";
import { useState } from "react";

type ExpiryAlert = { kind: "EXPIRY"; id: string; medicineId: string; medicineName: string; unitBase: "Hộp" | "Cái" | "Vỉ"; lotId: string; lotNumber: string; expiryDate: string; daysUntilExpiry: number; severity: "EXPIRED" | "TODAY" | "WITHIN_30" | "WITHIN_60" | "WITHIN_90"; severityLabel: string; qtyOnHand: number; locations: Array<{ id: string; code: string; qtyOnHand: number }>; acknowledged: boolean };
type LowStockAlert = { kind: "LOW_STOCK"; id: string; medicineId: string; medicineName: string; unitBase: "Hộp" | "Cái" | "Vỉ"; qtyOnHand: number; reorderThreshold: number; medicineActive: boolean };
type AlertResult = { clinicDate: string; generatedAt: string; expiryAlerts: ExpiryAlert[]; lowStockAlerts: LowStockAlert[]; total: number };

const severityClass: Record<ExpiryAlert["severity"], string> = { EXPIRED: "is-danger", TODAY: "is-danger", WITHIN_30: "is-warning", WITHIN_60: "is-warning", WITHIN_90: "is-info" };

function expiryText(days: number) { if (days < 0) return `Đã quá ${Math.abs(days)} ngày`; if (days === 0) return "Hết hạn hôm nay"; return `Còn ${days} ngày`; }
const CLINIC_TIME_ZONE = "Asia/Ho_Chi_Minh";
function formatDate(value: string) { return new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short" }).format(new Date(`${value}T00:00:00.000Z`)); }
function formatTimestamp(value: string) { return new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }

export function AlertsManagement({ initial, initialError = "" }: { initial: AlertResult | null; initialError?: string }) {
  const [result, setResult] = useState(initial);
  const [tab, setTab] = useState<"expiry" | "low">("expiry");
  const [error, setError] = useState(initialError);
  const [acknowledging, setAcknowledging] = useState("");
  const [retrying, setRetrying] = useState(false);

  async function retryInitialQuery() {
    setRetrying(true); setError("");
    try {
      const response = await fetch("/api/inventory/alerts");
      const body = await response.json() as AlertResult & { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải cảnh báo.");
      setResult(body);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể tải cảnh báo."); }
    finally { setRetrying(false); }
  }

  async function acknowledge(alert: ExpiryAlert) {
    setAcknowledging(alert.id);
    setError("");
    try {
      const response = await fetch("/api/inventory/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lotId: alert.lotId, severity: alert.severity }) });
      if (!response.ok) { const body = await response.json() as { error?: { message?: string } }; throw new Error(body.error?.message ?? "Không thể đánh dấu cảnh báo."); }
      setResult((current) => current ? ({ ...current, expiryAlerts: current.expiryAlerts.map((item) => item.id === alert.id ? { ...item, acknowledged: true } : item) }) : current);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể đánh dấu cảnh báo."); }
    finally { setAcknowledging(""); }
  }

  if (!result) return <div className="inventory-workspace alerts-page"><div className="workspace-toolbar"><div><p className="eyebrow">CẢNH BÁO TỒN KHO</p><h1>Hạn dùng và tồn thấp</h1><p className="field-hint">Không thể tải dữ liệu cảnh báo.</p></div><Link className="secondary-button" href="/reports">Báo cáo tồn</Link></div><p className="inline-error" role="alert">{error || "Không thể tải cảnh báo."}</p><button type="button" className="primary-button" onClick={() => void retryInitialQuery()} disabled={retrying}>{retrying ? "Đang thử lại…" : "Thử lại"}</button></div>;

  return <div className="inventory-workspace alerts-page">
    <div className="workspace-toolbar"><div><p className="eyebrow">CẢNH BÁO TỒN KHO</p><h1>Hạn dùng và tồn thấp</h1><p className="field-hint">Ngày phòng khám: {formatDate(result.clinicDate)} · Cập nhật {formatTimestamp(result.generatedAt)}</p></div><Link className="secondary-button" href="/reports">Báo cáo tồn</Link></div>
    {error ? <p className="inline-error" role="alert">{error}</p> : null}
    <div className="alert-summary-grid"><div className="alert-summary-card"><span>Lô cần xử lý</span><strong>{result.expiryAlerts.length}</strong><small>Chỉ tính lô còn tồn và có hạn trong 90 ngày</small></div><div className="alert-summary-card"><span>Thuốc tồn thấp</span><strong>{result.lowStockAlerts.length}</strong><small>Tổng theo mọi lô và vị trí</small></div></div>
    <section className="medicine-table-panel">
      <div className="stock-tabs" role="tablist" aria-label="Loại cảnh báo"><button type="button" role="tab" aria-selected={tab === "expiry"} className={`stock-tab${tab === "expiry" ? " is-active" : ""}`} onClick={() => setTab("expiry")}>Hạn dùng ({result.expiryAlerts.length})</button><button type="button" role="tab" aria-selected={tab === "low"} className={`stock-tab${tab === "low" ? " is-active" : ""}`} onClick={() => setTab("low")}>Tồn thấp ({result.lowStockAlerts.length})</button></div>
      {tab === "expiry" ? <ExpiryTable items={result.expiryAlerts} acknowledging={acknowledging} onAcknowledge={acknowledge} /> : <LowStockTable items={result.lowStockAlerts} />}
    </section>
  </div>;
}

function ExpiryTable({ items, acknowledging, onAcknowledge }: { items: ExpiryAlert[]; acknowledging: string; onAcknowledge: (alert: ExpiryAlert) => void }) {
  if (items.length === 0) return <div className="table-empty"><strong>Không có lô cần cảnh báo</strong><span>Khi có tồn và hạn dùng trong 90 ngày, dữ liệu sẽ xuất hiện ở đây.</span></div>;
  return <div className="table-wrap"><table><caption className="sr-only">Cảnh báo hạn dùng</caption><thead><tr><th>Thuốc</th><th>Số lô</th><th>Hạn dùng</th><th>Trạng thái</th><th>Số lượng</th><th>Vị trí / thao tác</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><strong>{item.medicineName}</strong><small>{item.unitBase}</small></td><td>{item.lotNumber}</td><td>{formatDate(item.expiryDate)}</td><td><span className={`status-badge ${severityClass[item.severity]}`}>{item.severityLabel}</span><small>{expiryText(item.daysUntilExpiry)}</small></td><td>{item.qtyOnHand}</td><td><div className="table-actions">{item.locations.map((location) => <Link key={location.id} className="icon-action" href={`/inventory/stock?medicineId=${item.medicineId}&lotId=${item.lotId}&locationId=${location.id}&openCard=1`} aria-label={`Mở tồn ${item.medicineName}, lô ${item.lotNumber}, vị trí ${location.code}`} title={`Mở ${location.code}`}>↗ {location.code}</Link>)}{item.acknowledged ? <span className="status-badge is-active">Đã xem</span> : <button type="button" className="secondary-button compact-button" onClick={() => onAcknowledge(item)} disabled={acknowledging === item.id}>{acknowledging === item.id ? "Đang lưu…" : "Đã xem"}</button>}</div></td></tr>)}</tbody></table></div>;
}

function LowStockTable({ items }: { items: LowStockAlert[] }) {
  if (items.length === 0) return <div className="table-empty"><strong>Không có thuốc tồn thấp</strong><span>Ngưỡng tồn bằng 0 không tạo cảnh báo.</span></div>;
  return <div className="table-wrap"><table><caption className="sr-only">Cảnh báo tồn thấp</caption><thead><tr><th>Thuốc</th><th>Tồn hiện tại</th><th>Ngưỡng tồn</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><strong>{item.medicineName}</strong><small>{item.unitBase}</small></td><td>{item.qtyOnHand}</td><td>{item.reorderThreshold}</td><td><span className={`status-badge ${item.medicineActive ? "is-warning" : "is-inactive"}`}>{item.medicineActive ? "Dưới ngưỡng" : "Thuốc ngừng dùng"}</span></td><td><Link className="icon-action" href={`/inventory/stock?medicineId=${item.medicineId}&view=product&openCard=1`} aria-label={`Mở tồn và thẻ kho ${item.medicineName}`} title="Mở tồn và thẻ kho">↗</Link></td></tr>)}</tbody></table></div>;
}
