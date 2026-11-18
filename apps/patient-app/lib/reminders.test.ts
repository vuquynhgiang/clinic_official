import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, doseTimes, planNotices, prescriptionNotices, revisitNotice, MAX_SCHEDULED, type PlanInput } from "./reminders";
import type { RxLine } from "./patient-api";

const line = (extra: Partial<RxLine>): RxLine => ({ medicineName: "Thuốc A", activeIngredient: null, strength: null, quantity: 6, unit: "Viên", usage: "", notes: "", ...extra });
const rx = (lines: RxLine[], id = "rx1"): PlanInput => ({ id, profileId: "p1", profileName: null, payload: { visitCode: null, visitDate: "2026-11-13", clinicName: null, nationalCodes: [], lines } });
const plan = (startDate = "2026-11-13") => ({ enabled: true, startDate });
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

describe("doseTimes", () => {
  it("lấy đúng lịch theo buổi của toa", () => {
    expect(doseTimes(line({ days: 3, doseSchedule: [{ slot: "morning", dose: 2 }, { slot: "evening", dose: 1 }] }))).toEqual([{ slot: "morning", dose: 2 }, { slot: "evening", dose: 1 }]);
  });
  it("kê theo số lần/ngày thì gán buổi theo thông lệ, liều lấy từ toa", () => {
    expect(doseTimes(line({ days: 5, dosePerTime: 1, timesPerDay: 2 }))).toEqual([{ slot: "morning", dose: 1 }, { slot: "evening", dose: 1 }]);
    expect(doseTimes(line({ days: 5, dosePerTime: 2, timesPerDay: 3 })).map((item) => item.slot)).toEqual(["morning", "afternoon", "evening"]);
  });
  it("không suy diễn: dùng khi cần, thiếu số ngày, thiếu liều hoặc số lần lạ thì không sinh nhắc", () => {
    expect(doseTimes(line({ days: 5, asNeeded: true, dosePerTime: 1, timesPerDay: 2 }))).toEqual([]);
    expect(doseTimes(line({ dosePerTime: 1, timesPerDay: 2 }))).toEqual([]);
    expect(doseTimes(line({ days: 5, timesPerDay: 2 }))).toEqual([]);
    expect(doseTimes(line({ days: 5, dosePerTime: 1, timesPerDay: 7 }))).toEqual([]);
    expect(doseTimes(line({ days: 5 }))).toEqual([]);
  });
});

