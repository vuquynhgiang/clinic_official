import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

/**
 * Hồi quy: Next đóng gói proxy và các route thành nhiều bundle, mỗi bundle nạp riêng module tenant-context. Prisma client là
 * singleton dùng chung, nên tenant mà bundle này đặt (proxy làm mới phiên) phải đọc được từ bản module của bundle kia (bundle đã
 * tạo client). Trước khi sửa, mỗi bản module có kho AsyncLocalStorage riêng và proxy báo "Truy cập CSDL ngoài ngữ cảnh tenant".
 */
describe("ngữ cảnh tenant dùng chung giữa các bản nạp module (bundle)", () => {
  it("tenant đặt bằng bản module thứ nhất đọc được từ bản module thứ hai, và ngược lại", async () => {
    const first = await import("@/server/tenancy/tenant-context");
    vi.resetModules();
    const second = await import("@/server/tenancy/tenant-context");
    expect(second).not.toBe(first); // đúng là hai bản module khác nhau
    const tenant = randomUUID();
    expect(first.runWithTenant(tenant, () => second.currentTenantId())).toBe(tenant);
    expect(second.runWithTenant(tenant, () => first.requireTenantId())).toBe(tenant);
    expect(first.currentTenantId()).toBeNull(); // ra khỏi ngữ cảnh thì không còn tenant
  });
});
