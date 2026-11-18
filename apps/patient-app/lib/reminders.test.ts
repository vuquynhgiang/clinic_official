import { describe, expect, it } from "vitest";
import { slotMedicines, courseSchedule, DEFAULT_SETTINGS, doseId, doseProgress, doseTimes, dosesOnDay, medicationNotices, trackingPlan, planNotices, prescriptionNotices, resolvePlan, revisitNotice, MAX_SCHEDULED, type PlanInput } from "./reminders";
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
  it("trước/sau ăn chỉ ghi chú cạnh thuốc, không dời giờ nhắc", () => {
    const before = prescriptionNotices(rx([line({ days: 1, dosePerTime: 1, timesPerDay: 1, mealRelation: "BEFORE" })]), plan(), DEFAULT_SETTINGS, at(2026, 11, 12));
    const after = prescriptionNotices(rx([line({ days: 1, dosePerTime: 1, timesPerDay: 1, mealRelation: "AFTER" })]), plan(), DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(before[0].at).toEqual(at(2026, 11, 13, 7));
    expect(after[0].at).toEqual(at(2026, 11, 13, 7));
    expect(before[0].body).toContain("Trước ăn");
    expect(after[0].body).toContain("Sau ăn");
  });
  it("gộp nhiều thuốc cùng buổi vào một thông báo và luôn ghi tên thuốc, liều nguyên từ toa", () => {
    const notices = prescriptionNotices(rx([line({ medicineName: "Thuốc A", unit: "Viên", days: 1, doseSchedule: [{ slot: "morning", dose: 1.5 }] }), line({ medicineName: "Thuốc B", unit: "Cái", days: 1, dosePerTime: 2, timesPerDay: 1 })]), plan(), DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toBe("Không dặn\n• Toa 13/11/2026: Thuốc A: 1,5 viên, Thuốc B: 2 cái");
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

describe("gộp theo buổi giữa nhiều toa", () => {
  const entry = (id: string, code: string | null, lines: RxLine[], profileId = "p1") => ({ input: { ...rx(lines, id), profileId, payload: { ...rx(lines, id).payload, visitCode: code } }, plan: plan() });
  it("nhiều toa cùng buổi vào một thông báo, mỗi dòng ghi mã toa; trước/sau ăn không làm tách giờ", () => {
    const result = medicationNotices([
      entry("rx1", "PK121126-003", [line({ medicineName: "Allopurinol", days: 1, dosePerTime: 1, timesPerDay: 2, mealRelation: "AFTER" })]),
      entry("rx2", "PK111126-001", [line({ medicineName: "Arcoxia", days: 1, dosePerTime: 1, timesPerDay: 2, mealRelation: "FASTING" })]),
    ], DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(result.map((item) => item.at)).toEqual([at(2026, 11, 13, 7), at(2026, 11, 13, 20)]);
    expect(result[1].groups?.map((group) => [group.label, group.items.map((item) => `${item.rxLabel}: ${item.meds.join(", ")}`)])).toEqual([["Lúc đói", ["PK111126-001: Arcoxia: 1 viên"]], ["Sau ăn", ["PK121126-003: Allopurinol: 1 viên"]]]);
    expect(result[1].body).toBe("Lúc đói\n• PK111126-001: Arcoxia: 1 viên\nSau ăn\n• PK121126-003: Allopurinol: 1 viên");
    expect(result[1].rxIds).toEqual(["rx1", "rx2"]);
    expect(new Set(result.map((item) => item.id)).size).toBe(2);
  });
  it("hồ sơ khác nhau không gộp vào nhau", () => {
    const result = medicationNotices([
      entry("rx1", "PK1", [line({ days: 1, dosePerTime: 1, timesPerDay: 1 })], "p1"),
      entry("rx2", "PK2", [line({ days: 1, dosePerTime: 1, timesPerDay: 1 })], "p2"),
    ], DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(result).toHaveLength(2);
  });
  it("toa tắt nhắc không góp vào thông báo", () => {
    const off = { ...entry("rx2", "PK2", [line({ medicineName: "B", days: 1, dosePerTime: 1, timesPerDay: 1 })]), plan: { enabled: false, startDate: "2026-11-13" } };
    const result = medicationNotices([entry("rx1", "PK1", [line({ medicineName: "A", days: 1, dosePerTime: 1, timesPerDay: 1 })]), off], DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(result).toHaveLength(1);
    expect(result[0].body).not.toContain("PK2");
  });
});

describe("xếp theo thời điểm uống trong một buổi", () => {
  const entry = (id: string, code: string, lines: RxLine[]) => ({ input: { ...rx(lines, id), payload: { ...rx(lines, id).payload, visitCode: code } }, plan: plan() });
  it("nhóm trước - trong - sau ăn; mỗi toa một dòng, thuốc cùng toa ngăn dấu phẩy", () => {
    const morning = { days: 1, dosePerTime: 1, timesPerDay: 1 };
    const [notice] = medicationNotices([
      entry("a", "PKA", [line({ medicineName: "A1", ...morning, mealRelation: "BEFORE" }), line({ medicineName: "A2", ...morning, mealRelation: "BEFORE" }), line({ medicineName: "A3", ...morning, mealRelation: "AFTER" })]),
      entry("b", "PKB", [line({ medicineName: "B1", ...morning, mealRelation: "BEFORE" }), line({ medicineName: "B2", ...morning, mealRelation: "WITH" })]),
    ], DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(notice.body).toBe(["Trước ăn", "• PKA: A1: 1 viên, A2: 1 viên", "• PKB: B1: 1 viên", "Trong bữa ăn", "• PKB: B2: 1 viên", "Sau ăn", "• PKA: A3: 1 viên"].join("\n"));
    expect(notice.slot).toBe("morning");
  });
});

describe("dosesOnDay (tick đã uống)", () => {
  const input = rx([line({ medicineName: "A", days: 2, dosePerTime: 1, timesPerDay: 2 })]);
  it("liệt kê cả buổi đã qua của ngày đó, cùng id với thông báo cùng buổi", () => {
    const doses = dosesOnDay([{ input, plan: plan() }], DEFAULT_SETTINGS, "2026-11-13");
    expect(doses.map((item) => item.at)).toEqual([at(2026, 11, 13, 7), at(2026, 11, 13, 20)]);
    const future = medicationNotices([{ input, plan: plan() }], DEFAULT_SETTINGS, at(2026, 11, 12));
    expect(doses.map((item) => item.id)).toEqual(future.slice(0, 2).map((item) => item.id));
    expect(dosesOnDay([{ input, plan: plan() }], DEFAULT_SETTINGS, "2026-11-20")).toEqual([]);
  });
  it("không phụ thuộc công tắc nhắc; toa đã dừng dùng thì không có liều", () => {
    const off = { ...DEFAULT_SETTINGS, medication: { ...DEFAULT_SETTINGS.medication, enabled: false } };
    expect(dosesOnDay([{ input, plan: trackingPlan(input, { enabled: false, startDate: "2026-11-13" }, false, at(2026, 11, 13)) }], off, "2026-11-13")).toHaveLength(2);
    expect(dosesOnDay([{ input, plan: trackingPlan(input, undefined, true, at(2026, 11, 13)) }], DEFAULT_SETTINGS, "2026-11-13")).toEqual([]);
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
  it("toa chưa chọn gì thì mặc định bật nhắc và bắt đầu từ ngày kê toa", () => {
    const input = rx([line({ days: 3, dosePerTime: 1, timesPerDay: 1 })]);
    const result = planNotices({ now: at(2026, 11, 12), prescriptions: [input], plans: {}, visits: [], settings: DEFAULT_SETTINGS });
    expect(result.map((notice) => notice.at)).toEqual([at(2026, 11, 13, 7), at(2026, 11, 14, 7), at(2026, 11, 15, 7)]);
    expect(resolvePlan(input, undefined, false, at(2026, 11, 12))).toEqual({ enabled: true, startDate: "2026-11-13" });
  });
  it("toa đã dừng dùng thì không nhắc, kể cả khi chưa từng chọn bật tắt", () => {
    const input = rx([line({ days: 3, dosePerTime: 1, timesPerDay: 1 })]);
    expect(planNotices({ now: at(2026, 11, 12), prescriptions: [input], plans: {}, stopped: new Set(["rx1"]), visits: [], settings: DEFAULT_SETTINGS })).toEqual([]);
  });
  it("bệnh nhân đã tắt nhắc toa thì giữ lựa chọn tắt", () => {
    const input = rx([line({ days: 3, dosePerTime: 1, timesPerDay: 1 })]);
    expect(planNotices({ now: at(2026, 11, 12), prescriptions: [input], plans: { rx1: { enabled: false, startDate: "2026-11-13" } }, visits: [], settings: DEFAULT_SETTINGS })).toEqual([]);
  });
  it("tắt nhắc tái khám thì không có thông báo tái khám", () => {
    const visit = { id: "v1", profileId: "p1", profileName: null, payload: { visitCode: null, visitDate: "2026-11-13", clinicName: null, doctorName: null, diagnosis: "", diagnoses: [], conclusion: "", recommendation: "", revisitDate: "2026-11-20" } };
    expect(planNotices({ now: at(2026, 11, 17), prescriptions: [], plans: {}, visits: [visit], settings: { ...DEFAULT_SETTINGS, revisit: { ...DEFAULT_SETTINGS.revisit, enabled: false } } })).toEqual([]);
    expect(planNotices({ now: at(2026, 11, 17), prescriptions: [], plans: {}, visits: [visit], settings: DEFAULT_SETTINGS })).toHaveLength(1);
  });
});

describe("courseSchedule và doseProgress", () => {
  const input = rx([line({ medicineName: "A", days: 2, dosePerTime: 1, timesPerDay: 2 }), line({ medicineName: "B", days: 3, dosePerTime: 1, timesPerDay: 1 })]);
  it("liệt kê từng ngày của cả đợt với các buổi, gộp thuốc khác số ngày", () => {
    expect(courseSchedule(input, "2026-11-13")).toEqual([
      { date: "2026-11-13", slots: ["morning", "evening"] },
      { date: "2026-11-14", slots: ["morning", "evening"] },
      { date: "2026-11-15", slots: ["morning"] },
    ]);
  });
  it("tiến độ trong ngày đếm buổi đã uống trên tổng buổi của toa; dùng chung id với thông báo", () => {
    const entry = { input, plan: plan() };
    expect(doseProgress(entry, DEFAULT_SETTINGS, new Set(), "2026-11-13")).toEqual({ done: 0, total: 2 });
    const taken = new Set([doseId("p1", "2026-11-13", "morning")]);
    expect(doseProgress(entry, DEFAULT_SETTINGS, taken, "2026-11-13")).toEqual({ done: 1, total: 2 });
    expect(doseProgress(entry, DEFAULT_SETTINGS, taken, "2026-11-20")).toEqual({ done: 0, total: 0 });
    expect(medicationNotices([entry], DEFAULT_SETTINGS, at(2026, 11, 12))[0].id).toBe(doseId("p1", "2026-11-13", "morning"));
  });
});

describe("slotMedicines (tab buổi trong chi tiết toa)", () => {
  it("chỉ lấy thuốc có lịch vào buổi đó, xếp theo thời điểm uống, kèm liều của buổi đó", () => {
    const payload = rx([
      line({ medicineName: "A", days: 3, doseSchedule: [{ slot: "morning", dose: 2 }, { slot: "evening", dose: 1 }], mealRelation: "AFTER" }),
      line({ medicineName: "B", days: 3, dosePerTime: 1, timesPerDay: 2, mealRelation: "BEFORE" }),
      line({ medicineName: "C", days: 3, doseSchedule: [{ slot: "noon", dose: 1 }] }),
    ]).payload;
    expect(slotMedicines(payload, "morning").map((g) => [g.label, g.entries.map((e) => `${e.line.medicineName}:${e.dose}`)])).toEqual([["Trước ăn", ["B:1"]], ["Sau ăn", ["A:2"]]]);
    expect(slotMedicines(payload, "noon").map((g) => [g.label, g.entries.map((e) => e.line.medicineName)])).toEqual([["Không dặn", ["C"]]]);
    expect(slotMedicines(payload, "afternoon")).toEqual([]);
  });
});
