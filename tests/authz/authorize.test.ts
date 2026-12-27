import { describe, expect, it } from "vitest";
import { authorize, effectivePermissions, rbacMode, rolePermissions } from "@/server/authz/authorize";
import { BASELINE_PERMISSIONS, PERMISSIONS, type Permission } from "@/server/authz/permissions";
import { PERMISSION_PLAN_FLAGS, ROLE_PERMISSIONS } from "@/server/authz/role-matrix";
import type { Entitlement, EntitlementState } from "@/server/entitlement/entitlement-client";
import { ASSIGNABLE_ROLES } from "@/shared/ecosystem-roles";

const standalone: EntitlementState = { source: "disabled", entitlement: null };
const plan = (flags: Record<string, boolean>): EntitlementState => ({ source: "live", fetchedAt: new Date(), entitlement: { tenantId: "t", businessType: "CLINIC", status: "ACTIVE", validUntil: null, flags, quotas: {}, issuedAt: "x", ttlSeconds: 300 } as Entitlement });
const can = (roles: string[], permission: Permission, state: EntitlementState = standalone, isOwner = false) => authorize({ roles, isOwner }, permission, state).allowed;
const holders = (permission: Permission) => ["OWNER", ...ASSIGNABLE_ROLES].filter((role) => can(role === "OWNER" ? [] : [role], permission, standalone, role === "OWNER"));

describe("ma trận vai trò → quyền (rbac-spec mục 5)", () => {
  it("mọi vai trò gán được đều có dòng trong ma trận, chỉ chứa quyền thuộc danh mục, và không trùng", () => {
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual([...ASSIGNABLE_ROLES].sort());
    for (const [role, permissions] of Object.entries(ROLE_PERMISSIONS)) {
      expect(new Set(permissions).size, role).toBe(permissions.length);
      for (const permission of permissions) expect(PERMISSIONS, `${role} ${permission}`).toContain(permission);
    }
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
  });

  it("chủ phòng khám có mọi quyền; mọi nhân viên (kể cả chưa gán vai trò) chỉ có quyền cơ bản", () => {
    expect(effectivePermissions({ isOwner: true }, standalone)).toEqual([...PERMISSIONS]);
    expect(effectivePermissions({ roles: [] }, standalone)).toEqual([...BASELINE_PERMISSIONS]);
    expect(effectivePermissions({}, standalone)).toEqual([...BASELINE_PERMISSIONS]);
    expect(rolePermissions({ roles: ["VAI_TRO_LA", "OWNER"] })).toEqual(new Set(BASELINE_PERMISSIONS)); // OWNER là cờ isOwner, không phải vai trò gán được
  });

  it("nhiều vai trò thì cộng quyền", () => {
    const both = new Set(effectivePermissions({ roles: ["RECEPTIONIST", "CASHIER"] }, standalone));
    expect(both.has("patient.manage")).toBe(true);
    expect(both.has("visit.view")).toBe(true);
    expect(both.has("stock.view")).toBe(false);
  });

  it("các quyết định đã duyệt ở mục 11", () => {
    expect(holders("visit.complete")).toEqual(["OWNER", "MANAGER", "DOCTOR"]);
    expect(holders("visit.reopen")).toEqual(["OWNER", "MANAGER"]);
    expect(holders("stock.cost.view")).toEqual(["OWNER", "MANAGER", "STOREKEEPER"]);
    expect(holders("report.manage")).toEqual(["OWNER"]);
    for (const permission of ["org.manage", "workflow.manage", "audit.view"] as const) expect(holders(permission), permission).toEqual(["OWNER"]);
    expect(holders("dataset.clinical")).toEqual(["OWNER", "MANAGER"]);
    expect(holders("staff.manage")).toEqual(["OWNER", "MANAGER"]);
    expect(holders("patient.manage")).toEqual(["OWNER", "MANAGER", "RECEPTIONIST"]);
    expect(holders("stock.receive")).toEqual(["OWNER", "MANAGER", "STOREKEEPER"]);
  });
});

describe("cờ gói giao với quyền vai trò", () => {
  it("gói tắt cờ kho: việc mới (nhập, kiểm kê/chuyển/xuất, bán) biến mất, xem kho và hủy phiếu bán cũ còn (D58); Trợ lý AI theo cờ của nó", () => {
    const noInventory = plan({ ALLOW_INVENTORY: false });
    const owner = effectivePermissions({ isOwner: true }, noInventory);
    for (const permission of ["stock.receive", "stock.adjust", "pharmacy.dispense"] as const) expect(owner).not.toContain(permission);
    for (const permission of ["stock.view", "stock.cost.view", "dataset.inventory", "pharmacy.void"] as const) expect(owner).toContain(permission);
    expect(owner).toContain("catalog.view"); // kê toa vẫn tra được thuốc
    expect(owner).toContain("visit.write");
    expect(effectivePermissions({ roles: ["DOCTOR"] }, plan({ ALLOW_ASSISTANT: false }))).not.toContain("assistant.use");
  });

  it("lý do từ chối phân biệt thiếu vai trò với gói chưa có tính năng", () => {
    expect(authorize({ roles: ["STOREKEEPER"] }, "stock.receive", plan({ ALLOW_INVENTORY: false }))).toEqual({ allowed: false, reason: "DENIED_PLAN" });
    expect(authorize({ roles: ["DOCTOR"] }, "stock.receive", plan({ ALLOW_INVENTORY: false }))).toEqual({ allowed: false, reason: "DENIED_ROLE" });
    expect(authorize({ roles: ["DOCTOR"] }, "stock.view", standalone)).toEqual({ allowed: false, reason: "DENIED_ROLE" });
  });

  it("chưa cấu hình Ecosystem, cờ thiếu hoặc chưa lấy được trạng thái thì coi là bật (không khóa nhầm)", () => {
    for (const state of [standalone, { source: "unknown", entitlement: null } as EntitlementState, plan({})]) expect(can(["STOREKEEPER"], "stock.view", state)).toBe(true);
    expect(Object.values(PERMISSION_PLAN_FLAGS).every((flag) => typeof flag === "string")).toBe(true);
  });
});

describe("RBAC_MODE", () => {
  const mode = (value?: string) => rbacMode({ RBAC_MODE: value } as unknown as NodeJS.ProcessEnv);
  it("mặc định và giá trị lạ là off; nhận shadow và enforce không phân biệt hoa thường", () => {
    expect([mode(), mode(""), mode("bat-lung-tung"), mode("OFF")]).toEqual(["off", "off", "off", "off"]);
    expect([mode("shadow"), mode(" Enforce ")]).toEqual(["shadow", "enforce"]);
  });
});
