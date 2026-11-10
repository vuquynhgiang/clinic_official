import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { AccountDomainError, resetAccountPassword } from "@/server/accounts/application/account-service";
import { getPrismaClient } from "@/server/db/prisma";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { password?: unknown } | null;
  try { await resetAccountPassword(getPrismaClient(), doctor.id, id, body?.password); return new Response(null, { status: 204 }); }
  catch (error) {
    if (error instanceof AccountDomainError) return domainErrorResponse(error);
    return internalErrorResponse("accounts_reset_password_unhandled_error", error, "Không thể đặt lại mật khẩu.");
  }
}
