/** Định danh và bảo hiểm của bệnh nhân cho đơn thuốc quốc gia. */

/** Số định danh cá nhân (CCCD): đúng 12 chữ số. */
export const NATIONAL_ID_PATTERN = /^\d{12}$/;
/** Mã định danh y tế: 10 ký tự chữ hoặc số. */
export const HEALTH_ID_PATTERN = /^[0-9A-Za-z]{10}$/;
/**
 * Số thẻ BHYT. Mẫu mới: 10 chữ số (trùng mã số BHXH). Mẫu cũ: 15 ký tự gồm mã đối tượng (2 chữ), mức hưởng (1 số từ 1 đến 5), mã tỉnh (2 số)
 * và 10 chữ số mã số BHXH.
 */
export const INSURANCE_NEW_PATTERN = /^\d{10}$/;
export const INSURANCE_OLD_PATTERN = /^[A-Z]{2}[1-5]\d{2}\d{10}$/;

/** Bỏ khoảng trắng và dấu gạch, chữ hoa: thẻ cũ in thành 4 ô nên người nhập hay chèn khoảng trắng hoặc gạch. */
export const normalizeInsuranceNumber = (value: string): string => value.replace(/[\s-]/g, "").toUpperCase();

export const isValidInsuranceNumber = (value: string): boolean => INSURANCE_NEW_PATTERN.test(value) || INSURANCE_OLD_PATTERN.test(value);

/** Mã số BHXH 10 chữ số của thẻ: thẻ mới là chính số thẻ, thẻ cũ là 10 ký tự cuối. Dùng khi hệ thống quốc gia chỉ nhận 10 ký tự (cần xác nhận với Cục). */
export const socialInsuranceCode = (insuranceNumber: string): string => insuranceNumber.slice(-10);

export const GUARDIAN_AGE_LIMIT_MONTHS = 72;

/** Tuổi tính theo tháng đủ tại một ngày (cả hai là chuỗi YYYY-MM-DD); âm nếu ngày sinh sau ngày xét. */
export function ageInMonths(birthDate: string, onDate: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [oy, om, od] = onDate.split("-").map(Number);
  return (oy - by) * 12 + (om - bm) - (od < bd ? 1 : 0);
}

/** Trẻ dưới 72 tháng tuổi bắt buộc có thông tin người giám hộ trên đơn thuốc quốc gia. */
export const needsGuardian = (birthDate: string, onDate: string): boolean => ageInMonths(birthDate, onDate) < GUARDIAN_AGE_LIMIT_MONTHS;
