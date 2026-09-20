import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { InventoryReceiptInputError, parseInventoryReceiptInput } from "@/server/inventory/application/inventory-receipt-input";
import { updateInventoryReceipt } from "@/server/inventory/application/update-inventory-receipt";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { InventoryReceiptDomainError } from "@/server/inventory/domain/inventory-receipt-command";

export const runtime = "nodejs";

function failure(error: unknown) {
  if (error instanceof InventoryReceiptInputError) return Response.json({ error: { code: "VALIDATION_ERROR", message: error.message } }, { status: 400 });
  if (error instanceof InventoryReceiptDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400 });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể sửa phiếu nhập kho." } }, { status: 500 });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn." } }, { status: 401 });
  try {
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
