import { getRoleOverrides } from "@/server/authz/role-overrides";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ClinicShell } from "@/app/components/clinic-shell";
import { PermissionsProvider } from "@/app/components/permissions";
import { effectivePermissions, rbacMode } from "@/server/authz/authorize";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { isCashierStageActive, isParaclinicalStageActive } from "@/server/settings/application/settings-service";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { ssoConfig } from "@/server/auth/application/sso-login";
import { ecosystemPortalLink } from "@/server/entitlement/portal-url";
import { tenantEnv } from "@/server/tenancy/tenant-config";

/** Trang chọn phòng khám của Ecosystem (một tài khoản cho nhiều phòng khám); null khi chưa nối Ecosystem. */
const switchClinicUrl = () => (ssoConfig() ? ecosystemPortalLink("/chon-don-vi", tenantEnv()) : null);
import { FEATURE_FLAG_ASSISTANT, isFeatureEnabled } from "@/server/entitlement/feature-flags";
import { isReadOnlyStatus } from "@/server/entitlement/read-only";
import { describeSubscription } from "@/server/entitlement/subscription-notice";
import { roleSummary } from "@/shared/ecosystem-roles";
import { clinicToday } from "@/shared/clinic-date";

// Layout dùng chung cho mọi trang trong khu vực clinic (trừ /login và /visits/[id]/print*).
// Trước đây mỗi page.tsx tự bọc <ClinicShell>, nên mỗi lần chuyển trang Next.js unmount/mount
// lại toàn bộ ClinicShell — health-check polling trong đó bị khởi động lại liên tục. Đặt
// ClinicShell ở layout khiến Next.js giữ nguyên component qua các lần điều hướng con.
export default async function ClinicLayout({ children }: { children: ReactNode }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  // Banner thuê bao lấy từ Ecosystem (cache 5'); layout giữ nguyên khi chuyển trang nên banner cập nhật khi tải lại trang.
  const entitlementState = await getEntitlementState();
  const subscriptionNotice = describeSubscription(entitlementState, clinicToday());
  const mode = rbacMode();
  const permissions = mode === "enforce" ? effectivePermissions(doctor, entitlementState, await getRoleOverrides()) : [];
  return <PermissionsProvider enforced={mode === "enforce"} permissions={permissions}><ClinicShell cashierEnabled={await isCashierStageActive(getPrismaClient())} paraclinicalActive={await isParaclinicalStageActive(getPrismaClient(), entitlementState)} displayName={doctor.displayName} roleText={roleSummary(doctor.isOwner ?? true, doctor.roles ?? [])} subscriptionNotice={subscriptionNotice} subscriptionReadOnly={isReadOnlyStatus(entitlementState.entitlement?.status)} assistantEnabled={isFeatureEnabled(entitlementState, FEATURE_FLAG_ASSISTANT)} switchClinicUrl={switchClinicUrl()}>{children}</ClinicShell></PermissionsProvider>;
}
