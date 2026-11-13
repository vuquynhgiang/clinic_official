import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { PrismaInventoryDocumentRepository } from "@/server/inventory/adapters/prisma-inventory-document-repository";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { finalizeInventoryReceipt } from "@/server/inventory/application/close-inventory-receipt";
import { dateToDateOnly, formatDateOnlyVi } from "@/shared/clinic-date";
import type { ToolContext } from "../domain/assistant-types";
import type { PendingDocumentDetail, PendingDocumentSummary, PendingKind, PendingStatus } from "../domain/pending-types";
import { AssistantDomainError, assertPermission } from "../domain/permissions";

const LIST_LIMIT = 10;
export const PENDING_KIND_LABEL: Record<PendingKind, string> = { RECEIPT: "Phiếu nhập", COUNT: "Phiếu kiểm kê", TRANSFER: "Phiếu chuyển kho", DISPATCH: "Phiếu xuất" };
const DISPATCH_TYPE_LABEL = { HUY: "Hủy thuốc", TRA_NHA_CUNG_CAP: "Trả nhà cung cấp" } as const;

const canSeeCost = (ctx: ToolContext) => ctx.actor.permissions.has("stock.cost.read");
const shelfLabel = (location: { code: string; shelfCode: string; level: number }) => `Kệ ${location.shelfCode} · Tầng ${location.level} (${location.code})`;
const statusOf = (value: string): PendingStatus => (value === "CONFIRMED" || value === "CANCELLED" || value === "CLOSED" ? value : "DRAFT");

export function parsePendingKind(value: string): PendingKind {
  const kind = value.toUpperCase();
  if (kind === "RECEIPT" || kind === "COUNT" || kind === "TRANSFER" || kind === "DISPATCH") return kind;
  throw new AssistantDomainError("VALIDATION_ERROR", "Loại phiếu không hợp lệ.");
}

function assertDocumentId(id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new AssistantDomainError("NOT_FOUND", "Không tìm thấy phiếu kho.");
}