describe("prescriptionNotices", () => {
  it("nhắc đúng giờ từng buổi, đúng số ngày, kết thúc đúng ngày", () => {
    const notices = prescriptionNotices(rx([line({ days: 2, dosePerTime: 1, timesPerDay: 2 })]), plan(), DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(notices.map((item) => item.at)).toEqual([at(2026, 11, 13, 7), at(2026, 11, 13, 20), at(2026, 11, 14, 7), at(2026, 11, 14, 20)]);
    expect(notices[0].title).toBe("Đến giờ uống thuốc buổi sáng");
  });
  it("bỏ các lần đã qua", () => {
    const notices = prescriptionNotices(rx([line({ days: 2, dosePerTime: 1, timesPerDay: 2 })]), plan(), DEFAULT_SETTINGS, at(2026, 11, 13, 8));
    expect(notices.map((item) => item.at)).toEqual([at(2026, 11, 13, 20), at(2026, 11, 14, 7), at(2026, 11, 14, 20)]);
  });
  it("ngày bắt đầu đổi được và đợt dùng thuốc bắt đầu từ ngày đó", () => {
    const notices = prescriptionNotices(rx([line({ days: 1, dosePerTime: 1, timesPerDay: 1 })]), plan("2026-11-20"), DEFAULT_SETTINGS, at(2026, 11, 17));
    expect(notices.map((item) => item.at)).toEqual([at(2026, 11, 20, 7)]);
  });
  it("qua tháng và năm đúng", () => {
    const notices = prescriptionNotices(rx([line({ days: 3, dosePerTime: 1, timesPerDay: 1 })]), plan("2026-12-30"), DEFAULT_SETTINGS, at(2026, 12, 29));
    expect(notices.map((item) => item.at)).toEqual([at(2026, 12, 30, 7), at(2026, 12, 31, 7), at(2027, 1, 1, 7)]);
  });
  it("trước ăn nhắc sớm 30 phút, sau ăn nhắc muộn 30 phút", () => {
    const before = prescriptionNotices(rx([line({ days: 1, dosePerTime: 1, timesPerDay: 1, mealRelation: "BEFORE" })]), plan(), DEFAULT_SETTINGS, at(2026, 11, 12));
    const after = prescriptionNotices(rx([line({ days: 1, dosePerTime: 1, timesPerDay: 1, mealRelation: "AFTER" })]), plan(), DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(before[0].at).toEqual(at(2026, 11, 13, 6, 30));
    expect(after[0].at).toEqual(at(2026, 11, 13, 7, 30));
    expect(after[0].body).toContain("sau ăn");
  });
  it("gộp nhiều thuốc cùng buổi vào một thông báo và luôn ghi tên thuốc, liều nguyên từ toa", () => {
    const notices = prescriptionNotices(rx([line({ medicineName: "Thuốc A", unit: "Viên", days: 1, doseSchedule: [{ slot: "morning", dose: 1.5 }] }), line({ medicineName: "Thuốc B", unit: "Cái", days: 1, dosePerTime: 2, timesPerDay: 1 })]), plan(), DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toContain("Thuốc A: 1,5 viên");
    expect(notices[0].body).toContain("Thuốc B: 2 cái");
  });
  it("tên người thân hiện trong tiêu đề; giờ từng buổi theo cài đặt", () => {
    const input = { ...rx([line({ days: 1, dosePerTime: 1, timesPerDay: 1 })]), profileName: "Bé An" };
    const notices = prescriptionNotices(input, plan(), { ...DEFAULT_SETTINGS, medication: { ...DEFAULT_SETTINGS.medication, times: { ...DEFAULT_SETTINGS.medication.times, morning: "06:15" } } }, at(2026, 11, 12));
    expect(notices[0].title).toBe("Đến giờ uống thuốc buổi sáng của Bé An");
    expect(notices[0].at).toEqual(at(2026, 11, 13, 6, 15));
  });
  it("chưa bật nhắc cho toa thì không có thông báo nào", () => {
    expect(prescriptionNotices(rx([line({ days: 1, dosePerTime: 1, timesPerDay: 1 })]), { enabled: false, startDate: "2026-11-13" }, DEFAULT_SETTINGS, at(2026, 11, 12))).toEqual([]);
  });
});

describe("revisitNotice", () => {
  const visit = (revisitDate: string | null) => ({ id: "v1", profileId: "p1", profileName: null, payload: { visitCode: null, visitDate: "2026-11-13", clinicName: "TH Clinic", doctorName: null, diagnosis: "", diagnoses: [], conclusion: "", recommendation: "", revisitDate } });
  it("mặc định nhắc 08:00 trước ngày hẹn 1 ngày", () => { expect(revisitNotice(visit("2026-11-20"), at(2026, 11, 17))?.at).toEqual(at(2026, 11, 19, 8)); });
  it("đổi số ngày và giờ nhắc theo cài đặt; 0 ngày là đúng ngày hẹn", () => {
    expect(revisitNotice(visit("2026-11-20"), at(2026, 11, 17), { enabled: true, daysBefore: 3, time: "18:30" })?.at).toEqual(at(2026, 11, 17, 18, 30));
    const sameDay = revisitNotice(visit("2026-11-20"), at(2026, 11, 17), { enabled: true, daysBefore: 0, time: "07:15" });
    expect(sameDay?.at).toEqual(at(2026, 11, 20, 7, 15));
    expect(sameDay?.title).toContain("Hôm nay");
    expect(revisitNotice(visit("2026-11-27"), at(2026, 11, 17), { enabled: true, daysBefore: 7, time: "08:00" })?.at).toEqual(at(2026, 11, 20, 8));
  });
  it("đã quá giờ nhắc thì không nhắc, không tự dời sang ngày khác", () => {
    expect(revisitNotice(visit("2026-11-20"), at(2026, 11, 19, 9))).toBeNull();
    expect(revisitNotice(visit("2026-11-20"), at(2026, 11, 17), { enabled: true, daysBefore: 3, time: "08:00" })?.at).toEqual(at(2026, 11, 17, 8));
    expect(revisitNotice(visit("2026-11-20"), at(2026, 11, 17, 9), { enabled: true, daysBefore: 3, time: "08:00" })).toBeNull();
  });
  it("ngày hẹn đã qua, không có hoặc giờ hỏng thì không nhắc", () => {
    expect(revisitNotice(visit("2026-11-10"), at(2026, 11, 17))).toBeNull();
    expect(revisitNotice(visit(null), at(2026, 11, 17))).toBeNull();
    expect(revisitNotice(visit("2026-11-20"), at(2026, 11, 17), { enabled: true, daysBefore: 1, time: "99:99" })).toBeNull();
  });
});

describe("tắt nhắc uống thuốc", () => {
  it("medication.enabled = false thì không có thông báo uống thuốc dù toa đã bật", () => {
    const off = { ...DEFAULT_SETTINGS, medication: { ...DEFAULT_SETTINGS.medication, enabled: false } };
    expect(prescriptionNotices(rx([line({ days: 1, dosePerTime: 1, timesPerDay: 1 })]), plan(), off, at(2026, 11, 12))).toEqual([]);
  });
});

describe("planNotices", () => {
  it("giữ tối đa số lần nhắc theo giới hạn hệ điều hành, lấy các lần sớm nhất", () => {
    const input = rx([line({ days: 30, dosePerTime: 1, timesPerDay: 4 })]);
    const result = planNotices({ now: at(2026, 11, 12), prescriptions: [input], plans: { rx1: plan() }, visits: [], settings: DEFAULT_SETTINGS });
    expect(result).toHaveLength(MAX_SCHEDULED);
    expect(result[0].at).toEqual(at(2026, 11, 13, 7));
  });
  it("tắt nhắc tái khám thì không có thông báo tái khám", () => {
    const visit = { id: "v1", profileId: "p1", profileName: null, payload: { visitCode: null, visitDate: "2026-11-13", clinicName: null, doctorName: null, diagnosis: "", diagnoses: [], conclusion: "", recommendation: "", revisitDate: "2026-11-20" } };
    expect(planNotices({ now: at(2026, 11, 17), prescriptions: [], plans: {}, visits: [visit], settings: { ...DEFAULT_SETTINGS, revisit: { ...DEFAULT_SETTINGS.revisit, enabled: false } } })).toEqual([]);
    expect(planNotices({ now: at(2026, 11, 17), prescriptions: [], plans: {}, visits: [visit], settings: DEFAULT_SETTINGS })).toHaveLength(1);
  });
});
