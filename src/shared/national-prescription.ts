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

/** Tách dòng toa theo nhóm kê đơn; thứ tự nhóm cố định c, h, n, y. Nhóm không có dòng thì không xuất hiện. */
export function splitByPrescriptionGroup<T>(lines: T[], groupOf: (line: T) => PrescriptionGroup): Array<{ group: PrescriptionGroup; lines: T[] }> {
  const order: PrescriptionGroup[] = ["c", "h", "n", "y"];
  return order.map((group) => ({ group, lines: lines.filter((line) => groupOf(line) === group) })).filter((entry) => entry.lines.length > 0);
}
