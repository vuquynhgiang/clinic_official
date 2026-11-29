import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createMedicinesBulk } from "@/server/medicine/application/medicine-bulk-service";
import { MedicineDomainError } from "@/server/medicine/domain/medicine-command";
import { domainErrorResponse, internalErrorResponse, isPrismaErrorCode } from "@/server/shared/domain-error";

export const runtime = "nodejs";

/**
 * Thêm hàng loạt thuốc từ danh mục quốc gia: `{ items: MedicineInput[] }`, header Idempotency-Key bắt buộc.
 * Tất cả hoặc không gì cả; lỗi trả `error.rows: [{ index, message }]` theo vị trí dòng gửi lên.
 */
async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const result = await createMedicinesBulk(body, doctor.id, request.headers.get("idempotency-key"), new PrismaMedicineRepository(getPrismaClient()));
    return Response.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof MedicineDomainError) return domainErrorResponse(error);
    if (isPrismaErrorCode(error, "P2002")) return Response.json({ error: { code: "CONFLICT", message: "Có thuốc trùng barcode hoặc đang được thêm đồng thời; tải lại rồi thử lại." } }, { status: 409 });
    return internalErrorResponse("medicine_bulk_unhandled_error", error, "Không thể thêm thuốc hàng loạt.");
  }
}

export const POST = guardRoute(["catalog.manage", "stock.cost.view"], postHandler, { redactCost: true });
