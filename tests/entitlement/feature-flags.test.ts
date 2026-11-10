import { describe, expect, it } from "vitest";
import type { Entitlement, EntitlementState } from "@/server/entitlement/entitlement-client";
import { isFeatureEnabled, requiredFlagForApiPath } from "@/server/entitlement/feature-flags";

const live = (flags: Record<string, boolean>): EntitlementState => ({ source: "live", fetchedAt: new Date(), entitlement: { tenantId: "t", businessType: "CLINIC", status: "ACTIVE", validUntil: null, flags, quotas: {}, issuedAt: "x", ttlSeconds: 300 } as Entitlement });

describe("isFeatureEnabled", () => {
  it("chỉ tắt khi cờ được trả rõ là false", () => {
    expect(isFeatureEnabled(live({ ALLOW_ASSISTANT: false }), "ALLOW_ASSISTANT")).toBe(false);
    expect(isFeatureEnabled(live({ ALLOW_ASSISTANT: true }), "ALLOW_ASSISTANT")).toBe(true);
    expect(isFeatureEnabled(live({}), "ALLOW_ASSISTANT")).toBe(true);
    expect(isFeatureEnabled(live({ OTHER: false }), "ALLOW_ASSISTANT")).toBe(true);
  });
  it("chưa cấu hình hoặc chưa lấy được trạng thái thì coi là bật; bản cache cũ vẫn áp dụng", () => {
    expect(isFeatureEnabled({ source: "disabled", entitlement: null }, "ALLOW_ASSISTANT")).toBe(true);
    expect(isFeatureEnabled({ source: "unknown", entitlement: null }, "ALLOW_ASSISTANT")).toBe(true);
    expect(isFeatureEnabled({ ...live({ ALLOW_ASSISTANT: false }), source: "stale" } as EntitlementState, "ALLOW_ASSISTANT")).toBe(false);
  });
});

describe("requiredFlagForApiPath", () => {
  it("chỉ API trợ lý đòi cờ ALLOW_ASSISTANT", () => {
    expect(requiredFlagForApiPath("/api/assistant/chat")).toBe("ALLOW_ASSISTANT");
    expect(requiredFlagForApiPath("/api/assistant")).toBe("ALLOW_ASSISTANT");
    expect(requiredFlagForApiPath("/api/assistantx")).toBeNull();
    expect(requiredFlagForApiPath("/api/inventory/stock")).toBeNull();
    expect(requiredFlagForApiPath("/")).toBeNull();
  });
});
