import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { disconnectPrisma } from "@/server/db/prisma";
import { enterTenantForTests } from "@/server/tenancy/tenant-context";
import { adminUrl, appUrl } from "./tenancy-database";

/**
 * Chạy bộ test cũ ở chế độ database dùng chung: mỗi FILE test là một tenant riêng (UUID mới, dữ liệu nạp sẵn sao từ tenant mẫu),
 * kết nối bằng vai trò ứng dụng không bỏ qua RLS. Test không biết gì về tenant; mọi truy vấn của nó đi qua RLS.
 */
const ADMIN_URL = adminUrl(); // tính trước khi đổi DATABASE_URL (adminUrl/appUrl suy từ URL test gốc)
const APP_URL = appUrl();
process.env.TENANCY_TEST = "shared";
process.env.TENANCY_MODE = "shared";
process.env.TENANCY_ADMIN_URL = ADMIN_URL;
process.env.DATABASE_URL = APP_URL;

const tenantId = randomUUID();

beforeAll(async () => {
  enterTenantForTests(tenantId); // đồng bộ, trước mọi await: để hook và test chạy sau thừa hưởng ngữ cảnh
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query("SELECT provision_tenant($1)", [tenantId]);
  await admin.end();
});
beforeEach(() => enterTenantForTests(tenantId));
afterAll(async () => { await disconnectPrisma(); });
