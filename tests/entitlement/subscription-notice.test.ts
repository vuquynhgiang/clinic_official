import { describe, expect, it } from "vitest";
import type { Entitlement, EntitlementState } from "@/server/entitlement/entitlement-client";
import { describeSubscription } from "@/server/entitlement/subscription-notice";

const state = (status: Entitlement["status"], validUntil: string | null = "2027-01-01"): EntitlementState => ({
  source: "live", fetchedAt: new Date(),
  entitlement: { tenantId: "71111111-1111-4111-8111-111111111111", businessType: "CLINIC", status, validUntil, flags: {}, quotas: {}, issuedAt: "2026-11-09T00:00:00Z", ttlSeconds: 300 },
});

describe("describeSubscription", () => {
  it("SUSPENDED và ARCHIVED là cảnh báo đỏ, nói rõ chỉ xem", () => {
    expect(describeSubscription(state("SUSPENDED"), "2026-11-09")).toMatchObject({ tone: "danger" });
    expect(describeSubscription(state("ARCHIVED"), "2026-11-09")?.message).toContain("lưu trữ");
  });
  it("GRACE_PERIOD là cảnh báo vàng", () => {
    expect(describeSubscription(state("GRACE_PERIOD"), "2026-11-09")).toMatchObject({ tone: "warning" });
  });
  it("ACTIVE còn <= 7 ngày thì nhắc, kể cả hôm nay; xa hơn hoặc đã qua thì không hiện", () => {
    expect(describeSubscription(state("ACTIVE", "2026-11-16"), "2026-11-09")?.message).toContain("còn 7 ngày (đến 16/11/2026)");
    expect(describeSubscription(state("TRIAL", "2026-11-09"), "2026-11-09")?.message).toContain("hết hạn hôm nay");
    expect(describeSubscription(state("ACTIVE", "2026-11-17"), "2026-11-09")).toBeNull();
    expect(describeSubscription(state("ACTIVE", "2026-11-08"), "2026-11-09")).toBeNull(); // quá hạn nhưng admin chưa đổi trạng thái: không tự suy ra
  });
  it("không có thông tin (disabled/unknown/chưa có thuê bao) thì không hiện banner", () => {
    expect(describeSubscription({ source: "disabled", entitlement: null }, "2026-11-09")).toBeNull();
    expect(describeSubscription({ source: "unknown", entitlement: null }, "2026-11-09")).toBeNull();
    expect(describeSubscription(state(null), "2026-11-09")).toBeNull();
  });
});
