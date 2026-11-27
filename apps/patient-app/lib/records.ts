import type { DoseSlotKey, PrescriptionPayload, RxLine, TimelineItem, VisitPayload } from "./patient-api";
import { todayLocal } from "./reminders";

export type VisitItem = Extract<TimelineItem, { type: "VISIT" }>;
export type PrescriptionItem = Extract<TimelineItem, { type: "PRESCRIPTION" }>;

/** Tuổi theo năm sinh (ngày sinh YYYY-MM-DD, tính theo năm lịch như TH Clinic); không có ngày sinh thì null. */
export function ageLabel(birthDate: string | null | undefined, now: Date): string | null {
  const year = birthDate ? Number(birthDate.slice(0, 4)) : NaN;
  return Number.isFinite(year) && year > 1900 ? `${now.getFullYear() - year} tuổi` : null;
}

/** Khoảng ngày lịch YYYY-MM-DD; thiếu đầu nào thì không chặn đầu đó. */
export type DateRange = { from: string | null; to: string | null };
export type VisitFilter = { query: string; range: DateRange; withRevisit: boolean; clinics: string[]; doctors: string[] };
export const EMPTY_VISIT_FILTER: VisitFilter = { query: "", range: { from: null, to: null }, withRevisit: false, clinics: [], doctors: [] };
export const hasVisitFilter = (filter: VisitFilter) => filter.query.trim() !== "" || filter.range.from !== null || filter.range.to !== null || filter.withRevisit || filter.clinics.length > 0 || filter.doctors.length > 0;
/** Số bộ lọc đang bật trong bảng lọc (không tính ô tìm kiếm). */
export const sheetFilterCount = (filter: VisitFilter) => (filter.range.from || filter.range.to ? 1 : 0) + (filter.withRevisit ? 1 : 0) + (filter.clinics.length > 0 ? 1 : 0) + (filter.doctors.length > 0 ? 1 : 0);

const stripAccents = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
const matches = (haystack: string, query: string) => stripAccents(haystack).includes(stripAccents(query.trim()));
const dateOf = (visit: VisitItem) => visit.payload.visitDate || visit.occurredAt.slice(0, 10);
/** Nhãn khi phòng khám chưa đặt tên: vẫn hiện và lọc được như một đơn vị, thay vì bị bỏ sót. */
export const UNNAMED_CLINIC = "Phòng khám chưa đặt tên";
/** Tên đơn vị để hiển thị và lọc: tên đầu tiên không rỗng (tên phòng khám hiện tại trước, tên lúc gửi dữ liệu sau). */
export const clinicLabel = (...names: Array<string | null | undefined>): string => names.find((name) => !!name && name.trim() !== "")?.trim() ?? UNNAMED_CLINIC;
const clinicOf = (visit: VisitItem) => clinicLabel(visit.clinicName, visit.payload.clinicName);

/** Ngày lịch (YYYY-MM-DD) lùi `days` ngày so với ngày lịch của `now` (giờ máy). */
function daysAgo(now: Date, days: number): string { return todayLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)); }

/** Các mốc thời gian chọn nhanh trong bảng lọc. */
export type RangePreset = "30D" | "90D" | "MONTH" | "YEAR";
export const RANGE_PRESETS: Array<{ key: RangePreset; label: string }> = [{ key: "30D", label: "30 ngày" }, { key: "90D", label: "3 tháng" }, { key: "MONTH", label: "Tháng này" }, { key: "YEAR", label: "Năm nay" }];
export function presetRange(preset: RangePreset, now: Date): DateRange {
  const to = todayLocal(now);
  if (preset === "30D") return { from: daysAgo(now, 30), to };
  if (preset === "90D") return { from: daysAgo(now, 90), to };
  if (preset === "MONTH") return { from: todayLocal(new Date(now.getFullYear(), now.getMonth(), 1)), to };
  return { from: `${now.getFullYear()}-01-01`, to };
}
export const sameRange = (a: DateRange, b: DateRange) => a.from === b.from && a.to === b.to;

