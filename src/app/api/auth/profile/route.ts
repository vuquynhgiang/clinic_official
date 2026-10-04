import { cookies } from "next/headers";
import { z } from "zod";
import { getPrismaClient } from "@/server/db/prisma";
import { getAuthenticatedDoctor, changePassword, AuthError } from "@/server/auth/application/auth-service";
import { SESSION_COOKIE } from "@/server/auth/domain/session";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";
const profileSchema = z.object({ displayName: z.string().trim().min(1, "Tên hiển thị là bắt buộc.").max(200) });
const passwordSchema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(12, "Mật khẩu mới phải có ít nhất 12 ký tự.") });

async function current() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? { token, doctor: await getAuthenticatedDoctor(getPrismaClient(), token) } : null;
}

export async function GET() {
  try {
    const auth = await current();
    if (!auth?.doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    return Response.json({ doctor: { username: auth.doctor.username, displayName: auth.doctor.displayName } });
  } catch (error) {
    return internalErrorResponse("auth_profile_get_unhandled_error", error, "Không thể tải hồ sơ cá nhân.");
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await current();
    if (!auth?.doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const body = await request.json() as { displayName?: unknown; currentPassword?: unknown; newPassword?: unknown };
    const prisma = getPrismaClient();
    if (typeof body.currentPassword === "string" || typeof body.newPassword === "string") {
      const values = passwordSchema.parse(body);
      await changePassword(prisma, { doctorId: auth.doctor.id, currentPassword: values.currentPassword, newPassword: values.newPassword, currentSessionId: auth.doctor.sessionId });
      return Response.json({ ok: true });
    }
    const values = profileSchema.parse(body);
    const doctor = await prisma.doctorAccount.update({ where: { id: auth.doctor.id }, data: { displayName: values.displayName } });
    return Response.json({ doctor: { username: doctor.username, displayName: doctor.displayName } });
  } catch (error) {
    if (error instanceof AuthError || error instanceof z.ZodError) return Response.json({ error: { code: "VALIDATION_ERROR", message: error instanceof AuthError ? error.message : error.issues[0]?.message ?? "Dữ liệu không hợp lệ." } }, { status: 400 });
    return internalErrorResponse("auth_profile_patch_unhandled_error", error, "Không thể cập nhật hồ sơ.");
  }
}
