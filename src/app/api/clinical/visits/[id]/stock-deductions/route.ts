import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getVisitStockDeductions } from "@/server/inventory/application/dispense-prescription-service";
import { PrismaDispensePrescriptionRepository } from "@/server/inventory/adapters/prisma-dispense-prescription-repository";
import { DispensePrescriptionDomainError } from "@/server/inventory/domain/dispense-prescription-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Các lô/vị trí đã bị trừ khi hoàn thành phiếu (để xem trước phần sẽ được hoàn lại khi hủy). */
async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const result = await getVisitStockDeductions((await context.params).id, new PrismaDispensePrescriptionRepository(getPrismaClient()));
    return Response.json(result);
  } catch (error) {
    if (error instanceof DispensePrescriptionDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_visit_stock_deductions_unhandled_error", error, "Không thể tải danh sách xuất kho của phiếu khám.");
  }
}

export const GET = guardRoute("prescription.view", getHandler);
