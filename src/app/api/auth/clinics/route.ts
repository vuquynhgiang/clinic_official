import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { listSwitchableClinics } from "@/server/auth/application/clinic-switch";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

/** Popup "Đổi phòng khám": các phòng khám của chính người đang đăng nhập (xem clinic-switch.ts). */
export async function GET(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    return Response.json(await listSwitchableClinics(getPrismaClient(), doctor.id), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return internalErrorResponse("auth_clinics_unhandled_error", error, "Không thể tải danh sách phòng khám.");
  }
}
