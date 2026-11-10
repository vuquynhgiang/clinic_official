import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { createMedicineSpecification, listMedicineSpecifications } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { MedicineDomainError } from "@/server/medicine/domain/medicine-command";
import { domainErrorResponse, internalErrorResponse, isPrismaErrorCode } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const medicineId = new URL(request.url).searchParams.get("medicineId") ?? "";
    const items = await listMedicineSpecifications(medicineId, new PrismaMedicineRepository(getPrismaClient()));
    return Response.json({ items });
  } catch (error) {
    if (error instanceof MedicineDomainError) return domainErrorResponse(error);
    return internalErrorResponse("medicine_specification_list_unhandled_error", error, "Không thể tải lịch sử quy cách.");
  }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const body = await request.json() as { medicineId?: string } & Record<string, unknown>;
    const item = await createMedicineSpecification(body.medicineId ?? "", body, doctor.id, new PrismaMedicineRepository(getPrismaClient()));
    return Response.json({ item }, { status: 201 });
  } catch (error) {
    if (error instanceof MedicineDomainError) return domainErrorResponse(error);
    // 23P01 là mã lỗi raw PostgreSQL (exclusion constraint), không phải PrismaClientKnownRequestError —
    // vẫn cần duck-type riêng vì isPrismaErrorCode chỉ nhận diện lỗi đi qua Prisma ORM layer.
    const rawPgCode = typeof error === "object" && error !== null && "code" in error ? (error as { code: unknown }).code : undefined;
    if (isPrismaErrorCode(error, "P2002") || rawPgCode === "23P01") return Response.json({ error: { code: "CONFLICT", message: "Quy cách hoặc barcode bị trùng thời gian hiệu lực." } }, { status: 409 });
    return internalErrorResponse("medicine_specification_unhandled_error", error, "Không thể tạo quy cách.");
  }
}

export const GET = guardRoute("catalog.view", getHandler, { redactCost: true });
export const POST = guardRoute("catalog.manage", postHandler, { redactCost: true });
