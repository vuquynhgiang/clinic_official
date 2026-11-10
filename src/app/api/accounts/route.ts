import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { createAccount, AccountDomainError, listAccounts } from "@/server/accounts/application/account-service";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { fetchEcosystemStaff } from "@/server/entitlement/staff-client";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

// Chưa có RBAC: mọi tài khoản hiện là chủ phòng khám nên đều quản lý được tài khoản. Khi có vai trò, kiểm tra OWNER ở đây và ở các route con.
async function getHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try { return Response.json(await listAccounts(getPrismaClient(), await getEntitlementState(), await fetchEcosystemStaff(), doctor.id)); }
  catch (error) { return internalErrorResponse("accounts_list_unhandled_error", error, "Không thể tải danh sách tài khoản."); }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  try { return Response.json(await createAccount(getPrismaClient(), doctor.id, await getEntitlementState(), await fetchEcosystemStaff(), body ?? {}), { status: 201 }); }
  catch (error) {
    if (error instanceof AccountDomainError) return domainErrorResponse(error);
    return internalErrorResponse("accounts_create_unhandled_error", error, "Không thể tạo tài khoản.");
  }
}

export const GET = guardRoute("staff.view", getHandler);
export const POST = guardRoute("staff.manage", postHandler);
