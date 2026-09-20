import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { postInventoryOperation } from "@/server/inventory/application/inventory-operation-service";
import { PrismaInventoryOperationRepository } from "@/server/inventory/adapters/prisma-inventory-operation-repository";
import { InventoryOperationDomainError } from "@/server/inventory/domain/inventory-operation-command";

export const runtime = "nodejs";

const statusByCode = {
  VALIDATION_ERROR: 400,
  INSUFFICIENT_STOCK: 409,
  IDEMPOTENCY_CONFLICT: 409,
  NOT_FOUND: 404,
  INACTIVE_REFERENCE: 409,
  OPERATION_CONFLICT: 409,
} as const;

function serializeResult(result: Awaited<ReturnType<typeof postInventoryOperation>>) {
  return {
    ...result,
    operation: { ...result.operation, createdAt: result.operation.createdAt.toISOString() },
    ledgers: result.ledgers.map((ledger) => ({ ...ledger, performedAt: ledger.performedAt.toISOString() })),
  };
}

export async function GET(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const operations = await new PrismaInventoryOperationRepository(getPrismaClient()).listOperations();
    return Response.json({ items: operations.map((operation) => ({ ...operation, createdAt: operation.createdAt.toISOString() })) });
  } catch (error) {
    console.error("inventory_operations_list_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể tải lịch sử xử lý kho." } }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  if (process.env.NODE_ENV === "production") return Response.json({ error: { code: "INTERNAL_ERROR", message: "Endpoint xử lý kho chưa được phép hoạt động ở production." } }, { status: 500 });
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const result = await postInventoryOperation(input, doctor.id, new PrismaInventoryOperationRepository(getPrismaClient()));
    return Response.json(serializeResult(result), { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof InventoryOperationDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: statusByCode[error.code] });
    console.error("inventory_operation_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể ghi nhận xử lý kho." } }, { status: 500 });
  }
}
