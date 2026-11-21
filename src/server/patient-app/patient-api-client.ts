import { z } from "zod";
import type { PatientEvent } from "./event-builders";
import { tenantEnv } from "@/server/tenancy/tenant-config";

/** Hợp đồng với patient-api (xem docs/patient-app-giai-doan-1.md mục 7). Xác thực bằng khóa dịch vụ Ecosystem của phòng khám. */
export type IndexItem = { externalPatientId: string; phone: string | null; fullName: string; birthYear: number | null };

const IndexResultSchema = z.object({ upserted: z.number(), removed: z.number() });
const EventsResultSchema = z.object({ accepted: z.number(), stale: z.number(), unlinked: z.array(z.string()) });
const LinksSchema = z.object({
  items: z.array(z.object({ linkId: z.string().uuid(), externalPatientId: z.string(), status: z.enum(["LINKED", "REVOKED"]), changedAt: z.string() })),
  nextCursor: z.number().int().nonnegative(),
});
export type PatientLinkChange = z.infer<typeof LinksSchema>["items"][number];

/** `PLAN_DISABLED`: gói chưa bật app bệnh nhân hoặc đã tạm ngưng (patient-api trả 403). `UNREACHABLE`: không gọi được. */
export class PatientApiError extends Error {
  constructor(readonly code: "PLAN_DISABLED" | "UNAUTHORIZED" | "UNREACHABLE" | "BAD_RESPONSE", message: string) { super(message); }
}

export type PatientApiClient = ReturnType<typeof createPatientApiClient>;

export function createPatientApiClient(options: { baseUrl: string; serviceKey: string; fetchFn?: typeof fetch; timeoutMs?: number }) {
  const { baseUrl, serviceKey, fetchFn = fetch, timeoutMs = 15_000 } = options;

  async function call<T>(path: string, init: RequestInit, schema: z.ZodType<T>): Promise<T> {
    let response: Response;
    try {
      response = await fetchFn(new URL(path, baseUrl), { ...init, headers: { ...init.headers, "x-service-key": serviceKey, "content-type": "application/json" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    } catch (error) {
      // Không log khóa dịch vụ; chỉ tên lỗi.
      console.error("patient_api_unreachable", { path, errorName: error instanceof Error ? error.name : "UnknownError" });
      throw new PatientApiError("UNREACHABLE", "Không kết nối được dịch vụ app bệnh nhân.");
    }
    if (response.status === 401) throw new PatientApiError("UNAUTHORIZED", "Khóa dịch vụ không hợp lệ hoặc đã bị thu hồi.");
    if (response.status === 403) throw new PatientApiError("PLAN_DISABLED", "Gói hiện tại chưa bật app bệnh nhân hoặc đã tạm ngưng.");
    if (!response.ok) throw new PatientApiError("BAD_RESPONSE", `Dịch vụ app bệnh nhân trả lỗi ${response.status}.`);
    try { return schema.parse(await response.json()); } catch { throw new PatientApiError("BAD_RESPONSE", "Dịch vụ app bệnh nhân trả dữ liệu không hợp lệ."); }
  }

  return {
    putIndex: (clinicName: string | null, items: IndexItem[]) => call("/service/patient-index", { method: "PUT", body: JSON.stringify({ clinicName, items }) }, IndexResultSchema),
    postEvents: (events: PatientEvent[]) => call("/service/patient-events", { method: "POST", body: JSON.stringify({ events }) }, EventsResultSchema),
    getLinks: (cursor: number, limit = 200) => call(`/service/patient-links?cursor=${cursor}&limit=${limit}`, { method: "GET" }, LinksSchema),
  };
}

/** Chưa cấu hình PATIENT_API_URL hoặc khóa dịch vụ thì trả null (tính năng không khả dụng, TH Clinic chạy như cũ). */
export function patientApiClientFromEnv(env: NodeJS.ProcessEnv = tenantEnv()): PatientApiClient | null {
  const baseUrl = env.PATIENT_API_URL?.trim();
  const serviceKey = env.ECOSYSTEM_SERVICE_KEY?.trim();
  return baseUrl && serviceKey ? createPatientApiClient({ baseUrl, serviceKey }) : null;
}
