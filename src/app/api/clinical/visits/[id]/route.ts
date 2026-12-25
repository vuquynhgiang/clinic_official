import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { getVisitPaymentInfo } from "@/server/clinical/application/payment-info";
import { getVisit, updateVisit } from "@/server/clinical/application/visit-service";
import { VisitDomainError } from "@/server/clinical/domain/visit-command";
import { assertExpiringMedicinesBoughtOutside, PrescriptionExpiryError } from "@/server/clinical/application/prescription-expiry";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";
import { redactVisit, visitAccessFor } from "@/server/authz/visit-access";

export const runtime = "nodejs";

function serializeVisit(item: Awaited<ReturnType<typeof getVisit>>) {
  return { ...item, visitDate: item.visitDate.toISOString().slice(0, 10), revisitDate: item.revisitDate?.toISOString().slice(0, 10) ?? null, patient: { ...item.patient, birthDate: item.patient.birthDate?.toISOString().slice(0, 10) ?? null } };
}

async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const prisma = getPrismaClient();
    const item = await getVisit((await context.params).id, new PrismaVisitRepository(prisma));
    const access = await visitAccessFor(doctor, "GET /api/clinical/visits/:id");
    // Tình hình thu tiền thuộc nhóm Chi phí: không có quyền xem thì không trả (giao diện thấy cashierEnabled=false và hiddenGroups).
    const payment = access.billing ? await getVisitPaymentInfo(prisma, item.id) : { cashierEnabled: false, paymentEnabled: false, due: 0, paid: 0, outstanding: 0, payments: [], prepay: { required: 0, paid: 0, outstanding: 0 } };
    return Response.json({ item: { ...redactVisit(serializeVisit(item), access), ...payment } });
  } catch (error) {
    if (error instanceof VisitDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_visit_detail_unhandled_error", error, "Không thể tải lượt khám.");
  }
}

async function putHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const id = (await context.params).id;
    await assertExpiringMedicinesBoughtOutside(getPrismaClient(), id);
    const item = await updateVisit(id, input, doctor.id, new PrismaVisitRepository(getPrismaClient()));
    return Response.json({ item: redactVisit(serializeVisit(item), await visitAccessFor(doctor, "PUT /api/clinical/visits/:id")) });
  } catch (error) {
    if (error instanceof VisitDomainError || error instanceof PrescriptionExpiryError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_visit_update_unhandled_error", error, "Không thể cập nhật lượt khám.");
  }
}

export const GET = guardRoute("visit.view", getHandler);
export const PUT = guardRoute("visit.write", putHandler);