/** Các phiếu kho đang nháp (chờ xác nhận), mới nhất trước; phiếu nhập kèm tổng tiền (số lượng × giá mua) nếu có quyền xem giá vốn. */
export async function listPendingDocuments(ctx: ToolContext): Promise<{ total: number; items: PendingDocumentSummary[] }> {
  const { prisma } = ctx;
  const showCost = canSeeCost(ctx);
  const [receipts, counts, transfers, dispatches, total] = await Promise.all([
    prisma.inventoryReceipt.findMany({ where: { status: "DRAFT" }, orderBy: { createdAt: "desc" }, take: LIST_LIMIT, select: { id: true, receiptCode: true, receiptDate: true, notes: true, createdAt: true, lines: { select: { quantity: true, purchasePrice: true } } } }),
    prisma.inventoryCountDocument.findMany({ where: { status: "DRAFT" }, orderBy: { createdAt: "desc" }, take: LIST_LIMIT, select: { id: true, countCode: true, countDate: true, reason: true, createdAt: true, _count: { select: { lines: true } } } }),
    prisma.inventoryTransferDocument.findMany({ where: { status: "DRAFT" }, orderBy: { createdAt: "desc" }, take: LIST_LIMIT, select: { id: true, transferCode: true, transferDate: true, reason: true, createdAt: true, _count: { select: { lines: true } } } }),
    prisma.inventoryDispatchDocument.findMany({ where: { status: "DRAFT" }, orderBy: { createdAt: "desc" }, take: LIST_LIMIT, select: { id: true, dispatchCode: true, dispatchDate: true, reason: true, createdAt: true, _count: { select: { lines: true } } } }),
    countPendingDocuments(prisma),
  ]);
  const items = [
    ...receipts.map((row) => ({ createdAt: row.createdAt, item: { kind: "RECEIPT" as const, id: row.id, code: row.receiptCode, date: dateToDateOnly(row.receiptDate), status: "DRAFT" as const, lineCount: row.lines.length, totalAmount: showCost ? row.lines.reduce((sum, line) => sum + line.quantity * line.purchasePrice, 0) : null, reason: row.notes } })),
    ...counts.map((row) => ({ createdAt: row.createdAt, item: { kind: "COUNT" as const, id: row.id, code: row.countCode, date: dateToDateOnly(row.countDate), status: "DRAFT" as const, lineCount: row._count.lines, totalAmount: null, reason: row.reason } })),
    ...transfers.map((row) => ({ createdAt: row.createdAt, item: { kind: "TRANSFER" as const, id: row.id, code: row.transferCode, date: dateToDateOnly(row.transferDate), status: "DRAFT" as const, lineCount: row._count.lines, totalAmount: null, reason: row.reason } })),
    ...dispatches.map((row) => ({ createdAt: row.createdAt, item: { kind: "DISPATCH" as const, id: row.id, code: row.dispatchCode, date: dateToDateOnly(row.dispatchDate), status: "DRAFT" as const, lineCount: row._count.lines, totalAmount: null, reason: row.reason } })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, LIST_LIMIT * 2).map((entry) => entry.item);
  return { total, items };
}

export async function countPendingDocuments(prisma: PrismaClient): Promise<number> {
  const counts = await Promise.all([
    prisma.inventoryReceipt.count({ where: { status: "DRAFT" } }),
    prisma.inventoryCountDocument.count({ where: { status: "DRAFT" } }),
    prisma.inventoryTransferDocument.count({ where: { status: "DRAFT" } }),
    prisma.inventoryDispatchDocument.count({ where: { status: "DRAFT" } }),
  ]);
  return counts.reduce((sum, value) => sum + value, 0);
}

/** Trạng thái hiện tại của các phiếu trong thẻ đã lưu (mở lại hội thoại cũ): phiếu đã được duyệt/hủy ở nơi khác thì không còn nút Duyệt. */
export async function refreshPendingStatuses(prisma: PrismaClient, items: PendingDocumentSummary[]): Promise<PendingDocumentSummary[]> {
  const idsOf = (kind: PendingKind) => items.filter((item) => item.kind === kind).map((item) => item.id);
  const where = (ids: string[]) => ({ where: { id: { in: ids } }, select: { id: true, status: true } });
  const [receipts, counts, transfers, dispatches] = await Promise.all([
    prisma.inventoryReceipt.findMany(where(idsOf("RECEIPT"))), prisma.inventoryCountDocument.findMany(where(idsOf("COUNT"))),
    prisma.inventoryTransferDocument.findMany(where(idsOf("TRANSFER"))), prisma.inventoryDispatchDocument.findMany(where(idsOf("DISPATCH"))),
  ]);
  const current = new Map([...receipts, ...counts, ...transfers, ...dispatches].map((row) => [row.id, statusOf(row.status)]));
  return items.map((item) => ({ ...item, status: current.get(item.id) ?? "CANCELLED" }));
}

/** Chi tiết một phiếu để người dùng xem trước khi duyệt: thông tin chung, các dòng hàng và tổng tiền (nếu có quyền xem giá vốn). */
export async function getPendingDocumentDetail(ctx: ToolContext, kindText: string, id: string): Promise<PendingDocumentDetail> {
  const kind = parsePendingKind(kindText);
  assertDocumentId(id);
  const { prisma } = ctx;
  const showCost = canSeeCost(ctx);
  const notFound = () => new AssistantDomainError("NOT_FOUND", "Không tìm thấy phiếu kho.");
  const lotText = (lot: { lotNumber: string; expiredDate: Date | null }) => `${lot.lotNumber}${lot.expiredDate ? ` · HSD ${formatDateOnlyVi(dateToDateOnly(lot.expiredDate))}` : ""}`;

  if (kind === "RECEIPT") {
    const row = await prisma.inventoryReceipt.findUnique({ where: { id }, include: { lines: { include: { medicine: { select: { name: true, barcode: true } }, allocations: { include: { location: { select: { code: true, shelfCode: true, level: true } } } } }, orderBy: { id: "asc" } } } });
    if (!row) throw notFound();
    const total = row.lines.reduce((sum, line) => sum + line.quantity * line.purchasePrice, 0);
    const columns: PendingDocumentDetail["columns"] = [{ key: "code", label: "Mã SP" }, { key: "medicine", label: "Thuốc" }, { key: "lot", label: "Lô" }, { key: "expiry", label: "Hạn dùng" }, { key: "location", label: "Vị trí" }, { key: "quantity", label: "SL", align: "right" }, ...(showCost ? [{ key: "price", label: "Giá mua", align: "right" as const }, { key: "amount", label: "Thành tiền", align: "right" as const }] : [])];
    return {
      kind, id, code: row.receiptCode, date: dateToDateOnly(row.receiptDate), status: statusOf(row.status), totalAmount: showCost ? total : null,
      meta: row.notes ? [{ label: "Ghi chú", value: row.notes }] : [],
      columns, rows: row.lines.map((line) => ({ code: line.medicine.barcode, medicine: line.medicine.name, lot: line.lotNumber, expiry: formatDateOnlyVi(dateToDateOnly(line.expiredDate)), location: line.allocations.length === 0 ? "Chưa chia vị trí" : line.allocations.map((item) => `${shelfLabel(item.location)} × ${item.quantity}`).join("; "), quantity: line.quantity, ...(showCost ? { price: line.purchasePrice, amount: line.quantity * line.purchasePrice } : {}) })),
    };
  }
  if (kind === "DISPATCH") {
    const row = await prisma.inventoryDispatchDocument.findUnique({ where: { id }, include: { lines: { include: { medicine: { select: { name: true, barcode: true } }, lot: { select: { lotNumber: true, expiredDate: true } }, location: true }, orderBy: { id: "asc" } } } });
    if (!row) throw notFound();
    return {
      kind, id, code: row.dispatchCode, date: dateToDateOnly(row.dispatchDate), status: statusOf(row.status), totalAmount: null,
      meta: [{ label: "Loại xuất", value: DISPATCH_TYPE_LABEL[row.dispatchType] }, ...(row.supplierName ? [{ label: "Nhà cung cấp", value: row.supplierName }] : []), { label: "Lý do", value: row.reason }],
      columns: [{ key: "code", label: "Mã SP" }, { key: "medicine", label: "Thuốc" }, { key: "lot", label: "Lô" }, { key: "location", label: "Vị trí" }, { key: "quantity", label: "SL xuất", align: "right" }],
      rows: row.lines.map((line) => ({ code: line.medicine.barcode, medicine: line.medicine.name, lot: lotText(line.lot), location: shelfLabel(line.location), quantity: line.quantity })),
    };
  }
  if (kind === "TRANSFER") {
    const row = await prisma.inventoryTransferDocument.findUnique({ where: { id }, include: { lines: { include: { medicine: { select: { name: true, barcode: true } }, lot: { select: { lotNumber: true, expiredDate: true } }, sourceLocation: true, destinationLocation: true }, orderBy: { id: "asc" } } } });
    if (!row) throw notFound();
    return {
      kind, id, code: row.transferCode, date: dateToDateOnly(row.transferDate), status: statusOf(row.status), totalAmount: null,
      meta: [{ label: "Lý do", value: row.reason }],
      columns: [{ key: "code", label: "Mã SP" }, { key: "medicine", label: "Thuốc" }, { key: "lot", label: "Lô" }, { key: "from", label: "Từ" }, { key: "to", label: "Đến" }, { key: "quantity", label: "SL chuyển", align: "right" }],
      rows: row.lines.map((line) => ({ code: line.medicine.barcode, medicine: line.medicine.name, lot: lotText(line.lot), from: shelfLabel(line.sourceLocation), to: shelfLabel(line.destinationLocation), quantity: line.quantity })),
    };
  }
  const row = await prisma.inventoryCountDocument.findUnique({ where: { id }, include: { lines: { include: { medicine: { select: { name: true, barcode: true } }, lot: { select: { lotNumber: true, expiredDate: true } }, location: true }, orderBy: { id: "asc" } } } });
  if (!row) throw notFound();
  return {
    kind, id, code: row.countCode, date: dateToDateOnly(row.countDate), status: statusOf(row.status), totalAmount: null,
    meta: [{ label: "Lý do", value: row.reason }],
    columns: [{ key: "code", label: "Mã SP" }, { key: "medicine", label: "Thuốc" }, { key: "lot", label: "Lô" }, { key: "location", label: "Vị trí" }, { key: "expected", label: "Hệ thống", align: "right" }, { key: "actual", label: "Thực đếm", align: "right" }, { key: "diff", label: "Chênh lệch", align: "right" }],
    rows: row.lines.map((line) => ({ code: line.medicine.barcode, medicine: line.medicine.name, lot: lotText(line.lot), location: shelfLabel(line.location), expected: line.expectedQty, actual: line.actualQty, diff: line.actualQty - line.expectedQty })),
  };
}

/**
 * Duyệt (xác nhận) một phiếu kho đang nháp theo yêu cầu của người dùng — đường ghi duy nhất của trợ lý cho phiếu kho đã có, qua đúng service nghiệp vụ hiện có
 * (ledger, idempotency, kiểm tồn). Chỉ gọi từ nút Duyệt do người dùng bấm, LLM không có tool nào gọi được hàm này.
 */
export async function confirmPendingDocument(ctx: ToolContext, kindText: string, id: string, idempotencyKey: string): Promise<{ kind: PendingKind; id: string; code: string; status: PendingStatus; replayed: boolean }> {
  assertPermission(ctx.actor, "document.confirm");
  const kind = parsePendingKind(kindText);
  assertPermission(ctx.actor, kind === "RECEIPT" ? "receipt.draft.create" : "issue.draft.create"); // quyền theo loại phiếu
  assertDocumentId(id);
  if (!idempotencyKey || idempotencyKey.length > 100) throw new AssistantDomainError("VALIDATION_ERROR", "Thiếu khóa chống trùng của lần duyệt phiếu.");
  // Cùng chính sách với các endpoint phiếu kho: phiếu kiểm kê/chuyển/xuất chưa ghi kho ở production (phiếu nhập hiện không bị chặn ở endpoint của nó).
  if (kind !== "RECEIPT" && process.env.NODE_ENV === "production") throw new AssistantDomainError("INTERNAL_ERROR", "Nghiệp vụ phiếu kho chưa được phép ghi ở production.");
  let result: { code: string; replayed: boolean };
  if (kind === "RECEIPT") {
    const before = await ctx.prisma.inventoryReceipt.findUnique({ where: { id }, select: { receiptCode: true, status: true } });
    if (!before) throw new AssistantDomainError("NOT_FOUND", "Không tìm thấy phiếu kho.");
    if (before.status !== "DRAFT") throw new AssistantDomainError("VALIDATION_ERROR", "Phiếu này không còn ở trạng thái nháp.");
    await finalizeInventoryReceipt(id, ctx.actor.doctorId, "CONFIRM", new PrismaInventoryReceiptRepository(ctx.prisma));
    result = { code: before.receiptCode, replayed: false };
  } else {
    const confirmed = await new PrismaInventoryDocumentRepository(ctx.prisma).confirm(kind, id, ctx.actor.doctorId, idempotencyKey);
    const document = confirmed.document as unknown as Record<string, unknown>;
    result = { code: String(document.countCode ?? document.transferCode ?? document.dispatchCode ?? ""), replayed: confirmed.replayed };
  }
  try {
    await ctx.prisma.auditEvent.create({ data: { actorId: ctx.actor.doctorId, action: "assistant.document.confirm", objectType: "inventory_document", objectId: id, metadata: { kind, code: result.code } as Prisma.InputJsonValue } });
  } catch (error) {
    console.error("assistant_audit_write_failed", { action: "document.confirm", errorName: error instanceof Error ? error.name : "UnknownError" });
  }
  return { kind, id, code: result.code, status: "CONFIRMED", replayed: result.replayed };
}
