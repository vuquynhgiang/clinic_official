import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { getNationalRxSettings, listDoctorReadiness, NationalRxSettingsError, saveNationalRxSettings } from "@/server/integrations/national-rx/settings";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

async function getHandler(): Promise<Response> {
  try {
    const prisma = getPrismaClient();
    return Response.json({ item: await getNationalRxSettings(prisma), doctors: await listDoctorReadiness(prisma) });
  } catch (error) { return internalErrorResponse("national_rx_settings_get_unhandled_error", error, "Không thể tải cấu hình đơn thuốc quốc gia."); }
}

/** Lưu cấu hình cơ sở: enabled, facilityInsuranceCode (đúng 5 ký tự), facilityLinkCode. Trường thiếu thì giữ nguyên, chuỗi trống thì xóa. */
async function putHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const input = await request.json().catch(() => null);
  try {
    const prisma = getPrismaClient();
    const item = await saveNationalRxSettings(prisma, input, doctor.id);
    return Response.json({ item, doctors: await listDoctorReadiness(prisma) });
  } catch (error) {
    if (error instanceof NationalRxSettingsError) return domainErrorResponse(error);
    return internalErrorResponse("national_rx_settings_put_unhandled_error", error, "Không thể lưu cấu hình đơn thuốc quốc gia.");
  }
}

export const GET = guardRoute("integration.manage", getHandler);
export const PUT = guardRoute("integration.manage", putHandler);
