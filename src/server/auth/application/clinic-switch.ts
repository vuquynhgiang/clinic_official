import type { PrismaClient } from "@/generated/prisma/client";
import { ssoConfig } from "./sso-login";

/** Một phòng khám trong popup "Đổi phòng khám". `switchUrl` đi qua đăng nhập một lần của phòng khám đó (không gõ lại mật khẩu khi phiên hệ thống còn hạn). */
export type SwitchableClinic = { tenantId: string; name: string; status: string; isOwner: boolean; roles: string[]; current: boolean; switchUrl: string };
export type ClinicSwitchResult =
  | { kind: "ok"; items: SwitchableClinic[] }
  /** not_configured: phòng khám chưa nối đăng nhập một lần; local_account: tài khoản cục bộ (tên@slug), không gắn tài khoản hệ thống. */
  | { kind: "not_configured" | "local_account" | "unavailable" };

/**
 * Các phòng khám của người đang đăng nhập, hỏi Ecosystem bằng khóa dịch vụ của phòng khám này (`POST /sso/clinics`). Ecosystem chỉ trả khi
 * thành viên thuộc chính phòng khám của khóa, nên chỉ gọi cho tài khoản của phiên hiện tại (route tự lấy từ phiên, không nhận id từ client).
 */
export async function listSwitchableClinics(prisma: Pick<PrismaClient, "doctorAccount">, doctorId: string, fetchFn: typeof fetch = fetch): Promise<ClinicSwitchResult> {
  const cfg = ssoConfig();
  if (!cfg) return { kind: "not_configured" };
  const account = await prisma.doctorAccount.findUnique({ where: { id: doctorId }, select: { externalSubject: true } });
  if (!account?.externalSubject) return { kind: "local_account" };
  try {
    const response = await fetchFn(`${cfg.apiUrl}/sso/clinics`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-service-key": cfg.serviceKey },
      body: JSON.stringify({ tenant_user_id: account.externalSubject }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return { kind: "unavailable" };
    const body = await response.json() as { items?: Array<{ tenant_id: string; tenant_name: string; status: string; is_owner: boolean; roles: string[]; current: boolean; thclinic_url: string | null }> };
    return {
      kind: "ok",
      items: (body.items ?? []).filter((item) => item.thclinic_url).map((item) => ({
        tenantId: item.tenant_id, name: item.tenant_name, status: item.status, isOwner: item.is_owner, roles: item.roles, current: item.current,
        switchUrl: `${item.thclinic_url!.replace(/\/+$/, "")}/api/auth/sso/start`,
      })),
    };
  } catch {
    return { kind: "unavailable" };
  }
}
