import { z } from "zod";
import { cookies } from "next/headers";
import { getPrismaClient } from "@/server/db/prisma";
import { changePassword, AuthError, getAuthenticatedDoctor } from "@/server/auth/application/auth-service";
import { SESSION_COOKIE } from "@/server/auth/domain/session";

export const runtime = "nodejs";

const schema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(12).max(200) });

export async function POST(request: Request): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const prisma = getPrismaClient();
    const doctor = await getAuthenticatedDoctor(prisma, token);
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const body = schema.parse(await request.json());
    await changePassword(prisma, { ...body, doctorId: doctor.id, currentSessionId: doctor.sessionId });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof AuthError || error instanceof z.ZodError) return Response.json({ error: { code: "VALIDATION_ERROR", message: error instanceof AuthError ? error.message : "Mật khẩu mới chưa hợp lệ." } }, { status: 400 });
    console.error("auth_change_password_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể đổi mật khẩu." } }, { status: 500 });
  }
}
