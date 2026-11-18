import { describe, expect, it } from "vitest";
import { nextRevisit, profileSteps, remainingToday, upcomingRevisits, visitsByMonth } from "./home";
import type { Notice } from "./reminders";

const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m);
const notice = (id: string, when: Date): Notice => ({ id, at: when, title: id, body: "" });
const visit = (revisitDate: string | null, clinicName: string | null = null) => ({ payload: { visitCode: null, visitDate: "2026-11-01", clinicName, doctorName: null, diagnosis: "", diagnoses: [], conclusion: "", recommendation: "", revisitDate } });

describe("remainingToday", () => {
  it("chỉ giữ các lần nhắc còn lại trong hôm nay, theo thứ tự", () => {
    const list = [notice("tomorrow", at(18, 7)), notice("evening", at(17, 20)), notice("past", at(17, 7)), notice("noon", at(17, 12))];
    expect(remainingToday(list, at(17, 8)).map((item) => item.id)).toEqual(["noon", "evening"]);
  });
});

describe("nextRevisit", () => {
  const now = at(17, 9);
  it("lấy ngày hẹn gần nhất từ hôm nay trở đi, bỏ ngày đã qua", () => {
    expect(nextRevisit([visit("2026-11-10"), visit("2026-11-25", "A"), visit("2026-11-20", "B")], now)).toMatchObject({ date: "2026-11-20", clinicName: "B", daysLeft: 3 });
  });
  it("nhãn hôm nay, ngày mai và còn N ngày", () => {
    expect(nextRevisit([visit("2026-11-17")], now)?.label).toBe("Hôm nay");
    expect(nextRevisit([visit("2026-11-18")], now)?.label).toBe("Ngày mai");
    expect(nextRevisit([visit("2026-11-20")], now)?.label).toBe("Còn 3 ngày (20/11/2026)");
  });
  it("không có lịch hẹn thì null", () => { expect(nextRevisit([visit(null), visit("2026-11-01")], now)).toBeNull(); });
});

describe("upcomingRevisits và visitsByMonth", () => {
  const now = at(17, 9);
  it("sắp theo ngày, bỏ ngày đã qua và trùng ngày/đơn vị", () => {
    const list = upcomingRevisits([{ id: "a", ...visit("2026-11-25", "A") }, { id: "b", ...visit("2026-11-18", "B") }, { id: "c", ...visit("2026-11-18", "B") }, { id: "d", ...visit("2026-11-10") }], now);
    expect(list.map((item) => item.id)).toEqual(["b", "a"]);
    expect(list[0]).toMatchObject({ daysLeft: 1, label: "Ngày mai" });
  });
  it("đếm lần khám theo tháng, tháng hiện tại ở cuối", () => {
    const v = (date: string) => ({ ...visit(null), occurredAt: `${date}T03:00:00Z`, payload: { ...visit(null).payload, visitDate: date } });
    const result = visitsByMonth([v("2026-11-13"), v("2026-11-02"), v("2026-09-30"), v("2025-01-01")], now, 4);
    expect(result).toEqual([{ label: "T8", count: 0 }, { label: "T9", count: 1 }, { label: "T10", count: 0 }, { label: "T11", count: 2 }]);
  });
});

describe("profileSteps", () => {
  it("đếm các thông tin đã có và báo đủ khi có cả ba", () => {
    expect(profileSteps({ fullName: " ", birthDate: null, gender: null })).toMatchObject({ done: 0, complete: false });
    expect(profileSteps({ fullName: "An", birthDate: "2020-01-01", gender: null })).toMatchObject({ done: 2, complete: false });
    expect(profileSteps({ fullName: "An", birthDate: "2020-01-01", gender: "MALE" })).toMatchObject({ done: 3, complete: true });
  });
});
