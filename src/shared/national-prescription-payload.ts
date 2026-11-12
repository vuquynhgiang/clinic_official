/**
 * Dựng payload `gui-don-thuoc` (27 trường) từ dữ liệu phiếu khám và kiểm tra đủ điều kiện gửi. Hàm thuần, không gọi mạng và không ký:
 * `signature` luôn để trống, trạng thái "chờ chữ ký số" (giai đoạn 2). Mỗi nhóm kê đơn (c/h/n/y) thành một đơn riêng.
 */
import { socialInsuranceCode, needsGuardian, GUARDIAN_AGE_LIMIT_MONTHS } from "./patient-identifiers";
import { isTemporaryRegistration, type PrescriptionGroup } from "./medicine-national";
import { CLINIC_TIME_ZONE } from "./clinic-date";
import { splitByPrescriptionGroup, totalDoseAmount } from "./national-prescription";

export type PayloadIssueScope = "patient" | "medicine" | "visit" | "doctor" | "facility";
/** `short` là nhãn ngắn của mục còn thiếu để hiện gọn dưới bảng ("chẩn đoán ICD-10", "Hapacol: số đăng ký"); `message` là câu đầy đủ. */
export type PayloadIssue = { scope: PayloadIssueScope; message: string; short: string };

export type PayloadLineInput = {
  medicineName: string; group: PrescriptionGroup; registrationNumber: string | null; activeIngredient: string | null; strength: string | null;
  prescribingUnit: string | null; administrationRoute: string | null;
  quantityBase: number;
  dosePerTime: number | null; timesPerDay: number | null; days: number | null; notes: string;
};

export type PayloadInput = {
  visitDate: string; issuedAt: Date; recommendation: string; revisitDate: string | null; weightKg: number | null; treatmentForm: string | null;
  diagnoses: Array<{ icdCode: string; icdName: string; conclusion: string }>;
  patient: { fullName: string; gender: string; birthDate: string | null; healthId: string | null; nationalId: string | null; insuranceNumber: string | null; address: string | null; phone: string | null; guardianName: string | null; guardianPhone: string | null; guardianAddress: string | null };
  doctor: { nationalRxCode: string | null; practiceLicenseNo: string | null } | null;
  facilityReady: boolean;
  lines: PayloadLineInput[];
  /** Mã đơn đã cấp theo nhóm (chưa hoàn thành phiếu thì chưa có). */
  codes: Partial<Record<PrescriptionGroup, string>>;
};

export type NationalPrescriptionOrder = {
  group: PrescriptionGroup;
  code: string | null;
  ready: boolean;
  issues: PayloadIssue[];
  /** Cảnh báo không chặn xem trước nhưng phải xử lý trước khi gửi thật (vd. đang dùng mã đăng ký tạm). */
  warnings: PayloadIssue[];
  payload: Record<string, unknown>;
};

const MAX = { name: 500, address: 500, guardian: 500, usage: 500, note: 2000, registration: 20 } as const;

