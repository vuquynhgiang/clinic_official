import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { resetRolePermissions, RoleDomainError, saveRolePermissions } from "@/server/authz/role-service";
import { getPrismaClient } from "@/server/db/prisma";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

type Context = { params: Promise<{ role: string }> };

async function putHandler(request: Request, context: Context): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const body = await request.json().catch(() => null);
  try { return Response.json(await saveRolePermissions(getPrismaClient(), doctor.id, (await context.params).role, body)); }
  catch (error) {
    if (error instanceof RoleDomainError) return domainErrorResponse(error);
    return internalErrorResponse("role_update_unhandled_error", error, "Không thể lưu quyền của vai trò.");
  }
}

/** Khôi phục quyền mặc định của vai trò. */
async function deleteHandler(_request: Request, context: Context): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try { return Response.json(await resetRolePermissions(getPrismaClient(), doctor.id, (await context.params).role)); }
  catch (error) {
    if (error instanceof RoleDomainError) return domainErrorResponse(error);
    return internalErrorResponse("role_reset_unhandled_error", error, "Không thể khôi phục quyền mặc định.");
  }
}

export const PUT = guardRoute("staff.manage", putHandler);
export const DELETE = guardRoute("staff.manage", deleteHandler);
