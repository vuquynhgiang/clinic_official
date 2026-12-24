import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({ current: { source: "disabled", entitlement: null } as { source: string; entitlement: { status: string | null; flags: Record<string, boolean> } | null } }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => state.current }));

import { proxy } from "@/proxy";
import { isArchivedStatus, isReadOnlyStatus, isWriteApiRequest } from "@/server/entitlement/read-only";

const live = (status: string | null, flags: Record<string, boolean> = {}) => { state.current = { source: "live", entitlement: { status, flags } }; };
const call = (method: string, path: string, headers: Record<string, string> = { cookie: "thclinic_session=token" }) => proxy(new NextRequest(`http://localhost${path}`, { method, headers }));

beforeEach(() => { state.current = { source: "disabled", entitlement: null }; });

describe("isReadOnlyStatus / isWriteApiRequest", () => {
  it("chỉ SUSPENDED là chỉ xem; ARCHIVED là chặn hẳn, không phải chỉ xem (ADR D48)", () => {
    expect(isReadOnlyStatus("SUSPENDED")).toBe(true);
    for (const status of ["TRIAL", "ACTIVE", "GRACE_PERIOD", "ARCHIVED", null, undefined] as const) expect(isReadOnlyStatus(status)).toBe(false);
    expect(isArchivedStatus("ARCHIVED")).toBe(true);
    for (const status of ["TRIAL", "ACTIVE", "GRACE_PERIOD", "SUSPENDED", null, undefined] as const) expect(isArchivedStatus(status)).toBe(false);
  });
  it("chỉ API ghi mới bị coi là ghi", () => {
    expect(isWriteApiRequest("POST", "/api/inventory/receipts")).toBe(true);
    expect(isWriteApiRequest("patch", "/api/clinical/visits/1")).toBe(true);
    expect(isWriteApiRequest("DELETE", "/api/assistant/conversations/1")).toBe(true);
    expect(isWriteApiRequest("GET", "/api/inventory/stock")).toBe(false);
    expect(isWriteApiRequest("POST", "/api/reports/run")).toBe(false);
    expect(isWriteApiRequest("POST", "/api/reports/saved")).toBe(true);
    expect(isWriteApiRequest("DELETE", "/api/reports/saved/1")).toBe(true);
    expect(isWriteApiRequest("POST", "/patients")).toBe(false);
  });
});

