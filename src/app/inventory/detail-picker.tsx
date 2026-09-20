"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { StockOption } from "./document-management";

type Column = "select" | "medicine" | "lot" | "expiry" | "location" | "unit" | "quantity";
const defaultOrder: Column[] = ["select", "medicine", "lot", "expiry", "location", "unit", "quantity"];
const labels: Record<Column, string> = { select: "Chọn", medicine: "Thuốc", lot: "Số lô", expiry: "Hạn dùng", location: "Vị trí", unit: "Đơn vị cơ sở", quantity: "Tồn hiện tại" };
const defaultWidths: Record<Column, number> = { select: 70, medicine: 240, lot: 140, expiry: 130, location: 190, unit: 130, quantity: 130 };

function formatDate(value: string | null) { if (!value) return "—"; const date = new Date(value); return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }).format(date); }
function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }

export function DetailPicker({ route, stockOptions, selectedIds, search, onSearchChange, onToggle, onConfirm, onClose }: { route: string; stockOptions: StockOption[]; selectedIds: string[]; search: string; onSearchChange: (value: string) => void; onToggle: (id: string) => void; onConfirm: () => void; onClose: () => void }) {
  const [order, setOrder] = useState<Column[]>(defaultOrder);
  const [widths, setWidths] = useState(defaultWidths);
  const [dragged, setDragged] = useState<Column | null>(null);
  const widthsRef = useRef(widths);
  const visible = useMemo(() => stockOptions.filter((stock) => (route === "count" || stock.qtyOnHand > 0) && `${stock.medicine.name} ${stock.lot.lotNumber} ${stock.location.code} tầng ${stock.location.level}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [route, search, stockOptions]);
  const allVisibleSelected = visible.length > 0 && visible.every((stock) => selectedIds.includes(stock.id));

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const savedOrder = JSON.parse(window.localStorage.getItem(`thclinic.inventory-detail-picker.${route}.order`) ?? "null") as unknown;
        if (Array.isArray(savedOrder) && savedOrder.length === defaultOrder.length && new Set(savedOrder).size === defaultOrder.length && savedOrder.every((column) => defaultOrder.includes(String(column) as Column))) setOrder(savedOrder as Column[]);
        const savedWidths = JSON.parse(window.localStorage.getItem(`thclinic.inventory-detail-picker.${route}.widths`) ?? "null") as Partial<Record<Column, number>> | null;
        if (savedWidths) setWidths(Object.fromEntries(defaultOrder.map((column) => [column, Math.max(96, Math.min(480, Number(savedWidths[column]) || defaultWidths[column]))])) as Record<Column, number>);
      } catch { /* Table preference is optional. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [route]);
  useEffect(() => { widthsRef.current = widths; }, [widths]);

  function move(target: Column) { if (!dragged || dragged === target || dragged === "select" || target === "select") return; const next = [...order]; const from = next.indexOf(dragged); const to = next.indexOf(target); next.splice(from, 1); next.splice(to, 0, dragged); setOrder(next); setDragged(null); try { window.localStorage.setItem(`thclinic.inventory-detail-picker.${route}.order`, JSON.stringify(next)); } catch { /* Optional. */ } }
  function resize(event: ReactPointerEvent<HTMLSpanElement>, column: Column) { event.preventDefault(); event.stopPropagation(); const startX = event.clientX; const startWidth = widthsRef.current[column]; let latest = widthsRef.current; const onMove = (next: PointerEvent) => { latest = { ...latest, [column]: Math.max(96, Math.min(480, startWidth + next.clientX - startX)) }; widthsRef.current = latest; setWidths(latest); }; const onStop = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onStop); try { window.localStorage.setItem(`thclinic.inventory-detail-picker.${route}.widths`, JSON.stringify(latest)); } catch { /* Optional. */ } }; window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onStop); }
  function toggleAll() { visible.forEach((stock) => { const checked = selectedIds.includes(stock.id); if (allVisibleSelected && checked) onToggle(stock.id); else if (!allVisibleSelected && !checked) onToggle(stock.id); }); }
  function cell(stock: StockOption, column: Column) { if (column === "select") return <td><input type="checkbox" checked={selectedIds.includes(stock.id)} onChange={() => onToggle(stock.id)} aria-label={`Chọn ${stock.medicine.name}, lô ${stock.lot.lotNumber}, ${stock.location.code}`} /></td>; if (column === "medicine") return <td><strong>{stock.medicine.name}</strong></td>; if (column === "lot") return <td>{stock.lot.lotNumber}</td>; if (column === "expiry") return <td>{formatDate(stock.lot.expiredDate)}</td>; if (column === "location") return <td><strong>Tầng {stock.location.level}</strong><small>{stock.location.code}</small></td>; if (column === "unit") return <td>{stock.medicine.unitBase}</td>; return <td><strong>{formatNumber(stock.qtyOnHand)}</strong></td>; }

  return <div className="modal-backdrop detail-picker-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="medicine-modal detail-picker-modal" role="dialog" aria-modal="true" aria-labelledby={`${route}-detail-picker-title`}><div className="panel-heading"><div><p className="eyebrow">CHỌN DETAIL</p><h2 id={`${route}-detail-picker-title`}>Chọn dòng tồn theo vị trí</h2><p className="field-hint">Chọn một hoặc nhiều dòng tồn, sau đó bấm OK để đưa vào phiếu.</p></div><button type="button" className="modal-close" aria-label="Đóng popup chọn detail" onClick={onClose}>×</button></div><div className="table-toolbar detail-picker-toolbar"><label className="field-wide">Tìm thuốc, số lô hoặc vị trí<input value={search} onChange={(event) => onSearchChange(event.target.value)} autoFocus placeholder="Tìm theo tên thuốc, số lô, tầng" /></label><span className="field-hint">Đã chọn {selectedIds.length} dòng</span></div>{visible.length ? <div className="table-wrap detail-picker-table"><table><colgroup>{order.map((column) => <col key={column} style={{ width: widths[column] }} />)}</colgroup><thead><tr>{order.map((column) => <th key={column} draggable={column !== "select"} onDragStart={() => setDragged(column)} onDragOver={(event) => event.preventDefault()} onDrop={() => move(column)}>{column === "select" ? <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} aria-label="Chọn tất cả dòng đang hiển thị" /> : labels[column]}<span className="column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${labels[column]}`} onPointerDown={(event) => resize(event, column)} /></th>)}</tr></thead><tbody>{visible.map((stock) => <tr key={stock.id} className={selectedIds.includes(stock.id) ? "is-selected" : ""}>{order.map((column) => <Fragment key={column}>{cell(stock, column)}</Fragment>)}</tr>)}</tbody></table></div> : <div className="table-empty">Không có dòng tồn phù hợp.</div>}<div className="form-actions"><button type="button" className="primary-button" onClick={onConfirm} disabled={!selectedIds.length}>OK, thêm {selectedIds.length || ""} detail</button><button type="button" className="secondary-button" onClick={onClose}>Hủy</button></div></section></div>;
}
