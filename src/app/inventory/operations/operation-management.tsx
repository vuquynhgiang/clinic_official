"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

export type OperationStockOption = {
  id: string;
  locationId: string;
  medicineId: string;
  lotId: string;
  qtyOnHand: number;
  medicine: { id: string; name: string; unitBase: string; active: boolean };
  lot: { id: string; lotNumber: string; expiredDate: string | null };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number };
};

type LocationOption = { id: string; code: string; warehouse: string; shelfCode: string; level: number };
type Action = "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN";
type Operation = { id: string; operationType: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN" | "CORRECTION"; idempotencyKey: string; reason: string; performedBy: string; performedByName: string; correctsOperationId: string | null; createdAt: string; ledgerCount: number };
type Props = { stockOptions: OperationStockOption[]; locations: LocationOption[]; initialOperations: Operation[] };

const actionLabels: Record<Action | "CORRECTION", string> = { TRANSFER: "Chuyển vị trí", DISPOSE: "Hủy thuốc", SUPPLIER_RETURN: "Trả nhà cung cấp", CORRECTION: "Sửa sai" };
const operationTypeLabels: Record<Operation["operationType"], string> = actionLabels;

function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function formatDate(value: string) { return new Date(value).toLocaleString("vi-VN"); }
function formatExpiry(value: string | null) { return value ? new Date(value).toLocaleDateString("vi-VN") : "—"; }
function stockLabel(stock: OperationStockOption) { return stock.medicine.name + " · lô " + stock.lot.lotNumber + " · Tầng " + stock.location.level + " (" + stock.location.code + ") · còn " + formatNumber(stock.qtyOnHand); }
function operationRef(stock: OperationStockOption) { return { locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId }; }

export function OperationManagement({ stockOptions, locations, initialOperations }: Props) {
  const [action, setAction] = useState<Action>("TRANSFER");
  const [sourceId, setSourceId] = useState(stockOptions[0]?.id ?? "");
  const [destinationId, setDestinationId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [correctionTargetId, setCorrectionTargetId] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [operations, setOperations] = useState(initialOperations);
  const [reviewing, setReviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const router = useRouter();

  const source = stockOptions.find((item) => item.id === sourceId);
  const selectedTarget = operations.find((item) => item.id === correctionTargetId);
  const correctionCandidates = operations.filter((item) => item.operationType !== "CORRECTION" && !operations.some((correction) => correction.correctsOperationId === item.id));
  const availableQuantity = source?.qtyOnHand ?? 0;
  const parsedQuantity = Number(quantity);
  const validQuantity = Number.isInteger(parsedQuantity) && parsedQuantity > 0 && (Boolean(correctionTargetId) || parsedQuantity <= availableQuantity);
  const destination = locations.find((location) => location.id === destinationId);
  const destinationConflict = action === "TRANSFER" && Boolean(source && destinationId === source.locationId);

  function invalidateReview() {
    setReviewing(false); setIdempotencyKey("");
  }

  function resetForm() {
    setQuantity("1"); setReason(""); setCorrectionTargetId(""); setIdempotencyKey(""); setReviewing(false);
  }

  function chooseAction(nextAction: Action) {
    setAction(nextAction); setCorrectionTargetId(""); invalidateReview(); setError(""); setSuccess("");
  }

  function validate() {
    if (!source) throw new Error("Chọn một dòng tồn nguồn đang hoạt động.");
    if (!reason.trim()) throw new Error("Lý do là bắt buộc.");
    if (!validQuantity) throw new Error("Số lượng phải là số nguyên dương và không vượt quá " + formatNumber(availableQuantity) + ".");
    if (action === "TRANSFER" && (!destination || destinationConflict)) throw new Error("Chọn vị trí đích khác vị trí nguồn.");
    if (correctionTargetId && !selectedTarget) throw new Error("Operation sửa sai không còn tồn tại.");
  }

  function review() {
    setError(""); setSuccess("");
    try { validate(); setIdempotencyKey((current) => current || globalThis.crypto.randomUUID()); setReviewing(true); } catch (caught) { setError(caught instanceof Error ? caught.message : "Dữ liệu xử lý kho không hợp lệ."); }
  }

  async function loadOperations() {
    const response = await fetch("/api/inventory/operations");
    const body = await response.json() as { items?: Operation[]; error?: { message?: string } };
    if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải lịch sử xử lý kho.");
    setOperations(body.items ?? []);
  }

  async function confirm() {
    if (submitting) return;
    setSubmitting(true); setError(""); setSuccess("");
    try {
      validate();
      if (!source) return;
      const replacement = action === "TRANSFER"
        ? { action, source: operationRef(source), destination: { locationId: destinationId, medicineId: source.medicineId, lotId: source.lotId }, quantity: parsedQuantity }
        : { action, source: operationRef(source), quantity: parsedQuantity };
      const input = correctionTargetId
        ? { action: "CORRECTION", idempotencyKey, operationId: correctionTargetId, reason: reason.trim(), replacement }
        : { ...replacement, idempotencyKey, reason: reason.trim() };
      const response = await fetch("/api/inventory/operations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
      const body = await response.json() as { replayed?: boolean; ledgers?: Array<unknown>; error?: { message?: string } };
      if (!response.ok) { setError(body.error?.message ?? "Không thể xác nhận xử lý kho."); return; }
      setSuccess(body.replayed ? "Lệnh đã được xử lý trước đó; hệ thống đã replay kết quả." : "Đã ghi nhận " + (body.ledgers?.length ?? 0) + " bút toán kho trong cùng operation.");
      resetForm(); await loadOperations(); router.refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể xác nhận xử lý kho."); }
    finally { setSubmitting(false); }
  }

  const summaryText = useMemo(() => {
    if (!source) return "Chưa chọn dòng tồn nguồn.";
    const targetText = action === "TRANSFER" ? "sang tầng " + (destination?.level ?? "?") + " (" + (destination?.code ?? "?") + ")" : action === "DISPOSE" ? "ra khu vực hủy" : "cho nhà cung cấp";
    return actionLabels[action] + " " + formatNumber(parsedQuantity) + " " + source.medicine.unitBase + " của " + source.medicine.name + ", lô " + source.lot.lotNumber + ", tại tầng " + source.location.level + " " + targetText + ".";
  }, [action, destination, parsedQuantity, source]);

  return <div className="operations-page">
    <section className="medicine-table-panel operation-form-panel" aria-labelledby="operation-form-title">
      <div className="table-toolbar"><div><p className="eyebrow">QUẢN LÝ KHO</p><h1 id="operation-form-title">Xử lý kho</h1></div><span className="coming-badge">Append-only</span></div>
      <div className="operation-tabs" role="tablist" aria-label="Loại xử lý kho">{(["TRANSFER", "DISPOSE", "SUPPLIER_RETURN"] as Action[]).map((item) => <button type="button" role="tab" aria-selected={action === item} key={item} className={"stock-tab" + (action === item ? " is-active" : "")} onClick={() => chooseAction(item)}>{actionLabels[item]}</button>)}</div>
      {error ? <p className="inline-error" role="alert">{error}</p> : null}{success ? <p className="inline-success" role="status">{success}</p> : null}
      <div className="form-group-grid operation-grid">
        <label className="field-wide">Sửa sai operation đã post (tùy chọn)<select value={correctionTargetId} onChange={(event) => { setCorrectionTargetId(event.target.value); invalidateReview(); }}><option value="">Tạo operation mới</option>{correctionCandidates.map((item) => <option key={item.id} value={item.id}>{actionLabels[item.operationType]} · {formatDate(item.createdAt)} · {item.reason}</option>)}</select></label>
        <label className="field-wide">Thuốc · lô · vị trí nguồn<select value={sourceId} onChange={(event) => { setSourceId(event.target.value); invalidateReview(); }}><option value="">Chọn dòng tồn</option>{stockOptions.map((item) => <option key={item.id} value={item.id}>{stockLabel(item)}</option>)}</select></label>
        {source ? <p className="field-hint field-wide">Hạn dùng: {formatExpiry(source.lot.expiredDate)} · Tồn hiện tại: {formatNumber(source.qtyOnHand)} {source.medicine.unitBase}</p> : null}
        {action === "TRANSFER" ? <label>Vị trí đích<select value={destinationId} onChange={(event) => { setDestinationId(event.target.value); invalidateReview(); }}><option value="">Chọn vị trí đích</option>{locations.map((item) => <option key={item.id} value={item.id}>Tầng {item.level} · {item.code}</option>)}</select></label> : null}
        <label>Số lượng (đơn vị cơ sở)<input type="number" min="1" step="1" value={quantity} onChange={(event) => { setQuantity(event.target.value); invalidateReview(); }} /></label>
        <label className="field-wide">Lý do bắt buộc<textarea value={reason} onChange={(event) => { setReason(event.target.value); invalidateReview(); }} rows={3} maxLength={2000} placeholder="Ví dụ: Chuyển thuốc lên tầng 2 / thuốc hết hạn / trả theo biên bản nhà cung cấp" /></label>
      </div>
      {reviewing ? <div className="operation-review" role="region" aria-label="Tóm tắt xử lý kho"><p className="eyebrow">TÓM TẮT TRƯỚC XÁC NHẬN</p>{selectedTarget ? <><strong>Operation gốc: {actionLabels[selectedTarget.operationType]} · {formatDate(selectedTarget.createdAt)}</strong><span>Hệ thống sẽ reverse toàn bộ {selectedTarget.ledgerCount} ledger của operation gốc, sau đó ghi replacement:</span></> : null}<strong>{summaryText}</strong><p className="table-hint">Hệ thống sẽ ghi ledger và số dư trong cùng transaction. Ledger cũ không bị sửa hoặc xóa.</p><div className="form-actions"><button type="button" className="primary-button" onClick={() => void confirm()} disabled={submitting}>{submitting ? "Đang ghi nhận…" : "Xác nhận xử lý kho"}</button><button type="button" className="secondary-button" onClick={() => setReviewing(false)} disabled={submitting}>Quay lại chỉnh sửa</button></div></div> : <button type="button" className="primary-button" onClick={review}>Xem tóm tắt</button>}
    </section>
    <section className="medicine-table-panel" aria-labelledby="operation-history-title"><div className="table-toolbar"><div><p className="eyebrow">AUDIT TRAIL</p><h2 id="operation-history-title">Lịch sử xử lý kho</h2></div><span className="field-hint">Mỗi operation có tham chiếu chung cho các ledger</span></div>{operations.length === 0 ? <div className="table-empty">Chưa có operation 2.7 nào.</div> : <div className="table-wrap"><table><thead><tr><th>Thời gian</th><th>Loại</th><th>Lý do</th><th>Người thực hiện</th><th>Số ledger</th><th>Tham chiếu</th></tr></thead><tbody>{operations.map((item) => <tr key={item.id}><td>{formatDate(item.createdAt)}</td><td><span className={"status-badge " + (item.operationType === "CORRECTION" ? "is-adjustment" : item.operationType === "DISPOSE" || item.operationType === "SUPPLIER_RETURN" ? "is-inactive" : "is-active")}>{operationTypeLabels[item.operationType]}</span></td><td>{item.reason}</td><td>{item.performedByName}</td><td>{item.ledgerCount}</td><td><code>{item.id.slice(0, 8)}</code>{item.correctsOperationId ? <small>Sửa {item.correctsOperationId.slice(0, 8)}</small> : null}</td></tr>)}</tbody></table></div>}</section>
  </div>;
}