describe("proxy: chế độ chỉ xem theo thuê bao", () => {
  it("SUSPENDED: API ghi trả 403 SUBSCRIPTION_READ_ONLY", async () => {
    live("SUSPENDED");
    for (const [method, path] of [["POST", "/api/clinical/visits"], ["PATCH", "/api/clinical/patients/1"], ["DELETE", "/api/inventory/receipts/1"], ["POST", "/api/assistant/chat"], ["POST", "/api/clinical/visits/1/complete"]] as const) {
      const response = await call(method, path);
      expect(response.status, `${method} ${path}`).toBe(403);
      expect((await response.json()).error.code).toBe("SUBSCRIPTION_READ_ONLY");
    }
  });

  it("SUSPENDED: đọc (GET) vẫn đi tiếp", async () => {
    live("SUSPENDED");
    expect((await call("GET", "/api/inventory/stock")).status).toBe(200);
    expect((await call("GET", "/patients")).status).toBe(200);
  });

  it("ARCHIVED: mọi API (đọc lẫn ghi) trả 403 SUBSCRIPTION_ARCHIVED; health và auth vẫn đi tiếp", async () => {
    live("ARCHIVED");
    for (const [method, path] of [["GET", "/api/inventory/stock"], ["GET", "/api/clinical/patients"], ["POST", "/api/clinical/visits"], ["POST", "/api/reports/run"]] as const) {
      const response = await call(method, path);
      expect(response.status, `${method} ${path}`).toBe(403);
      expect((await response.json()).error.code).toBe("SUBSCRIPTION_ARCHIVED");
    }
    expect((await call("GET", "/api/health")).headers.get("x-middleware-next")).toBe("1");
    expect((await call("POST", "/api/auth/logout")).headers.get("x-middleware-next")).toBe("1");
  });

  it.each(["TRIAL", "ACTIVE", "GRACE_PERIOD"])("%s: API ghi đi tiếp bình thường", async (status) => {
    live(status);
    const response = await call("POST", "/api/inventory/receipts");
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("request chưa đăng nhập không bị chặn ở proxy (route trả 401), request Bearer của mobile thì bị chặn", async () => {
    live("SUSPENDED");
    expect((await call("POST", "/api/clinical/visits", {})).headers.get("x-middleware-next")).toBe("1");
    expect((await call("POST", "/api/clinical/visits", { authorization: "Bearer abc" })).status).toBe(403);
  });

  it("chưa cấu hình Ecosystem (disabled) hoặc không lấy được trạng thái (unknown): không chặn", async () => {
    expect((await call("POST", "/api/inventory/receipts")).headers.get("x-middleware-next")).toBe("1");
    state.current = { source: "unknown", entitlement: null };
    expect((await call("POST", "/api/inventory/receipts")).headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy: cờ gói Trợ lý AI (ALLOW_ASSISTANT)", () => {
  it("cờ tắt: mọi API trợ lý (đọc lẫn ghi) trả 403 ERR_PLAN_UPGRADE_REQUIRED, API khác không bị ảnh hưởng", async () => {
    live("ACTIVE", { ALLOW_ASSISTANT: false });
    for (const [method, path] of [["GET", "/api/assistant/suggestions"], ["POST", "/api/assistant/chat"], ["GET", "/api/assistant/conversations/1"], ["DELETE", "/api/assistant/drafts/1"]] as const) {
      const response = await call(method, path);
      expect(response.status, `${method} ${path}`).toBe(403);
      expect((await response.json()).error.code).toBe("ERR_PLAN_UPGRADE_REQUIRED");
    }
    expect((await call("GET", "/api/inventory/stock")).headers.get("x-middleware-next")).toBe("1");
    expect((await call("POST", "/api/inventory/receipts")).headers.get("x-middleware-next")).toBe("1");
  });

  it("cờ bật, thiếu cờ, chưa cấu hình Ecosystem hoặc không lấy được trạng thái: không chặn", async () => {
    live("ACTIVE", { ALLOW_ASSISTANT: true });
    expect((await call("POST", "/api/assistant/chat")).headers.get("x-middleware-next")).toBe("1");
    live("ACTIVE", {});
    expect((await call("GET", "/api/assistant/suggestions")).headers.get("x-middleware-next")).toBe("1");
    state.current = { source: "disabled", entitlement: null };
    expect((await call("GET", "/api/assistant/suggestions")).headers.get("x-middleware-next")).toBe("1");
    state.current = { source: "unknown", entitlement: null };
    expect((await call("GET", "/api/assistant/suggestions")).headers.get("x-middleware-next")).toBe("1");
  });

  it("request chưa đăng nhập đi tiếp (route trả 401); cờ tắt ưu tiên hơn chế độ chỉ xem", async () => {
    live("SUSPENDED", { ALLOW_ASSISTANT: false });
    expect((await call("GET", "/api/assistant/suggestions", {})).headers.get("x-middleware-next")).toBe("1");
    const response = await call("POST", "/api/assistant/chat");
    expect((await response.json()).error.code).toBe("ERR_PLAN_UPGRADE_REQUIRED");
  });
});

describe("proxy: cờ gói app mobile (ALLOW_MOBILE)", () => {
  const bearer = { authorization: "Bearer abc" };
  it("cờ tắt: mọi API gọi bằng Bearer (app mobile) trả 403 ERR_PLAN_UPGRADE_REQUIRED, request cookie của web không ảnh hưởng", async () => {
    live("ACTIVE", { ALLOW_MOBILE: false });
    for (const [method, path] of [["GET", "/api/clinical/visits"], ["POST", "/api/inventory/receipts"], ["GET", "/api/medicines"]] as const) {
      const response = await call(method, path, bearer);
      expect(response.status, `${method} ${path}`).toBe(403);
      expect((await response.json()).error.code).toBe("ERR_PLAN_UPGRADE_REQUIRED");
    }
    expect((await call("GET", "/api/clinical/visits")).headers.get("x-middleware-next")).toBe("1");
  });
  it("cờ bật, thiếu cờ, chưa cấu hình hoặc không lấy được trạng thái: mobile đi tiếp", async () => {
    live("ACTIVE", { ALLOW_MOBILE: true });
    expect((await call("GET", "/api/clinical/visits", bearer)).headers.get("x-middleware-next")).toBe("1");
    live("ACTIVE", {});
    expect((await call("GET", "/api/clinical/visits", bearer)).headers.get("x-middleware-next")).toBe("1");
    state.current = { source: "disabled", entitlement: null };
    expect((await call("GET", "/api/clinical/visits", bearer)).headers.get("x-middleware-next")).toBe("1");
  });
});
