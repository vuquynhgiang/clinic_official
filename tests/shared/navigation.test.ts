import { describe, expect, it } from "vitest";
import type { Permission } from "@/server/authz/permissions";
import { firstAllowedPath, NAV_PERMISSIONS } from "@/shared/navigation";

const can = (...granted: Permission[]) => (permission: Permission) => granted.includes(permission);

describe("điều hướng theo quyền", () => {
  it("trang đầu tiên vào được theo thứ tự ưu tiên công việc hằng ngày", () => {
    expect(firstAllowedPath(can("appointment.view", "patient.view"))).toBe("/appointments");
    expect(firstAllowedPath(can("visit.view", "patient.view"))).toBe("/visits");
    expect(firstAllowedPath(can("stock.view", "catalog.view", "report.view"))).toBe("/inventory/stock");
    expect(firstAllowedPath(can("catalog.view"))).toBe("/inventory/medicines");
    expect(firstAllowedPath(can("report.view"))).toBe("/reports");
  });
  it("không có quyền nào thì về Cấu hình hệ thống (quyền cơ bản org.view luôn có)", () => {
    expect(firstAllowedPath(can())).toBe("/settings");
    expect(NAV_PERMISSIONS["/settings"]).toBe("org.view");
  });
});
