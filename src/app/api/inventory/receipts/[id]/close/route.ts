import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { finalizeInventoryReceipt } from "@/server/inventory/application/close-inventory-receipt";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { InventoryReceiptDomainError } from "@/server/inventory/domain/inventory-receipt-command";
import { getPrismaClient } from "@/server/db/prisma";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";
function failure(error: unknown) { if (error instanceof InventoryReceiptDomainError || error instanceof InventoryDomainError) return domainErrorResponse(error); return internalErrorResponse("inventory_receipt_close_unhandled_error", error, "Không thể đóng phiếu nhập kho."); }
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn." } }, { status: 401 });
    const { id } = await context.params;
    const body = await request.json().catch(() => null) as { action?: unknown } | null;
    const action = body?.action;
    if (action !== "CONFIRM" && action !== "CLOSE") return Response.json({ error: { code: "VALIDATION_ERROR", message: "Thao tác phiếu nhập kho không hợp lệ." } }, { status: 400 });
    const result = await finalizeInventoryReceipt(id, doctor.id, action, new PrismaInventoryReceiptRepository(getPrismaClient()));
    return Response.json({ item: result }, { status: 200 });
  } catch (error) { return failure(error); }
}

export const POST = guardRoute("stock.receive", postHandler, { redactCost: true });
