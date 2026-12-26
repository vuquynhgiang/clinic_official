import { getRoleOverrides } from "@/server/authz/role-overrides";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ClinicShell } from "@/app/components/clinic-shell";
import { BrandProvider } from "@/app/components/brand";
import { getBranding } from "@/server/settings/application/branding";
import { brandCss } from "@/shared/brand-palette";
import { PermissionsProvider } from "@/app/components/permissions";
import { effectivePermissions, rbacMode } from "@/server/authz/authorize";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { isParaclinicalStageActive, isVisitPaymentActive } from "@/server/settings/application/settings-service";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { ssoConfig } from "@/server/auth/application/sso-login";
import { isInventoryVisible } from "@/server/inventory/application/inventory-visibility";

import { FEATURE_FLAG_ASSISTANT, isFeatureEnabled } from "@/server/entitlement/feature-flags";
import { isArchivedStatus, isReadOnlyStatus, SUBSCRIPTION_ARCHIVED_MESSAGE } from "@/server/entitlement/read-only";
import { describeSubscription } from "@/server/entitlement/subscription-notice";
import { ecosystemPortalLink, PORTAL_PATHS } from "@/server/entitlement/portal-url";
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
  // Phòng khám đã lưu trữ: không hiện ứng dụng, chỉ một thông báo (ADR D48). API đã bị chặn ở proxy.
  if (isArchivedStatus(entitlementState.entitlement?.status)) {
    return (
      <main style={{ maxWidth: 480, margin: "20vh auto", padding: 24, textAlign: "center", fontFamily: "inherit" }}>
        <h1 style={{ fontSize: 20, marginBottom: 12 }}>Phòng khám đã được lưu trữ</h1>
        <p>{SUBSCRIPTION_ARCHIVED_MESSAGE}</p>
        <form method="post" action="/api/auth/logout" style={{ marginTop: 24 }}><button type="submit">Đăng xuất</button></form>
      </main>
    );
  }
  const subscriptionNotice = describeSubscription(entitlementState, clinicToday(), { isOwner: doctor.isOwner ?? true, renewUrl: ecosystemPortalLink(PORTAL_PATHS.subscription) });
  const mode = rbacMode();
  // "Đổi phòng khám" chỉ có nghĩa khi phòng khám nối đăng nhập một lần và tài khoản gắn tài khoản hệ thống (không phải tài khoản cục bộ tên@slug).
  const canSwitchClinic = Boolean(ssoConfig()) && Boolean((await getPrismaClient().doctorAccount.findUnique({ where: { id: doctor.id }, select: { externalSubject: true } }))?.externalSubject);
  const permissions = mode === "enforce" ? effectivePermissions(doctor, entitlementState, await getRoleOverrides()) : [];
  const branding = await getBranding(getPrismaClient());
  const css = brandCss(branding.color);
  return (
    <>
      {/* Màu chủ đạo của phòng khám: ghi đè token --primary... (sáng và tối); trống thì giữ mặc định trong globals.css. */}
      {css && <style dangerouslySetInnerHTML={{ __html: css }} />}
      <BrandProvider color={branding.color} logoUrl={branding.logoUrl}><PermissionsProvider enforced={mode === "enforce"} permissions={permissions}><ClinicShell clinicName={branding.name} paymentEnabled={await isVisitPaymentActive(getPrismaClient())} paraclinicalActive={await isParaclinicalStageActive(getPrismaClient(), entitlementState)} inventoryVisible={await isInventoryVisible(getPrismaClient(), entitlementState)} displayName={doctor.displayName} roleText={roleSummary(doctor.isOwner ?? true, doctor.roles ?? [])} subscriptionNotice={subscriptionNotice} subscriptionReadOnly={isReadOnlyStatus(entitlementState.entitlement?.status)} assistantEnabled={isFeatureEnabled(entitlementState, FEATURE_FLAG_ASSISTANT)} canSwitchClinic={canSwitchClinic}>{children}</ClinicShell></PermissionsProvider></BrandProvider>
    </>
  );
}
