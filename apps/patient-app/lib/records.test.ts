import { describe, expect, it } from "vitest";
import type { RxLine } from "./patient-api";
import { clinicLabel, UNNAMED_CLINIC, prescriptionsOfVisit, ageLabel, clinicsOf, doctorsOf, EMPTY_RX_FILTER, EMPTY_VISIT_FILTER, filterPrescriptions, filterRxRows, filterVisits, hasRxFilter, hasVisitFilter, isRxActive, presetRange, prescriptionCounters, rxClinicsOf, rxRows, rxSheetCount, sheetFilterCount, visitCounters, type PrescriptionItem, type VisitItem } from "./records";

const visit = (id: string, date: string, extra: Partial<VisitItem["payload"]> = {}, clinic: string | null = "TH Clinic"): VisitItem => ({
  id, type: "VISIT", status: "CONFIRMED", occurredAt: `${date}T03:00:00Z`, clinicName: clinic,
  payload: { visitCode: `PK${id}`, visitDate: date, clinicName: clinic, doctorName: "Dr. Huong Vu", diagnosis: "", diagnoses: [], conclusion: "", recommendation: "", revisitDate: null, ...extra },
});
const now = new Date(2026, 10, 17);
const line = (name: string): RxLine => ({ medicineName: name, activeIngredient: null, strength: null, quantity: 2, unit: "Viên", usage: "", notes: "" });

describe("ageLabel", () => {
  it("tính tuổi theo năm sinh; thiếu thì null", () => {
    expect(ageLabel("2001-05-02", now)).toBe("25 tuổi");
    expect(ageLabel(null, now)).toBeNull();
  });
});

describe("filterVisits", () => {
  const list = [visit("1", "2026-11-13", { conclusion: "Đau xương khớp", revisitDate: "2026-11-20" }), visit("2", "2026-09-01", { diagnosis: "Viêm họng", doctorName: "Dr. B" }), visit("3", "2025-12-30", { recommendation: "Uống nhiều nước" }, "Phòng khám B")];
  it("không lọc thì giữ nguyên", () => { expect(filterVisits(list, EMPTY_VISIT_FILTER)).toHaveLength(3); expect(hasVisitFilter(EMPTY_VISIT_FILTER)).toBe(false); });
  it("tìm không phân biệt dấu và hoa thường trên kết luận, chẩn đoán, dặn dò", () => {
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, query: "xuong khop" }).map((v) => v.id)).toEqual(["1"]);
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, query: "VIÊM" }).map((v) => v.id)).toEqual(["2"]);
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, query: "nhieu nuoc" }).map((v) => v.id)).toEqual(["3"]);
  });
  it("lọc theo khoảng ngày, kể cả chỉ có một đầu", () => {
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, range: { from: "2026-10-01", to: null } }).map((v) => v.id)).toEqual(["1"]);
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, range: { from: "2026-01-01", to: "2026-11-13" } }).map((v) => v.id)).toEqual(["1", "2"]);
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, range: { from: null, to: "2025-12-30" } }).map((v) => v.id)).toEqual(["3"]);
  });
  it("lọc theo đơn vị, bác sĩ (chọn nhiều) và có hẹn tái khám", () => {
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, clinics: ["Phòng khám B"] }).map((v) => v.id)).toEqual(["3"]);
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, clinics: ["Phòng khám B", "TH Clinic"] })).toHaveLength(3);
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, doctors: ["Dr. B"] }).map((v) => v.id)).toEqual(["2"]);
    expect(filterVisits(list, { ...EMPTY_VISIT_FILTER, withRevisit: true }).map((v) => v.id)).toEqual(["1"]);
    expect(clinicsOf(list)).toEqual(["TH Clinic", "Phòng khám B"]);
    expect(doctorsOf(list)).toEqual(["Dr. Huong Vu", "Dr. B"]);
  });
  it("mốc thời gian chọn nhanh và số bộ lọc trong bảng", () => {
    expect(presetRange("30D", now)).toEqual({ from: "2026-10-18", to: "2026-11-17" });
    expect(presetRange("MONTH", now)).toEqual({ from: "2026-11-01", to: "2026-11-17" });
    expect(presetRange("YEAR", now)).toEqual({ from: "2026-01-01", to: "2026-11-17" });
    expect(sheetFilterCount({ ...EMPTY_VISIT_FILTER, query: "x", range: presetRange("30D", now), clinics: ["A"] })).toBe(2);
  });
  it("số liệu các thẻ đầu trang", () => {
    expect(visitCounters(list)).toEqual({ total: 3, totalCost: null, withRevisit: 1, clinics: 2 });
    const bill = (total: number) => ({ serviceFee: total, paraclinicalAmount: 0, prescriptionAmount: 0, total });
    expect(visitCounters([visit("a", "2026-11-01", { bill: bill(50000) }), visit("b", "2026-11-02", { bill: bill(230000) }), visit("c", "2026-11-03")]).totalCost).toBe(280000);
  });
});

