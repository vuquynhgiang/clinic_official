import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { AccountDomainError, setAccountActive, setAccountRoles, updateDoctorProfile } from "@/server/accounts/application/account-service";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { fetchEcosystemStaff } from "@/server/entitlement/staff-client";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

async function patchHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { active?: unknown; roles?: unknown; isOwner?: unknown; profile?: unknown } | null;
  try {
    if (body?.profile !== undefined) {
      if (typeof body.profile !== "object" || body.profile === null || Array.isArray(body.profile)) throw new AccountDomainError("VALIDATION_ERROR", "Hồ sơ hành nghề không hợp lệ.");
      await updateDoctorProfile(getPrismaClient(), doctor.id, id, body.profile as Record<string, unknown>);
      if (body.active === undefined && body.roles === undefined && body.isOwner === undefined) return new Response(null, { status: 204 });
    }
    if (body && (body.roles !== undefined || body.isOwner !== undefined)) await setAccountRoles(getPrismaClient(), doctor.id, id, body);
    if (body?.active !== undefined || !body || (body.roles === undefined && body.isOwner === undefined)) await setAccountActive(getPrismaClient(), doctor.id, await getEntitlementState(), await fetchEcosystemStaff(), id, body?.active);
    return new Response(null, { status: 204 });
  }
  catch (error) {
    if (error instanceof AccountDomainError) return domainErrorResponse(error);
    return internalErrorResponse("accounts_update_unhandled_error", error, "Không thể cập nhật tài khoản.");
  }
}

export const PATCH = guardRoute("staff.manage", patchHandler);
