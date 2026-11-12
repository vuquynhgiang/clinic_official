import { describe, expect, it } from "vitest";
import { buildNationalPrescriptionPayloads, formatClinicDateTime, prescribedQuantity, type PayloadInput, type PayloadLineInput } from "@/shared/national-prescription-payload";

const line = (over: Partial<PayloadLineInput> = {}): PayloadLineInput => ({ medicineName: "Hapacol 500", group: "c", registrationNumber: "VD-12345-19", activeIngredient: "Paracetamol", strength: "500mg", prescribingUnit: "Viên", administrationRoute: "Uống", quantityBase: 1, dosePerTime: 1, timesPerDay: 3, days: 5, notes: "Sau ăn", ...over });
const input = (over: Partial<PayloadInput> = {}): PayloadInput => ({
  visitDate: "2026-11-11", issuedAt: new Date("2026-11-11T01:30:00Z"), recommendation: "Nghỉ ngơi", revisitDate: "2026-11-16", weightKg: 65, treatmentForm: "1",
  diagnoses: [{ icdCode: "J00", icdName: "Viêm mũi họng cấp", conclusion: "Siêu vi" }],
  patient: { fullName: "Nguyễn Văn A", gender: "FEMALE", birthDate: "1990-08-15", healthId: "1234567890", nationalId: "001090012345", insuranceNumber: "DN4010123456789", address: "Hà Nội", phone: "0987 654 321", guardianName: null, guardianPhone: null, guardianAddress: null },
  doctor: { nationalRxCode: "BS001", practiceLicenseNo: "CCHN1" }, facilityReady: true, lines: [line()], codes: { c: "510010012345-c" }, ...over,
});

describe("dựng payload đơn thuốc quốc gia", () => {
  it("đơn loại c đủ dữ liệu: sẵn sàng, đúng định dạng đặc tả", () => {
    const [order] = buildNationalPrescriptionPayloads(input());
    expect(order.issues).toEqual([]);
    expect(order.ready).toBe(true);
    expect(order.payload).toMatchObject({
      loai_don_thuoc: "c", ma_don_thuoc: "510010012345-c", ngay_sinh_benh_nhan: "15/08/1990", gioi_tinh: 3, ma_so_the_bao_hiem_y_te: "0123456789", so_dien_thoai_nguoi_kham_benh: "0987654321",
      hinh_thuc_dieu_tri: 1, ngay_tai_kham: 5, ngay_gio_ke_don: "2026-11-11 08:30:00", signature: null, can_nang: 65,
      thong_tin_don_thuoc: [{ ma_thuoc: "VD-12345-19", biet_duoc: "Paracetamol 500mg", ten_thuoc: "Hapacol 500", don_vi_tinh: "Viên", so_luong: 1, cach_dung: "Uống 1 viên × 3 lần/ngày, trong 5 ngày. Sau ăn" }],
    });
    expect(order.payload).not.toHaveProperty("dot_dung_thuoc");
  });

  it("báo thiếu dữ liệu thuốc, bệnh nhân, bác sĩ và cơ sở", () => {
    const [order] = buildNationalPrescriptionPayloads(input({
      facilityReady: false, doctor: { nationalRxCode: null, practiceLicenseNo: null }, diagnoses: [], treatmentForm: null,
      patient: { ...input().patient, birthDate: null, address: " " },
      lines: [line({ registrationNumber: null, activeIngredient: null, prescribingUnit: null, dosePerTime: null, notes: "" })],
    }));
    expect(order.ready).toBe(false);
    const text = order.issues.map((issue) => issue.message).join("|");
    for (const part of ["mã bảo hiểm", "mã liên thông", "ngày sinh", "địa chỉ", "ICD-10", "hình thức điều trị", "số đăng ký", "hoạt chất", "đơn vị kê đơn", "cách dùng"]) expect(text).toContain(part);
  });

  it("trẻ dưới 72 tháng cần người giám hộ, đủ thì đưa vào payload", () => {
    const baby = { ...input().patient, birthDate: "2024-01-01" };
    expect(buildNationalPrescriptionPayloads(input({ patient: baby }))[0].issues.map((i) => i.message).join()).toContain("giám hộ");
    const [ok] = buildNationalPrescriptionPayloads(input({ patient: { ...baby, guardianName: "Trần Thị B", guardianPhone: "0912345678", guardianAddress: "Hà Nội" } }));
    expect(ok.ready).toBe(true);
    expect(ok.payload.thong_tin_nguoi_giam_ho).toBe("Trần Thị B - SĐT: 0912345678 - Hà Nội");
  });

  it("tách đơn theo nhóm; loại h, n, y cần đợt dùng thuốc, không có hình thức điều trị", () => {
    const orders = buildNationalPrescriptionPayloads(input({ lines: [line(), line({ medicineName: "Thuốc N", group: "n", days: 7 }), line({ medicineName: "Thuốc Y", group: "y", days: 45 })], codes: { c: "510010012345-c", n: "510010012346-n" } }));
    expect(orders.map((order) => order.group)).toEqual(["c", "n", "y"]);
    expect(orders[1].payload).toMatchObject({ dot_dung_thuoc: [{ dot: 1, tu_ngay: "11/11/2026", den_ngay: "17/11/2026", so_thang_thuoc: 0 }] });
    expect(orders[1].payload).not.toHaveProperty("hinh_thuc_dieu_tri");
    expect(orders[2].payload).toMatchObject({ dot_dung_thuoc: [{ so_thang_thuoc: 2 }], ma_don_thuoc: null });
    const noDays = buildNationalPrescriptionPayloads(input({ lines: [line({ group: "h", days: null })] }));
    expect(noDays[0].issues.map((i) => i.message).join()).toContain("số ngày dùng");
  });

  it("số lượng giữ nguyên đơn vị nhỏ nhất và định dạng giờ theo múi giờ phòng khám", () => {
    expect(prescribedQuantity({ quantityBase: 20 })).toBe(20);
    expect(formatClinicDateTime(new Date("2026-11-11T17:05:09Z"))).toBe("2026-11-12 00:05:09");
  });

  it("phiếu không có thuốc thì không có đơn nào", () => {
    expect(buildNationalPrescriptionPayloads(input({ lines: [] }))).toEqual([]);
  });

  it("mã đăng ký tạm không chặn xem trước nhưng có cảnh báo phải thay trước khi gửi", () => {
    const [order] = buildNationalPrescriptionPayloads(input({ lines: [line({ registrationNumber: "TAM-1A2B3C4D" })] }));
    expect(order.ready).toBe(true);
    expect(order.warnings.map((warning) => warning.message).join()).toContain("mã đăng ký tạm TAM-1A2B3C4D");
    expect(buildNationalPrescriptionPayloads(input())[0].warnings).toEqual([]);
  });
});