describe("toa thuốc", () => {
  const rx: PrescriptionItem[] = [
    { id: "r1", type: "PRESCRIPTION", status: "CONFIRMED", occurredAt: "2026-11-13T03:00:00Z", clinicName: "TH", payload: { visitCode: "PK1", visitDate: "2026-11-13", clinicName: "TH", nationalCodes: [], lines: [line("Betaserc 24mg"), line("Băng cá nhân")] } },
  ];
  it("trải phẳng từng dòng thuốc và lọc theo tên không dấu", () => {
    const rows = rxRows(rx);
    expect(rows).toHaveLength(2);
    expect(filterRxRows(rows, "bang ca").map((row) => row.line.medicineName)).toEqual(["Băng cá nhân"]);
    expect(filterRxRows(rows, "").length).toBe(2);
  });
});

describe("lọc và đếm toa thuốc", () => {
  const rx = (id: string, date: string, lines: RxLine[], extra: { codes?: string[]; clinic?: string | null; visitCode?: string | null } = {}): PrescriptionItem => ({
    id, type: "PRESCRIPTION", status: "CONFIRMED", occurredAt: `${date}T03:00:00Z`, clinicName: extra.clinic === undefined ? "TH Clinic" : extra.clinic,
    payload: { visitCode: extra.visitCode ?? `PK${id}`, visitDate: date, clinicName: extra.clinic === undefined ? "TH Clinic" : extra.clinic, nationalCodes: extra.codes ?? [], lines },
  });
  const items = [
    rx("1", "2026-11-16", [{ ...line("Betaserc 24mg"), days: 3 }], { codes: ["MAU0158543"] }),
    rx("2", "2026-10-01", [{ ...line("Alphadhg"), days: 5 }], { clinic: "Phòng khám B" }),
    rx("3", "2025-12-30", [{ ...line("Arcoxia 90mg"), activeIngredient: "Etoricoxib", asNeeded: true }]),
  ];
  it("đang dùng: còn trong đợt theo số ngày, thuốc dùng khi cần không tính", () => {
    expect(isRxActive(items[0], now)).toBe(true); // 16/11 + 3 ngày: còn đến 18/11
    expect(isRxActive(items[1], now)).toBe(false);
    expect(isRxActive(items[2], now)).toBe(false);
    expect(isRxActive(items[0], new Date(2026, 10, 19))).toBe(false);
  });
  it("lọc theo từ khóa không dấu, hoạt chất, mã quốc gia, ngày, đơn vị", () => {
    expect(hasRxFilter(EMPTY_RX_FILTER)).toBe(false);
    expect(filterPrescriptions(items, { ...EMPTY_RX_FILTER, query: "beta" }).map((i) => i.id)).toEqual(["1"]);
    // Lọc theo danh sách toa (mở từ thẻ buổi uống thuốc ở Home) và được tính là đang lọc.
    const focus = { ...EMPTY_RX_FILTER, focus: { label: "Uống thuốc buổi sáng", ids: ["2", "3"] } };
    expect(filterPrescriptions(items, focus).map((i) => i.id)).toEqual(["2", "3"]);
    expect(hasRxFilter(focus)).toBe(true);
    expect(rxSheetCount(focus)).toBe(0);
    expect(filterPrescriptions(items, { ...EMPTY_RX_FILTER, query: "etoricoxib" }).map((i) => i.id)).toEqual(["3"]);
    expect(filterPrescriptions(items, { ...EMPTY_RX_FILTER, query: "mau0158543" }).map((i) => i.id)).toEqual(["1"]);
    expect(filterPrescriptions(items, { ...EMPTY_RX_FILTER, range: { from: "2026-10-01", to: null } }).map((i) => i.id)).toEqual(["1", "2"]);
    expect(filterPrescriptions(items, { ...EMPTY_RX_FILTER, clinics: ["Phòng khám B"] }).map((i) => i.id)).toEqual(["2"]);
    expect(filterPrescriptions(items, { ...EMPTY_RX_FILTER, withCode: true }).map((i) => i.id)).toEqual(["1"]);
    expect(rxSheetCount({ ...EMPTY_RX_FILTER, query: "x", withCode: true, clinics: ["A"] })).toBe(2);
    expect(rxClinicsOf(items)).toEqual(["TH Clinic", "Phòng khám B"]);
  });
  it("số liệu các thẻ đầu trang", () => {
    expect(prescriptionCounters(items, now)).toEqual({ total: 3, thisMonth: 1, active: 1, clinics: 2 });
  });
  it("toa đã báo dừng dùng không tính là đang dùng", () => {
    const active = items.find((item) => isRxActive(item, now))!;
    expect(prescriptionCounters(items, now, new Set([active.id])).active).toBe(0);
  });
});

