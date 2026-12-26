import { describe, expect, it } from "vitest";
import type { Entitlement, EntitlementState } from "@/server/entitlement/entitlement-client";
import { describeSubscription } from "@/server/entitlement/subscription-notice";

const state = (status: Entitlement["status"], validUntil: string | null = "2027-01-01"): EntitlementState => ({
  source: "live", fetchedAt: new Date(),
  entitlement: { tenantId: "71111111-1111-4111-8111-111111111111", businessType: "CLINIC", status, validUntil, flags: {}, quotas: {}, issuedAt: "2026-11-09T00:00:00Z", ttlSeconds: 300 },
});

describe("describeSubscription", () => {
  it("SUSPENDED và ARCHIVED là cảnh báo đỏ", () => {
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
  it("D56: chủ phòng khám có nút Gia hạn tới trang Thuê bao; chưa có liên kết thì liên hệ MedPharma; nhân sự khác thì báo chủ", () => {
    const renewUrl = "https://app.medpharma.vn/clinic/subscription";
    for (const s of [state("SUSPENDED"), state("GRACE_PERIOD"), state("ACTIVE", "2026-11-12")]) {
      const owner = describeSubscription(s, "2026-11-09", { isOwner: true, renewUrl });
      expect(owner?.action).toEqual({ label: "Gia hạn", href: renewUrl });
      expect(owner?.message).toContain("Bấm Gia hạn");
      const ownerNoLink = describeSubscription(s, "2026-11-09", { isOwner: true, renewUrl: null });
      expect(ownerNoLink?.action).toBeUndefined();
      expect(ownerNoLink?.message).toContain("Liên hệ MedPharma");
      const staff = describeSubscription(s, "2026-11-09", { isOwner: false, renewUrl });
      expect(staff?.action).toBeUndefined();
      expect(staff?.message).toContain("Liên hệ chủ phòng khám");
    }
    expect(describeSubscription(state("ARCHIVED"), "2026-11-09", { isOwner: true, renewUrl })?.action).toBeUndefined();
    expect(describeSubscription(state("ACTIVE", "2026-12-31"), "2026-11-09", { isOwner: true, renewUrl })).toBeNull();
  });
  it("không có thông tin (disabled/unknown/chưa có thuê bao) thì không hiện banner", () => {
    expect(describeSubscription({ source: "disabled", entitlement: null }, "2026-11-09")).toBeNull();
    expect(describeSubscription({ source: "unknown", entitlement: null }, "2026-11-09")).toBeNull();
    expect(describeSubscription(state(null), "2026-11-09")).toBeNull();
  });
});
