import { z } from "zod";
import { tenantEnv } from "@/server/tenancy/tenant-config";

/**
 * Đọc dữ liệu tham chiếu của EcosystemClinic bằng khóa dịch vụ (chỉ đọc, không cache: người dùng mở màn thì phải thấy bản mới).
 * Hợp đồng: GET /entitlement/staff, /entitlement/branches, /entitlement/roles.
 */
export const EcosystemStaffSchema = z.object({
  items: z.array(z.object({
    id: z.string().uuid(),
    email: z.string(),
    status: z.enum(["INVITED", "ACTIVE", "DISABLED"]),
    isOwner: z.boolean(),
    roles: z.array(z.string()),
    branchIds: z.array(z.string().uuid()).default([]),
  })),
});
export type EcosystemStaff = z.infer<typeof EcosystemStaffSchema>["items"][number];

export const EcosystemBranchesSchema = z.object({
  items: z.array(z.object({ id: z.string().uuid(), name: z.string(), address: z.string().nullable(), phone: z.string().nullable(), isHeadquarters: z.boolean(), isActive: z.boolean() })),
});
export type EcosystemBranch = z.infer<typeof EcosystemBranchesSchema>["items"][number];

export const EcosystemRolesSchema = z.object({
  roles: z.array(z.object({ role: z.string(), permissions: z.array(z.string()) })),
  baseline: z.array(z.string()),
});
export type EcosystemRoles = z.infer<typeof EcosystemRolesSchema>;

/**
 * - `ok`: lấy được dữ liệu.
 * - `disabled`: chưa cấu hình Ecosystem, TH Clinic chạy độc lập.
 * - `unavailable`: đã cấu hình nhưng không gọi được; màn vẫn dùng được, chỉ không có phần đối chiếu.
 */
export type EcosystemRead<T> = { source: "ok"; data: T } | { source: "disabled" } | { source: "unavailable" };
export type StaffResult = { source: "ok"; items: EcosystemStaff[] } | { source: "disabled" } | { source: "unavailable" };

export function createEcosystemReader(options: { baseUrl: string; serviceKey: string; fetchFn?: typeof fetch; timeoutMs?: number }) {
  const { baseUrl, serviceKey, fetchFn = fetch, timeoutMs = 5_000 } = options;
  return {
    async read<T>(path: string, schema: z.ZodType<T>): Promise<EcosystemRead<T>> {
      try {
        const response = await fetchFn(new URL(path, baseUrl), { headers: { "x-service-key": serviceKey }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
        if (!response.ok) throw new Error(`ecosystem_read_http_${response.status}`);
        return { source: "ok", data: schema.parse(await response.json()) };
      } catch (error) {
        // Không log khóa dịch vụ; chỉ tên lỗi và đường dẫn.
        console.error("ecosystem_read_unavailable", { path, errorName: error instanceof Error ? error.name : "UnknownError", errorMessage: error instanceof Error ? error.message : undefined });
        return { source: "unavailable" };
      }
    },
  };
}

function readerFromEnv(env: NodeJS.ProcessEnv, timeoutMs?: number) {
  const baseUrl = env.ECOSYSTEM_URL?.trim();
  const serviceKey = env.ECOSYSTEM_SERVICE_KEY?.trim();
  return baseUrl && serviceKey ? createEcosystemReader({ baseUrl, serviceKey, timeoutMs }) : null;
}

async function readFromEnv<T>(path: string, schema: z.ZodType<T>, env: NodeJS.ProcessEnv, timeoutMs?: number): Promise<EcosystemRead<T>> {
  return readerFromEnv(env, timeoutMs)?.read(path, schema) ?? { source: "disabled" };
}

export async function fetchEcosystemStaff(env: NodeJS.ProcessEnv = tenantEnv(), timeoutMs?: number): Promise<StaffResult> {
  const result = await readFromEnv("/entitlement/staff", EcosystemStaffSchema, env, timeoutMs);
  return result.source === "ok" ? { source: "ok", items: result.data.items } : result;
}

export async function fetchEcosystemBranches(env: NodeJS.ProcessEnv = tenantEnv()): Promise<EcosystemRead<EcosystemBranch[]>> {
  const result = await readFromEnv("/entitlement/branches", EcosystemBranchesSchema, env);
  return result.source === "ok" ? { source: "ok", data: result.data.items } : result;
}

export async function fetchEcosystemRoles(env: NodeJS.ProcessEnv = tenantEnv()): Promise<EcosystemRead<EcosystemRoles>> {
  return readFromEnv("/entitlement/roles", EcosystemRolesSchema, env);
}
