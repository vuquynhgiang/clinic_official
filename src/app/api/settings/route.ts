import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { getSettings, SettingsDomainError, updateSettings } from "@/server/settings/application/settings-service";
import { getNationalRxSection, NationalRxSettingsError, saveNationalRxSettings } from "@/server/integrations/national-rx/settings";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { canNow, forbiddenResponse, guardRoute } from "@/server/authz/guards";
import { ORGANIZATION_PERMISSIONS } from "@/shared/navigation";

export const runtime = "nodejs";

const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

// Chưa có RBAC: mọi tài khoản hiện là chủ phòng khám nên đều xem và sửa được. Khi có vai trò, kiểm tra OWNER ở đây.
/** Thêm phần cấu hình đơn thuốc quốc gia (mã cơ sở, công tắc, bác sĩ đủ hồ sơ) vào phản hồi cấu hình doanh nghiệp. */
const withNationalRx = async <T extends object>(view: T) => ({ ...view, nationalRx: await getNationalRxSection(getPrismaClient()) });

async function getHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try { return Response.json(await withNationalRx(await getSettings(getPrismaClient(), await getEntitlementState()))); }
  catch (error) { return internalErrorResponse("settings_get_unhandled_error", error, "Không thể tải cấu hình."); }
}

async function putHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  const body = await request.json().catch(() => null);
  // Cổng chung chỉ cần một trong hai quyền; từng phần của yêu cầu cần đúng quyền của phần đó (tên: org.manage, quy trình: workflow.manage).
  const { nationalRx, ...settingsBody } = (body ?? {}) as { nationalRx?: unknown; businessName?: unknown; workflow?: unknown; paraclinicalPayTiming?: unknown; assistantMonthlyCredits?: unknown };
  const parts = settingsBody;
  // Mã bảo hiểm, mã liên thông cơ sở và công tắc đơn thuốc quốc gia thuộc thông tin doanh nghiệp nên cùng quyền sửa tên.
  if ((nationalRx !== undefined && !(await canNow(doctor, "org.manage"))) || ((parts.businessName !== undefined || parts.assistantMonthlyCredits !== undefined) && !(await canNow(doctor, "org.manage"))) || ((parts.workflow !== undefined || parts.paraclinicalPayTiming !== undefined) && !(await canNow(doctor, "workflow.manage")))) return forbiddenResponse("DENIED_ROLE");
  try {
    // Phần đơn thuốc quốc gia kiểm tra trước (dễ sai nhất) để nếu hợp lệ thì phần còn lại mới được lưu.
    if (nationalRx !== undefined) await saveNationalRxSettings(getPrismaClient(), nationalRx, doctor.id);
    return Response.json(await withNationalRx(await updateSettings(getPrismaClient(), doctor.id, await getEntitlementState(), settingsBody)));
  }
  catch (error) {
    if (error instanceof SettingsDomainError || error instanceof NationalRxSettingsError) return domainErrorResponse(error);
    return internalErrorResponse("settings_update_unhandled_error", error, "Không thể lưu cấu hình.");
  }
}

export const GET = guardRoute(ORGANIZATION_PERMISSIONS, getHandler, { any: true });
export const PUT = guardRoute(["org.manage", "workflow.manage"], putHandler, { any: true });
