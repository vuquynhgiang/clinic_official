import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ authenticated: false }, { status: 401 });
    return Response.json({ authenticated: true, doctor: { displayName: doctor.displayName } });
  } catch (error) {
    return internalErrorResponse("auth_session_get_unhandled_error", error, "Không thể kiểm tra phiên đăng nhập.");
  }
}
