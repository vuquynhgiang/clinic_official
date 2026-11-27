import "dotenv/config";
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/** Bộ test cũ chạy trên database dùng chung nhiều tenant (RLS): `npm run test:shared`. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    env: { RBAC_MODE: "off" },
    include: ["tests/**/*.test.ts"],
    // Test của proxy gọi trực tiếp với NextRequest không có tên miền tenant: ở chế độ nhiều tenant proxy trả 404 theo thiết kế
    // (đã có test riêng ở tests/tenancy/tenant-routing.test.ts và kiểm tra chạy thật bằng next dev).
    // diagnosis-catalog: phòng khám tự nhập ICD-10 chỉ có ở database riêng; ở database dùng chung bị chặn (kiểm tra ở tests/tenancy/operations.test.ts).
    exclude: ["tests/tenancy/**", "tests/auth/proxy.integration.test.ts", "tests/entitlement/read-only-guard.test.ts", "tests/clinical/diagnosis-catalog.integration.test.ts", "**/node_modules/**"],
    globalSetup: ["tests/tenancy/shared-global-setup.ts"],
    setupFiles: ["tests/tenancy/shared-setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
