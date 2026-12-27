import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { InventoryReceiptDomainError } from "@/server/inventory/domain/inventory-receipt-command";
import { VoidReasonSchema } from "@/server/inventory/domain/inventory-document-command";
import { getPrismaClient } from "@/server/db/prisma";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Hủy phiếu nhập đã xác nhận (D59): đảo mọi bút toán nhập của phiếu bằng điều chỉnh âm. Lý do bắt buộc; cùng quyền với nhập kho. */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn." } }, { status: 401 });
    const { id } = await context.params;
    if (!UUID.test(id)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Mã phiếu nhập kho không hợp lệ." } }, { status: 400 });
    const parsed = VoidReasonSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Nhập lý do hủy." } }, { status: 400 });
    const result = await new PrismaInventoryReceiptRepository(getPrismaClient()).voidReceipt(id, doctor.id, parsed.data.reason);
    return Response.json({ item: result }, { status: 200 });
  } catch (error) {
    if (error instanceof InventoryReceiptDomainError || error instanceof InventoryDomainError) return domainErrorResponse(error);
    return internalErrorResponse("inventory_receipt_void_unhandled_error", error, "Không thể hủy phiếu nhập kho.");
  }
}

export const POST = guardRoute("stock.receive", postHandler, { redactCost: true });