const dmy = (dateOnly: string) => `${dateOnly.slice(8, 10)}/${dateOnly.slice(5, 7)}/${dateOnly.slice(0, 4)}`;
const addDays = (dateOnly: string, days: number) => new Date(new Date(`${dateOnly}T00:00:00.000Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((new Date(`${to}T00:00:00.000Z`).getTime() - new Date(`${from}T00:00:00.000Z`).getTime()) / 86_400_000);

/** `Y-m-d H:i:s` theo giờ phòng khám. */
export function formatClinicDateTime(value: Date, timeZone = CLINIC_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(value);
  const v = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${v.year}-${v.month}-${v.day} ${v.hour}:${v.minute}:${v.second}`;
}

const genderCode = (gender: string) => (gender === "MALE" ? 2 : gender === "FEMALE" ? 3 : 1);
const clean = (value: string | null | undefined) => value?.trim() ?? "";

/** Số lượng gửi đi: dòng toa đếm theo đơn vị nhỏ nhất (viên, gói, chai...) cũng là đơn vị kê đơn nên giữ nguyên, không nhân hệ số quy đổi (quy đổi chỉ để tính giá). */
export function prescribedQuantity(line: Pick<PayloadLineInput, "quantityBase">): number {
  return line.quantityBase;
}

function usageText(line: PayloadLineInput): string {
  const dose = totalDoseAmount(line.dosePerTime, line.timesPerDay, line.days) === null ? "" : `${[clean(line.administrationRoute), `${line.dosePerTime} ${clean(line.prescribingUnit)}`.trim()].filter(Boolean).join(" ")} × ${line.timesPerDay} lần/ngày × ${line.days} ngày`;
  return [dose, clean(line.notes)].filter(Boolean).join(". ");
}

export function buildNationalPrescriptionPayloads(input: PayloadInput): NationalPrescriptionOrder[] {
  const patient = input.patient;
  const orders: NationalPrescriptionOrder[] = [];

  // Lỗi dùng chung cho mọi đơn của phiếu (bệnh nhân, bác sĩ, cơ sở, chẩn đoán).
  const shared: PayloadIssue[] = [];
  if (!input.facilityReady) shared.push({ scope: "facility", message: "Cơ sở chưa đủ mã bảo hiểm và mã liên thông.", short: "mã cơ sở" });
  if (!clean(input.doctor?.nationalRxCode)) shared.push({ scope: "doctor", message: "Bác sĩ kê đơn chưa có mã liên thông đơn thuốc quốc gia.", short: "mã liên thông bác sĩ" });
  if (!clean(patient.fullName)) shared.push({ scope: "patient", message: "Bệnh nhân chưa có họ tên.", short: "họ tên bệnh nhân" });
  else if (patient.fullName.length > MAX.name) shared.push({ scope: "patient", message: `Họ tên bệnh nhân vượt ${MAX.name} ký tự.`, short: "họ tên quá dài" });
  if (!patient.birthDate) shared.push({ scope: "patient", message: "Bệnh nhân chưa có ngày sinh đầy đủ.", short: "ngày sinh" });
  if (!clean(patient.address)) shared.push({ scope: "patient", message: "Bệnh nhân chưa có địa chỉ.", short: "địa chỉ bệnh nhân" });
  else if (clean(patient.address).length > MAX.address) shared.push({ scope: "patient", message: `Địa chỉ bệnh nhân vượt ${MAX.address} ký tự.`, short: "địa chỉ quá dài" });
  const guardianText = [clean(patient.guardianName), clean(patient.guardianPhone) ? `SĐT: ${clean(patient.guardianPhone)}` : "", clean(patient.guardianAddress)].filter(Boolean).join(" - ");
  if (patient.birthDate && needsGuardian(patient.birthDate, input.visitDate)) {
    if (!(clean(patient.guardianName) && clean(patient.guardianPhone))) shared.push({ scope: "patient", message: `Bệnh nhân dưới ${GUARDIAN_AGE_LIMIT_MONTHS} tháng tuổi cần họ tên và số điện thoại người giám hộ.`, short: "người giám hộ" });
    else if (guardianText.length > MAX.guardian) shared.push({ scope: "patient", message: `Thông tin người giám hộ vượt ${MAX.guardian} ký tự.`, short: "thông tin giám hộ quá dài" });
  }
  if (input.diagnoses.length === 0) shared.push({ scope: "visit", message: "Phiếu khám chưa có chẩn đoán ICD-10.", short: "chẩn đoán ICD-10" });
  if (clean(input.recommendation).length > MAX.note) shared.push({ scope: "visit", message: `Lời dặn vượt ${MAX.note} ký tự.`, short: "lời dặn quá dài" });

  const phoneDigits = clean(patient.phone).replace(/\D/g, "");
  const treatmentNumber = clean(input.treatmentForm) === "" ? null : Number(input.treatmentForm);

  for (const entry of splitByPrescriptionGroup(input.lines, (line) => line.group)) {
    const issues: PayloadIssue[] = [...shared];
    const warnings: PayloadIssue[] = [];
    const group = entry.group;
    if (group === "c") {
      if (treatmentNumber === null) issues.push({ scope: "visit", message: "Đơn loại c cần chọn hình thức điều trị.", short: "hình thức điều trị" });
      else if (!Number.isInteger(treatmentNumber)) issues.push({ scope: "visit", message: "Mã hình thức điều trị không phải số nguyên.", short: "hình thức điều trị" });
    }

    const items = entry.lines.map((line) => {
      const label = line.medicineName;
      const registration = clean(line.registrationNumber);
      if (!registration) issues.push({ scope: "medicine", message: `${label}: thiếu số đăng ký lưu hành.`, short: `${label}: số đăng ký` });
      else if (isTemporaryRegistration(registration)) warnings.push({ scope: "medicine", message: `${label}: đang dùng mã đăng ký tạm ${registration}, cần thay bằng số đăng ký thật trước khi gửi.`, short: `${label}: số đăng ký tạm` });
      else if (registration.length > MAX.registration) issues.push({ scope: "medicine", message: `${label}: số đăng ký vượt ${MAX.registration} ký tự.`, short: `${label}: số đăng ký quá dài` });
      const ingredient = [clean(line.activeIngredient), clean(line.strength)].filter(Boolean).join(" ");
      if (!clean(line.activeIngredient)) issues.push({ scope: "medicine", message: `${label}: thiếu hoạt chất.`, short: `${label}: hoạt chất` });
      if (!clean(line.prescribingUnit)) issues.push({ scope: "medicine", message: `${label}: thiếu đơn vị kê đơn.`, short: `${label}: đơn vị kê` });
      const usage = usageText(line);
      if (!usage) issues.push({ scope: "visit", message: `${label}: thiếu cách dùng (nhập liều dùng hoặc ghi chú).`, short: `${label}: cách dùng` });
      else if (usage.length > MAX.usage) issues.push({ scope: "visit", message: `${label}: cách dùng vượt ${MAX.usage} ký tự.`, short: `${label}: cách dùng quá dài` });
      if (label.length > MAX.name) issues.push({ scope: "medicine", message: `${label.slice(0, 30)}…: tên thuốc vượt ${MAX.name} ký tự.`, short: `${label.slice(0, 20)}…: tên quá dài` });
      return { ma_thuoc: registration, biet_duoc: ingredient, ten_thuoc: label, don_vi_tinh: clean(line.prescribingUnit), so_luong: prescribedQuantity(line), cach_dung: usage };
    });

    let periods: Array<Record<string, unknown>> | undefined;
    if (group !== "c") {
      const maxDays = Math.max(0, ...entry.lines.map((line) => line.days ?? 0));
      if (maxDays === 0) issues.push({ scope: "visit", message: `Đơn loại ${group} cần số ngày dùng ở các dòng thuốc để dựng đợt dùng thuốc.`, short: "số ngày dùng" });
      else periods = [{ dot: 1, tu_ngay: dmy(input.visitDate), den_ngay: dmy(addDays(input.visitDate, maxDays - 1)), so_thang_thuoc: group === "y" ? Math.ceil(maxDays / 30) : 0 }];
    }

    const code = input.codes[group] ?? null;
    const payload: Record<string, unknown> = {
      loai_don_thuoc: group,
      ma_don_thuoc: code,
      ho_ten_benh_nhan: clean(patient.fullName),
      ma_dinh_danh_y_te: clean(patient.healthId) || undefined,
      ma_dinh_danh_cong_dan: clean(patient.nationalId) || undefined,
      ngay_sinh_benh_nhan: patient.birthDate ? dmy(patient.birthDate) : null,
      can_nang: input.weightKg ?? undefined,
      gioi_tinh: genderCode(patient.gender),
      ma_so_the_bao_hiem_y_te: clean(patient.insuranceNumber) ? socialInsuranceCode(clean(patient.insuranceNumber)) : undefined,
      thong_tin_nguoi_giam_ho: guardianText || undefined,
      dia_chi: clean(patient.address),
      chan_doan: input.diagnoses.map((diagnosis) => ({ ma_chan_doan: diagnosis.icdCode, ten_chan_doan: diagnosis.icdName, ket_luan: diagnosis.conclusion })),
      hinh_thuc_dieu_tri: group === "c" ? treatmentNumber : undefined,
      dot_dung_thuoc: periods,
      thong_tin_don_thuoc: items,
      loi_dan: clean(input.recommendation) || undefined,
      so_dien_thoai_nguoi_kham_benh: phoneDigits.length >= 8 && phoneDigits.length <= 12 ? phoneDigits : undefined,
      ngay_tai_kham: input.revisitDate ? Math.max(0, daysBetween(input.visitDate, input.revisitDate)) : undefined,
      ngay_gio_ke_don: formatClinicDateTime(input.issuedAt),
      signature: null,
    };
    for (const key of Object.keys(payload)) if (payload[key] === undefined) delete payload[key];
    orders.push({ group, code, ready: issues.length === 0, issues, warnings, payload });
  }
  return orders;
}
