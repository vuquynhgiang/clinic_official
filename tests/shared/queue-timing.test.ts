import { describe, expect, it } from "vitest";
import { formatClinicTime, formatDuration, minutesBetween, waitTone } from "@/shared/queue-timing";

describe("queue-timing", () => {
  it("tính phút nguyên và không âm", () => {
    expect(minutesBetween("2026-11-10T03:00:00.000Z", new Date("2026-11-10T03:24:59.000Z"))).toBe(24);
    expect(minutesBetween("2026-11-10T03:00:00.000Z", "2026-11-10T02:59:00.000Z")).toBe(0);
  });
  it("chia mức cảnh báo ở 15 và 30 phút", () => {
    expect([0, 14, 15, 29, 30, 90].map(waitTone)).toEqual(["normal", "normal", "warn", "warn", "danger", "danger"]);
  });
  it("định dạng thời lượng", () => {
    expect(formatDuration(6)).toBe("6 phút");
    expect(formatDuration(65)).toBe("1 giờ 05 phút");
  });
  it("giờ theo múi giờ phòng khám (UTC+7)", () => {
    expect(formatClinicTime("2026-11-10T03:42:00.000Z")).toBe("10:42");
  });
});