/** Lọc các lần khám theo từ khóa (mã phiếu, bác sĩ, phòng khám, chẩn đoán, kết luận, dặn dò), khoảng ngày, có hẹn tái khám, đơn vị và bác sĩ. */
export function filterVisits(visits: VisitItem[], filter: VisitFilter): VisitItem[] {
  return visits.filter((visit) => {
    const p = visit.payload;
    const day = dateOf(visit);
    if (filter.range.from && day < filter.range.from) return false;
    if (filter.range.to && day > filter.range.to) return false;
    if (filter.withRevisit && !p.revisitDate) return false;
    if (filter.clinics.length > 0 && !filter.clinics.includes(clinicOf(visit) ?? "")) return false;
    if (filter.doctors.length > 0 && !filter.doctors.includes(p.doctorName ?? "")) return false;
    if (filter.query.trim()) {
      const text = [p.visitCode, p.doctorName, p.clinicName, p.diagnosis, p.conclusion, p.recommendation, ...p.diagnoses.map((item) => `${item.icdCode} ${item.icdName}`)].filter(Boolean).join(" ");
      if (!matches(text, filter.query)) return false;
    }
    return true;
  });
}

/** Số liệu cho các thẻ đầu trang: tổng số lần khám, trong tháng này, có hẹn tái khám, số đơn vị. */
/** `totalCost`: tổng tiền phải thu (`bill.total`) của các lần khám đã có thông tin chi phí; null khi chưa lần khám nào có (sự kiện gửi trước khi có chi phí). */
export function visitCounters(visits: VisitItem[]) {
  const billed = visits.filter((visit) => visit.payload.bill);
  return {
    total: visits.length,
    totalCost: billed.length > 0 ? billed.reduce((sum, visit) => sum + (visit.payload.bill?.total ?? 0), 0) : null,
    withRevisit: visits.filter((visit) => !!visit.payload.revisitDate).length,
    clinics: clinicsOf(visits).length,
  };
}

/**
 * Các toa của một lần khám. Mã phiếu khám (PK<ddMMyy>-<NNN>) chỉ duy nhất trong từng phòng khám nên hai phòng khám cùng ngày có thể trùng mã:
 * so theo `visitId` (duy nhất) khi cả hai bên đều có, không thì theo mã phiếu khám kèm tên phòng khám.
 */
export function prescriptionsOfVisit(visit: VisitItem, prescriptions: PrescriptionItem[]): PrescriptionItem[] {
  const visitId = visit.payload.visitId;
  const clinic = clinicOf(visit);
  return prescriptions.filter((item) => {
    if (visitId && item.payload.visitId) return item.payload.visitId === visitId;
    return !!visit.payload.visitCode && item.payload.visitCode === visit.payload.visitCode && clinicLabel(item.clinicName, item.payload.clinicName) === clinic;
  });
}

export type RxRow = { key: string; prescriptionId: string; visitCode: string | null; visitDate: string; line: RxLine };
/** Mỗi dòng thuốc của các toa, mới nhất trước (đầu vào đã theo thứ tự mới nhất trước). */
export function rxRows(prescriptions: PrescriptionItem[]): RxRow[] {
  return prescriptions.flatMap((item) => item.payload.lines.map((line, index) => ({ key: `${item.id}:${index}`, prescriptionId: item.id, visitCode: item.payload.visitCode, visitDate: item.payload.visitDate || item.occurredAt.slice(0, 10), line })));
}
export function filterRxRows(rows: RxRow[], query: string): RxRow[] {
  return query.trim() ? rows.filter((row) => matches(`${row.line.medicineName} ${row.line.activeIngredient ?? ""} ${row.visitCode ?? ""}`, query)) : rows;
}

/** Tên bác sĩ có trong danh sách lần khám, để lọc theo bác sĩ. */
export function doctorsOf(visits: VisitItem[]): string[] {
  return [...new Set(visits.map((visit) => visit.payload.doctorName).filter((name): name is string => !!name))];
}

