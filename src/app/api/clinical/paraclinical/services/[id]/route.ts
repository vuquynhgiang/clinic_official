import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaParaclinicalRepository } from "@/server/clinical/adapters/prisma-paraclinical-repository";
import { parseParaclinicalId, parseServiceUpdate, ParaclinicalDomainError } from "@/server/clinical/domain/paraclinical-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";
import { paraclinicalGate } from "../../gate";

export const runtime = "nodejs";

/** Sửa tên, giá hoặc ngừng/dùng lại dịch vụ. Mã không đổi; đổi giá không ảnh hưởng chỉ định đã có (giá đã chụp lại). */
async function patchHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const denied = await paraclinicalGate();
    if (denied) return denied;
    const id = parseParaclinicalId((await context.params).id);
    const patch = parseServiceUpdate(await request.json().catch(() => null));
    return Response.json({ item: await new PrismaParaclinicalRepository(getPrismaClient()).updateService(id, patch, doctor.id) });
  } catch (error) {
    if (error instanceof ParaclinicalDomainError) return domainErrorResponse(error);
    return internalErrorResponse("paraclinical_service_update_unhandled_error", error, "Không thể cập nhật dịch vụ.");
  }
}

export const PATCH = guardRoute("paraclinical.catalog", patchHandler);
