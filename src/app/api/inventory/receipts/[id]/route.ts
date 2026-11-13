import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { InventoryReceiptInputError, parseInventoryReceiptInput } from "@/server/inventory/application/inventory-receipt-input";
import { updateInventoryReceipt } from "@/server/inventory/application/update-inventory-receipt";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { InventoryReceiptDomainError } from "@/server/inventory/domain/inventory-receipt-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function failure(error: unknown) {
  if (error instanceof InventoryReceiptInputError) return Response.json({ error: { code: "VALIDATION_ERROR", message: error.message } }, { status: 400 });
  if (error instanceof InventoryReceiptDomainError || error instanceof InventoryDomainError) return domainErrorResponse(error);
  return internalErrorResponse("inventory_receipt_update_unhandled_error", error, "Không thể sửa phiếu nhập kho.");
}

async function patchHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn." } }, { status: 401 });
    const { id } = await context.params;
    let body: unknown;
    try { body = await request.json(); } catch { throw new InventoryReceiptInputError("Dữ liệu phiếu nhập không hợp lệ."); }
    const input = parseInventoryReceiptInput(body);
    const item = await updateInventoryReceipt(id, doctor.id, input, new PrismaInventoryReceiptRepository(getPrismaClient()));
    return Response.json({ item });
  } catch (error) {
    return failure(error);
  }
}

export const PATCH = guardRoute("stock.receive", patchHandler, { redactCost: true });
