import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { confirmInventoryAdjustment, previewInventoryAdjustment } from "@/server/inventory/application/inventory-adjustment-service";
import { PrismaInventoryAdjustmentRepository } from "@/server/inventory/adapters/prisma-inventory-adjustment-repository";
import { InventoryAdjustmentDomainError } from "@/server/inventory/domain/inventory-adjustment-command";

export const runtime = "nodejs";

const statusByCode = { VALIDATION_ERROR: 400, INSUFFICIENT_STOCK: 409, IDEMPOTENCY_CONFLICT: 409, STALE_STOCK: 409, NOT_FOUND: 404 } as const;

function serialize(body: unknown): unknown {
  if (!body || typeof body !== "object") return body;
  if ("action" in body && body.action === "PREVIEW") return body;
  const result = body as { ledgers?: Array<Record<string, unknown>> };
  return { ...result, ledgers: result.ledgers?.map((ledger) => ({ ...ledger, performedAt: ledger.performedAt instanceof Date ? ledger.performedAt.toISOString() : ledger.performedAt })) };
}

export async function POST(request: Request): Promise<Response> {
  if (process.env.NODE_ENV === "production") return Response.json({ error: { code: "INTERNAL_ERROR", message: "Endpoint điều chỉnh tồn kho chưa được phép hoạt động ở production." } }, { status: 500 });
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const repository = new PrismaInventoryAdjustmentRepository(getPrismaClient());
    const action = typeof input === "object" && input !== null && "action" in input ? input.action : undefined;
    const result = action === "PREVIEW" ? await previewInventoryAdjustment(input, repository) : await confirmInventoryAdjustment(input, doctor.id, repository);
    return Response.json(serialize(result), { status: "replayed" in result && result.replayed ? 200 : action === "PREVIEW" ? 200 : 201 });
  } catch (error) {
    if (error instanceof InventoryAdjustmentDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: statusByCode[error.code] });
    console.error("inventory_adjustment_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể ghi nhận điều chỉnh tồn kho." } }, { status: 500 });
  }
}