describe("prescriptionsOfVisit", () => {
  const visit = (id: string, code: string | null, clinic: string, visitId?: string): VisitItem => ({ id, type: "VISIT", status: "CONFIRMED", occurredAt: "2026-11-18T03:00:00Z", clinicName: clinic, payload: { visitId, visitCode: code, visitDate: "2026-11-18", clinicName: clinic, doctorName: null, diagnosis: "", diagnoses: [], conclusion: "", recommendation: "", revisitDate: null } });
  const rx = (id: string, code: string | null, clinic: string, visitId?: string): PrescriptionItem => ({ id, type: "PRESCRIPTION", status: "CONFIRMED", occurredAt: "2026-11-18T03:00:00Z", clinicName: clinic, payload: { visitId, visitCode: code, visitDate: "2026-11-18", clinicName: clinic, nationalCodes: [], lines: [] } });
  it("hai phòng khám trùng mã phiếu khám cùng ngày: toa của phòng khám này không gắn vào lần khám của phòng khám kia", () => {
    const a = visit("v-a", "PK181126-001", "Phòng khám Demo", "uuid-a");
    const b = visit("v-b", "PK181126-001", "Phòng khám Việt Mỹ", "uuid-b");
    const toaA = rx("r-a", "PK181126-001", "Phòng khám Demo", "uuid-a");
    expect(prescriptionsOfVisit(a, [toaA]).map((item) => item.id)).toEqual(["r-a"]);
    expect(prescriptionsOfVisit(b, [toaA])).toEqual([]);
  });
  it("sự kiện cũ chưa có visitId: so theo mã phiếu khám kèm tên phòng khám", () => {
    const old = visit("v-b", "PK181126-001", "Phòng khám Việt Mỹ");
    expect(prescriptionsOfVisit(old, [rx("r-a", "PK181126-001", "Phòng khám Demo"), rx("r-b", "PK181126-001", "Phòng khám Việt Mỹ")]).map((item) => item.id)).toEqual(["r-b"]);
    expect(prescriptionsOfVisit(visit("v-c", null, "Phòng khám Việt Mỹ"), [rx("r-c", null, "Phòng khám Việt Mỹ")])).toEqual([]);
  });
});

describe("đơn vị chưa đặt tên", () => {
  // Phòng khám mới gửi dữ liệu khi chưa có tên: trước đây bị loại khỏi bộ lọc đơn vị và hiện "Phòng khám: —".
  const visitAt = (clinicName: string | null, payloadClinic: string | null) => ({ id: `v-${clinicName}-${payloadClinic}`, occurredAt: "2026-11-27T06:51:35.796Z", clinicName, payload: { visitCode: "PK271126-001", visitDate: "2026-11-27", clinicName: payloadClinic, doctorName: null, diagnosis: null, diagnoses: [], conclusion: null, recommendation: null, revisitDate: null } }) as unknown as VisitItem;

  it("tên rỗng hay null đều ra nhãn dự phòng; tên hiện tại của phòng khám được ưu tiên", () => {
    expect(clinicLabel(null, null)).toBe(UNNAMED_CLINIC);
    expect(clinicLabel("", "  ")).toBe(UNNAMED_CLINIC);
    expect(clinicLabel("", "PK Giang Vu")).toBe("PK Giang Vu");
    expect(clinicLabel("Tên mới", "Tên cũ")).toBe("Tên mới");
  });

  it("vẫn có trong danh sách đơn vị để lọc, và lọc theo nó ra đúng phiếu khám", () => {
    const visits = [visitAt("TH Clinic", "TH Clinic"), visitAt("", null)];
    expect(clinicsOf(visits)).toEqual(["TH Clinic", UNNAMED_CLINIC]);
    expect(filterVisits(visits, { ...EMPTY_VISIT_FILTER, clinics: [UNNAMED_CLINIC] }).map((visit) => visit.clinicName)).toEqual([""]);
    expect(visitCounters(visits).clinics).toBe(2);
  });
});

