import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { getPrintIdentityView, PrintIdentityError, savePrintIdentity } from "@/server/settings/application/print-identity";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

async function getHandler(): Promise<Response> {
  try { return Response.json({ item: await getPrintIdentityView(getPrismaClient()) }); }
  catch (error) { return internalErrorResponse("print_identity_get_unhandled_error", error, "Không thể tải cấu hình mẫu in."); }
}

/** Lưu nhận diện phòng khám trên phiếu in. Body: displayName, tagline, workingHours, address, contact, signPlace (trường nào thiếu thì giữ nguyên, chuỗi trống thì xóa). */
async function putHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const input = await request.json().catch(() => null);
  try { return Response.json({ item: await savePrintIdentity(getPrismaClient(), input, doctor.id) }); }
  catch (error) {
    if (error instanceof PrintIdentityError) return domainErrorResponse(error);
    return internalErrorResponse("print_identity_put_unhandled_error", error, "Không thể lưu cấu hình mẫu in.");
  }
}

export const GET = guardRoute("print.manage", getHandler);
export const PUT = guardRoute("print.manage", putHandler);
