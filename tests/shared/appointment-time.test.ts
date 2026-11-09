import { describe, expect, it } from "vitest";
import { clinicWallClockToIso, ensureOffset, minutesBetween, normalizeCalendarInstant, toClinicWallClock } from "@/shared/appointment-time";

describe("appointment-time", () => {
  it("giờ nhập (giờ phòng khám) → ISO có offset +07:00", () => {
    expect(clinicWallClockToIso("2026-11-10T09:30")).toBe("2026-11-10T09:30:00+07:00");
  });
  it("thời điểm UTC → giờ treo tường phòng khám, kể cả khi sang ngày", () => {
    expect(toClinicWallClock("2026-11-10T02:30:00.000Z")).toBe("2026-11-10T09:30");
    expect(toClinicWallClock("2027-06-15T18:30:00Z")).toBe("2027-06-16T01:30");
    expect(toClinicWallClock(new Date("2026-11-10T17:00:00Z"))).toBe("2026-11-11T00:00");
  });
  it("khứ hồi: wall clock → ISO → wall clock không đổi", () => {
    expect(toClinicWallClock(clinicWallClockToIso("2026-11-10T23:55"))).toBe("2026-11-10T23:55");
  });
  it("ngày thuần của chế độ xem tháng quy về 00:00 giờ phòng khám", () => {
    expect(normalizeCalendarInstant("2026-11-01")).toBe("2026-11-01T00:00:00+07:00");
    expect(normalizeCalendarInstant("2026-11-01T08:00:00+07:00")).toBe("2026-11-01T08:00:00+07:00");
  });
  it("ensureOffset giữ offset sẵn có, thêm +07:00 nếu thiếu", () => {
    expect(ensureOffset("2026-11-01T08:00:00Z")).toBe("2026-11-01T08:00:00Z");
    expect(ensureOffset("2026-11-01T08:00")).toBe("2026-11-01T08:00:00+07:00");
    expect(ensureOffset("2026-11-01T08:00:30")).toBe("2026-11-01T08:00:30+07:00");
  });
  it("tính số phút giữa hai thời điểm", () => {
    expect(minutesBetween("2026-11-10T09:00:00+07:00", "2026-11-10T09:45:00+07:00")).toBe(45);
  });
});
