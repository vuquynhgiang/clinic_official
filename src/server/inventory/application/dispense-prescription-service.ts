import { clinicDateFor } from "../domain/inventory-alert-command";
import { withTransactionRetry } from "./post-ledger-entry";
import { parseDispenseVisitId, parseDispenseIdempotencyKey, parseCancelReason, DispensePrescriptionDomainError } from "../domain/dispense-prescription-command";

export type DispenseResult = { prescriptionId: string; visitId: string };
/** Một lô/vị trí đã bị trừ theo quy trình cũ (hoàn thành phiếu trừ kho). Nguồn: kết quả phân bổ đã lưu cùng giao dịch trừ kho. */
export type StockDeduction = { medicineId: string; medicineName: string; locationId: string; locationCode: string; lotId: string; lotNumber: string; expiryDate: string | null; quantityBase: number };
export type CancelVisitResult = { visitId: string; prescriptionId: string; reason: string; totalRestoredBase: number; restored: StockDeduction[] };

export interface DispensePrescriptionRepository {
  /** Hoàn thành lượt khám: chốt phiếu và toa (cấp mã đơn quốc gia), KHÔNG trừ kho và không tính tiền thuốc. */
  completeVisit(visitId: string, actorId: string, idempotencyKey: string, clinicDate: string): Promise<DispenseResult>;
}

export interface VisitStockRepository {
  /** Các lô/vị trí đã bị trừ cho lượt khám (rỗng nếu chưa trừ, hoặc đã hoàn kho). null nếu không có lượt khám. */
  listStockDeductions(visitId: string): Promise<{ items: StockDeduction[]; restored: boolean } | null>;
  /** Hủy phiếu đã hoàn thành: hoàn kho bằng bút toán nhập mới và chuyển Visit/toa sang CANCELLED trong một giao dịch. */
  cancelVisit(visitId: string, actorId: string, idempotencyKey: string, reason: string): Promise<CancelVisitResult>;
  /** Mở lại phiếu đã hoàn thành để chỉnh sửa: hoàn kho như hủy nhưng Visit/toa quay về DRAFT để sửa và hoàn thành lại. */
  reopenVisit(visitId: string, actorId: string, idempotencyKey: string, reason: string): Promise<CancelVisitResult>;
}

/**
 * Hoàn thành phiếu khám: chốt phiếu (DRAFT → CONFIRMED) và toa. Xuất kho theo toa không còn ở đây: bệnh nhân quyết định mua thuốc tại phòng khám
 * thì quầy dược bán thuốc (xuất kho FEFO và thu tiền), xem pharmacy-sale-service.
 */
export async function completeVisit(visitId: unknown, actorId: string, idempotencyKey: unknown, repository: DispensePrescriptionRepository, options?: { now?: Date }): Promise<DispenseResult> {
  const clinicDate = clinicDateFor(options?.now ?? new Date());
  const id = parseDispenseVisitId(visitId), key = parseDispenseIdempotencyKey(idempotencyKey);
  // Xung đột tuần tự với thao tác đồng thời (vd thêm chỉ định cận lâm sàng) thì chạy lại; an toàn vì idempotent theo khóa.
  return withTransactionRetry(() => repository.completeVisit(id, actorId, key, clinicDate));
}

/**
 * Hủy phiếu khám đã hoàn thành. Sổ kho append-only nên không sửa/xóa dòng xuất cũ: kho được hoàn lại bằng các bút toán
 * NHAP mới đúng lô và vị trí đã xuất. Bắt buộc có lý do. Lượt khám chỉ hủy được một lần.
 */
export async function cancelCompletedVisit(visitId: unknown, actorId: string, idempotencyKey: unknown, reason: unknown, repository: VisitStockRepository): Promise<CancelVisitResult> {
  return repository.cancelVisit(parseDispenseVisitId(visitId), actorId, parseDispenseIdempotencyKey(idempotencyKey), parseCancelReason(reason));
}

/**
 * Mở lại phiếu khám đã hoàn thành để chỉnh sửa. Kho được hoàn lại đúng lô/vị trí đã xuất bằng bút toán NHAP mới
 * (sổ kho append-only); phiếu và toa trở về DRAFT. Khi hoàn thành lại, kho được trừ theo nội dung mới (FEFO lại).
 */
export async function reopenCompletedVisit(visitId: unknown, actorId: string, idempotencyKey: unknown, reason: unknown, repository: VisitStockRepository): Promise<CancelVisitResult> {
  return repository.reopenVisit(parseDispenseVisitId(visitId), actorId, parseDispenseIdempotencyKey(idempotencyKey), parseCancelReason(reason));
}

export async function getVisitStockDeductions(visitId: unknown, repository: VisitStockRepository) {
  const result = await repository.listStockDeductions(parseDispenseVisitId(visitId));
  if (!result) throw new DispensePrescriptionDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
  return result;
}
