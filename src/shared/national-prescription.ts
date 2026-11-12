/**
 * Quy tắc đơn thuốc quốc gia thuộc phần kê toa: tính liều và số lượng gợi ý, mã đơn 14 ký tự.
 * Mã đơn có dạng `xxxxxyyyyyyy-z`: 5 ký tự mã bảo hiểm cơ sở, 7 chữ số ngẫu nhiên, gạch nối, 1 ký tự loại đơn.
 */
import type { PrescriptionGroup } from "./medicine-national";

export const PRESCRIPTION_CODE_PATTERN = /^[0-9A-Za-z]{5}[0-9]{7}-[chny]$/;

export function isValidPrescriptionCode(code: string): boolean {
  return PRESCRIPTION_CODE_PATTERN.test(code);
}

export function buildPrescriptionCode(facilityInsuranceCode: string, randomDigits: string, group: PrescriptionGroup): string {
  if (!/^[0-9A-Za-z]{5}$/.test(facilityInsuranceCode)) throw new Error("Mã bảo hiểm cơ sở phải gồm đúng 5 ký tự chữ hoặc số.");
  if (!/^[0-9]{7}$/.test(randomDigits)) throw new Error("Phần ngẫu nhiên của mã đơn phải gồm đúng 7 chữ số.");
  return `${facilityInsuranceCode}${randomDigits}-${group}`;
}

/** Tổng lượng dùng theo đơn vị kê đơn (viên, ml...): liều mỗi lần × số lần mỗi ngày × số ngày. Thiếu một thành phần thì không tính. */
export function totalDoseAmount(dosePerTime: number | null | undefined, timesPerDay: number | null | undefined, days: number | null | undefined): number | null {
  if (!(dosePerTime && dosePerTime > 0) || !(timesPerDay && timesPerDay > 0) || !(days && days > 0)) return null;
  // Làm tròn 4 chữ số thập phân để tránh sai số dấu phẩy động (0.1 × 3 = 0.30000000000000004).
  return Math.round(dosePerTime * timesPerDay * days * 10000) / 10000;
}

/**
 * Số lượng gợi ý: làm tròn lên số đơn vị nhỏ nhất đủ tổng lượng dùng. Tồn kho, giá bán và dòng toa đều đếm theo đơn vị nhỏ nhất (hiển thị "Cái"),
 * còn hệ số quy đổi của thuốc chỉ dùng để tính giá (giá mua theo hộp → giá bán theo cái) nên không tham gia ở đây.
 */
export function suggestQuantityBase(dosePerTime: number | null | undefined, timesPerDay: number | null | undefined, days: number | null | undefined): number | null {
  const total = totalDoseAmount(dosePerTime, timesPerDay, days);
  if (total === null) return null;
  return Math.max(1, Math.ceil(total - 1e-9));
}

/** Các buổi uống thuốc khi kê theo lịch (liều khác nhau từng buổi). */
export const DOSE_SLOTS = [
  { key: "morning", label: "Sáng" }, { key: "noon", label: "Trưa" }, { key: "afternoon", label: "Chiều" }, { key: "evening", label: "Tối" },
] as const;
export type DoseSlotKey = (typeof DOSE_SLOTS)[number]["key"];
export type DoseSlot = { slot: DoseSlotKey; dose: number };
export const DOSE_SLOT_KEYS = DOSE_SLOTS.map((slot) => slot.key) as unknown as [DoseSlotKey, ...DoseSlotKey[]];
const SLOT_LABEL = Object.fromEntries(DOSE_SLOTS.map((slot) => [slot.key, slot.label.toLowerCase()])) as Record<DoseSlotKey, string>;

/** Quan hệ với bữa ăn. */
export const MEAL_RELATIONS = [
  { key: "BEFORE", label: "Trước ăn" }, { key: "AFTER", label: "Sau ăn" }, { key: "WITH", label: "Trong bữa ăn" }, { key: "FASTING", label: "Lúc đói" }, { key: "BEDTIME", label: "Trước khi ngủ" },
] as const;
export type MealRelationKey = (typeof MEAL_RELATIONS)[number]["key"];
export const MEAL_RELATION_KEYS = MEAL_RELATIONS.map((item) => item.key) as unknown as [MealRelationKey, ...MealRelationKey[]];
const MEAL_LABEL = Object.fromEntries(MEAL_RELATIONS.map((item) => [item.key, item.label.toLowerCase()])) as Record<MealRelationKey, string>;

