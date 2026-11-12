import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { assignTemporaryRegistrationNumbers } from "@/server/medicine/application/medicine-national-import";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

/** Gán mã đăng ký tạm cho thuốc chưa có số đăng ký (chỉ để chạy thử luồng; thay bằng số thật trước khi gửi quốc gia). */
async function postHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    return Response.json({ item: await assignTemporaryRegistrationNumbers(getPrismaClient(), doctor.id) });
  } catch (error) { return internalErrorResponse("medicine_temp_registration_unhandled_error", error, "Không thể gán mã tạm."); }
}

export const POST = guardRoute("catalog.manage", postHandler);
