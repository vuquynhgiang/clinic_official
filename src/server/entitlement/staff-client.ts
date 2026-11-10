import { z } from "zod";

/** Hợp đồng `GET /entitlement/staff` của EcosystemClinic: nhân sự của đúng tenant gắn với khóa dịch vụ. */
export const EcosystemStaffSchema = z.object({
  items: z.array(z.object({
    id: z.string().uuid(),
    email: z.string(),
    status: z.enum(["INVITED", "ACTIVE", "DISABLED"]),
    isOwner: z.boolean(),
    roles: z.array(z.string()),
  })),
});
export type EcosystemStaff = z.infer<typeof EcosystemStaffSchema>["items"][number];

/**
 * - `ok`: lấy được danh sách.
 * - `disabled`: chưa cấu hình Ecosystem, TH Clinic quản lý tài khoản hoàn toàn cục bộ.
 * - `unavailable`: đã cấu hình nhưng không gọi được; màn tài khoản vẫn dùng được, chỉ không có phần đối chiếu.
 */
export type StaffResult = { source: "ok"; items: EcosystemStaff[] } | { source: "disabled" } | { source: "unavailable" };

export function createStaffClient(options: { baseUrl: string; serviceKey: string; fetchFn?: typeof fetch; timeoutMs?: number }) {
  const { baseUrl, serviceKey, fetchFn = fetch, timeoutMs = 5_000 } = options;
  return {
    /** Kéo theo yêu cầu (khi mở màn Tài khoản), không cache: danh sách nhân sự phải mới. */
    async get(): Promise<StaffResult> {
      try {
        const response = await fetchFn(new URL("/entitlement/staff", baseUrl), { headers: { "x-service-key": serviceKey }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
        if (!response.ok) throw new Error(`ecosystem_staff_http_${response.status}`);
        return { source: "ok", items: EcosystemStaffSchema.parse(await response.json()).items };
      } catch (error) {
        console.error("ecosystem_staff_unavailable", { errorName: error instanceof Error ? error.name : "UnknownError", errorMessage: error instanceof Error ? error.message : undefined });
        return { source: "unavailable" };
      }
    },
  };
}

export async function fetchEcosystemStaff(env: NodeJS.ProcessEnv = process.env): Promise<StaffResult> {
  const baseUrl = env.ECOSYSTEM_URL?.trim();
  const serviceKey = env.ECOSYSTEM_SERVICE_KEY?.trim();
  return baseUrl && serviceKey ? createStaffClient({ baseUrl, serviceKey }).get() : { source: "disabled" };
}
