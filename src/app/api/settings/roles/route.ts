import { guardRoute } from "@/server/authz/guards";
import { ORGANIZATION_PERMISSIONS } from "@/shared/navigation";
import { listRoles } from "@/server/authz/role-service";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

async function getHandler(): Promise<Response> {
  try { return Response.json({ roles: await listRoles(getPrismaClient()) }); }
  catch (error) { return internalErrorResponse("roles_list_unhandled_error", error, "Không thể tải danh sách vai trò."); }
}

export const GET = guardRoute(ORGANIZATION_PERMISSIONS, getHandler, { any: true });
