import { after } from "next/server";
import { getPrismaClient } from "@/server/db/prisma";
import { patientApiClientFromEnv } from "./patient-api-client";
import { runPatientAppSync } from "./sync-service";
import { currentTenantId } from "@/server/tenancy/tenant-context";

/** Khoảng tối thiểu giữa hai lượt tự đồng bộ trong cùng một tiến trình, để lưu hồ sơ liên tiếp không dội vào patient-api. */
const MIN_INTERVAL_MS = 30_000;
const lastAutoRunByTenant = new Map<string, number>();

/**
 * Sau khi một request thêm hoặc sửa hồ sơ bệnh nhân thành công, đồng bộ nền (chạy sau khi đã trả lời người dùng). Lỗi không bao giờ
 * làm hỏng thao tác gốc. Chưa cấu hình, chưa bật hay đang ngoài phạm vi request thì không làm gì.
 */
export function schedulePatientAppSync(options: { force?: boolean } = {}): void {
  const client = patientApiClientFromEnv();
  if (!client) return;
  const scope = currentTenantId() ?? "default";
  try {
    after(async () => {
      const now = Date.now();
      // Sự kiện khám bệnh hoặc bán thuốc đẩy ngay (force); chỉ việc sửa hồ sơ bệnh nhân mới bị giãn cách.
      if (!options.force && now - (lastAutoRunByTenant.get(scope) ?? 0) < MIN_INTERVAL_MS) return;
      lastAutoRunByTenant.set(scope, now);
      try { await runPatientAppSync(getPrismaClient(), client); } catch (error) {
        console.error("patient_app_auto_sync_failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
      }
    });
  } catch {
    // Ngoài phạm vi request (ví dụ trong test): bỏ qua.
  }
}