/** Tên các đơn vị (phòng khám) có trong danh sách lần khám. */
export function clinicsOf(visits: VisitItem[]): string[] {
  return [...new Set(visits.map(clinicOf))];
}

/** `focus`: chỉ hiện các toa có id trong danh sách (vd các toa của một buổi uống thuốc, mở từ Home); `label` là chữ trên chip để bỏ lọc; `slot` là buổi (sáng/trưa/chiều/tối) để mở chi tiết toa đúng tab buổi đó. */
export type PrescriptionFilter = { query: string; range: DateRange; clinics: string[]; withCode: boolean; focus: { label: string; ids: string[]; slot?: DoseSlotKey } | null };
export const EMPTY_RX_FILTER: PrescriptionFilter = { query: "", range: { from: null, to: null }, clinics: [], withCode: false, focus: null };
export const hasRxFilter = (filter: PrescriptionFilter) => filter.query.trim() !== "" || filter.range.from !== null || filter.range.to !== null || filter.clinics.length > 0 || filter.withCode || filter.focus !== null;
export const rxSheetCount = (filter: PrescriptionFilter) => (filter.range.from || filter.range.to ? 1 : 0) + (filter.clinics.length > 0 ? 1 : 0) + (filter.withCode ? 1 : 0);

const rxDate = (item: PrescriptionItem) => item.payload.visitDate || item.occurredAt.slice(0, 10);
const rxClinic = (item: PrescriptionItem) => clinicLabel(item.clinicName, item.payload.clinicName);
const addDaysTo = (day: string, days: number) => { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10); };

/** Toa còn trong đợt dùng thuốc: có dòng thuốc nào mà ngày kê cộng số ngày dùng vẫn chưa qua hôm nay. */
export function isRxActive(item: PrescriptionItem, now: Date): boolean {
  const longest = Math.max(0, ...item.payload.lines.filter((line) => !line.asNeeded).map((line) => line.days ?? 0));
  return longest > 0 && todayLocal(now) < addDaysTo(rxDate(item), longest);
}

/** Lọc toa theo từ khóa (tên thuốc, hoạt chất, mã phiếu khám, mã đơn thuốc quốc gia), khoảng ngày, đơn vị và có mã đơn thuốc quốc gia. */
export function filterPrescriptions(items: PrescriptionItem[], filter: PrescriptionFilter): PrescriptionItem[] {
  return items.filter((item) => {
    const day = rxDate(item);
    if (filter.range.from && day < filter.range.from) return false;
    if (filter.range.to && day > filter.range.to) return false;
    if (filter.clinics.length > 0 && !filter.clinics.includes(rxClinic(item) ?? "")) return false;
    if (filter.withCode && item.payload.nationalCodes.length === 0) return false;
    if (filter.focus && !filter.focus.ids.includes(item.id)) return false;
    if (filter.query.trim()) {
      const text = [item.payload.visitCode, ...item.payload.nationalCodes, ...item.payload.lines.map((line) => `${line.medicineName} ${line.activeIngredient ?? ""}`)].filter(Boolean).join(" ");
      if (!matches(text, filter.query)) return false;
    }
    return true;
  });
}

export function prescriptionCounters(items: PrescriptionItem[], now: Date, stopped: ReadonlySet<string> = new Set()) {
  const monthStart = todayLocal(new Date(now.getFullYear(), now.getMonth(), 1));
  return {
    total: items.length,
    thisMonth: items.filter((item) => rxDate(item) >= monthStart).length,
    active: items.filter((item) => !stopped.has(item.id) && isRxActive(item, now)).length,
    clinics: new Set(items.map(rxClinic).filter(Boolean)).size,
  };
}
export const rxClinicsOf = (items: PrescriptionItem[]) => [...new Set(items.map(rxClinic).filter((name): name is string => !!name))];

export type { PrescriptionPayload, VisitPayload };