export type DoseLine = {
  dosePerTime?: number | null; timesPerDay?: number | null; days?: number | null;
  doseSchedule?: DoseSlot[] | null; mealRelation?: MealRelationKey | string | null; asNeeded?: boolean | null;
};

const roundDose = (value: number) => Math.round(value * 10000) / 10000;

/** Tổng liều mỗi ngày: theo lịch thì cộng liều các buổi, ngược lại liều mỗi lần × số lần. */
export function dailyDose(line: DoseLine): number | null {
  if (line.doseSchedule && line.doseSchedule.length > 0) return roundDose(line.doseSchedule.reduce((sum, slot) => sum + slot.dose, 0));
  if (!(line.dosePerTime && line.dosePerTime > 0) || !(line.timesPerDay && line.timesPerDay > 0)) return null;
  return roundDose(line.dosePerTime * line.timesPerDay);
}

/** Số lượng gợi ý của một dòng toa (làm tròn lên). Dòng "khi cần" không tính được nên trả null để bác sĩ tự nhập. */
export function suggestQuantityForLine(line: DoseLine): number | null {
  if (line.asNeeded) return null;
  const perDay = dailyDose(line);
  if (perDay === null || !(line.days && line.days > 0)) return null;
  return Math.max(1, Math.ceil(roundDose(perDay * line.days) - 1e-9));
}

const fmt = (value: number) => String(value).replace(".", ",");

/**
 * Câu cách dùng sinh từ liều: "Uống sáng 1 viên, chiều 2 viên, sau ăn, trong 5 ngày" hoặc "Uống 1 viên × 3 lần/ngày, sau ăn, trong 5 ngày".
 * `route` đứng làm động từ đầu (Uống, Bôi...); thiếu thì dùng "Dùng". Trả chuỗi rỗng khi chưa có liều nào.
 */
export function describeDose(line: DoseLine, unit: string | null | undefined, route: string | null | undefined): string {
  const u = (unit ?? "").trim().toLowerCase();
  const verb = (route ?? "").trim() || "Dùng";
  const parts: string[] = [];
  if (line.doseSchedule && line.doseSchedule.length > 0) {
    const ordered = DOSE_SLOTS.map((slot) => line.doseSchedule!.find((item) => item.slot === slot.key)).filter((item): item is DoseSlot => Boolean(item));
    parts.push(`${verb} ${ordered.map((item) => `${SLOT_LABEL[item.slot]} ${fmt(item.dose)}${u ? ` ${u}` : ""}`).join(", ")}`);
  } else if (line.dosePerTime && line.timesPerDay) {
    parts.push(`${verb} ${fmt(line.dosePerTime)}${u ? ` ${u}` : ""} × ${line.timesPerDay} lần/ngày`);
  } else if (line.asNeeded || line.mealRelation) {
    parts.push(verb);
  }
  if (line.asNeeded) parts.push("khi cần");
  const meal = line.mealRelation ? MEAL_LABEL[line.mealRelation as MealRelationKey] : null;
  if (meal) parts.push(meal);
  if (parts.length === 0) return "";
  if (line.days && !line.asNeeded) parts.push(`trong ${line.days} ngày`);
  return parts.join(", ");
}

/** Tách dòng toa theo nhóm kê đơn; thứ tự nhóm cố định c, h, n, y. Nhóm không có dòng thì không xuất hiện. */
export function splitByPrescriptionGroup<T>(lines: T[], groupOf: (line: T) => PrescriptionGroup): Array<{ group: PrescriptionGroup; lines: T[] }> {
  const order: PrescriptionGroup[] = ["c", "h", "n", "y"];
  return order.map((group) => ({ group, lines: lines.filter((line) => groupOf(line) === group) })).filter((entry) => entry.lines.length > 0);
}
