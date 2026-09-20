import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { finalizeInventoryReceipt } from "@/server/inventory/application/close-inventory-receipt";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { InventoryReceiptDomainError } from "@/server/inventory/domain/inventory-receipt-command";
import { getPrismaClient } from "@/server/db/prisma";

export const runtime = "nodejs";
function failure(error: unknown) { if (error instanceof InventoryReceiptDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400 }); console.error("inventory_receipt_close_unhandled_error", { errorName: error instanceof Error ? error.name : "Unknown" }); return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể đóng phiếu nhập kho." } }, { status: 500 }); }
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn." } }, { status: 401 });
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => null) as { action?: unknown } | null;
    const action = body?.action;
    if (action !== "CONFIRM" && action !== "CLOSE") return Response.json({ error: { code: "VALIDATION_ERROR", message: "Thao tác phiếu nhập kho không hợp lệ." } }, { status: 400 });
    const result = await finalizeInventoryReceipt(id, doctor.id, action, new PrismaInventoryReceiptRepository(getPrismaClient()));
    return Response.json({ item: result }, { status: 200 });
  } catch (error) { return failure(error); }
}
