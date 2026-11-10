import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaParaclinicalRepository } from "@/server/clinical/adapters/prisma-paraclinical-repository";
import { parseServiceCreate, ParaclinicalDomainError } from "@/server/clinical/domain/paraclinical-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { canNow, guardRoute } from "@/server/authz/guards";
import { paraclinicalGate } from "../gate";

export const runtime = "nodejs";

/** Danh mục dịch vụ. Mặc định chỉ dịch vụ đang dùng; `?all=1` (dịch vụ đã ngừng) chỉ cho người quản lý danh mục. */
async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const all = new URL(request.url).searchParams.get("all") === "1" && await canNow(doctor, "paraclinical.catalog");
    return Response.json({ items: await new PrismaParaclinicalRepository(getPrismaClient()).listServices(all) });
  } catch (error) { return internalErrorResponse("paraclinical_services_list_unhandled_error", error, "Không thể tải danh mục dịch vụ."); }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const denied = await paraclinicalGate();
    if (denied) return denied;
    const input = parseServiceCreate(await request.json().catch(() => null));
    return Response.json({ item: await new PrismaParaclinicalRepository(getPrismaClient()).createService(input, doctor.id) }, { status: 201 });
  } catch (error) {
    if (error instanceof ParaclinicalDomainError) return domainErrorResponse(error);
    return internalErrorResponse("paraclinical_service_create_unhandled_error", error, "Không thể tạo dịch vụ.");
  }
}

export const GET = guardRoute(["paraclinical.order", "paraclinical.perform", "paraclinical.catalog"], getHandler, { any: true });
export const POST = guardRoute("paraclinical.catalog", postHandler);
